/**
 * Hierarchical Compound Workflow Graph Builder for OIC Visual Exploration & Comparison
 * Renders Scope/Try, ForEach/While, Parallel, and Fault Handlers as TRUE nested
 * visual container boxes enclosing their child steps (just like real OIC Gen3).
 */

import type {
  ActivityDiffItem,
  ActivityKind,
  CanonicalActivity,
  CanonicalIntegration,
  DiffStatus,
  IntegrationComparisonResult,
  RiskLevel,
} from '../model/canonical';

export type GraphOrientation = 'DOWN' | 'RIGHT';

export type VisualComparisonMode =
  | 'unified'
  | 'split'
  | 'original'
  | 'updated'
  | 'overlay'
  | 'replay';

export interface WorkflowGraphNode {
  id: string;
  activityId: string;
  matchedActivityId?: string;
  label: string;
  previousLabel?: string;
  kind: ActivityKind;
  subtitle?: string;
  badge?: string;
  diffStatus: DiffStatus;
  risk: RiskLevel;
  changeSummary?: string;
  inlineDelta?: { field: string; before?: string; after?: string };
  isContainer: boolean;
  isGroupBox: boolean; // true when expanded and visually enclosing child nodes
  isCollapsed: boolean;
  childCount: number;
  hasFaultHandler: boolean;
  parentId: string | null; // visual compound parent node ID (null = root canvas)
  width: number;
  height: number;
  x: number; // relative to parentId when parentId != null
  y: number;
  absX?: number; // absolute canvas X for SVG export & center-on-node
  absY?: number;
  activity: CanonicalActivity;
  diffItem?: ActivityDiffItem;
  isGhost?: boolean;
}

export interface WorkflowGraphEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  edgeKind: 'sequence' | 'conditional' | 'parallel' | 'fault' | 'removed' | 'loop-back';
  diffStatus: DiffStatus;
  scopeParentId: string | null; // compound container owning both source and target (or null for root)
}

export interface WorkflowGraphModel {
  nodes: WorkflowGraphNode[];
  edges: WorkflowGraphEdge[];
  replayOrder: string[];
  collapsibleIds: string[];
}

// Kinds that physically enclose child nodes inside a nested visual box when expanded
const GROUP_BOX_KINDS = new Set<ActivityKind>([
  'try',
  'scope',
  'forEach',
  'while',
  'parallel',
  'catch',
  'catchAll',
]);

const COLLAPSIBLE_KINDS = new Set<ActivityKind>([
  'try',
  'scope',
  'switch',
  'forEach',
  'while',
  'parallel',
  'catch',
  'catchAll',
]);

function buildSubtitle(act: CanonicalActivity): string {
  if (act.kind === 'trigger' || act.kind === 'invoke') {
    const parts = [
      act.httpMethod,
      act.adapterType || act.adapterCode,
      act.operation || act.endpoint,
    ].filter(Boolean);
    return parts.join(' · ') || act.kind;
  }
  if (act.kind === 'case' || act.kind === 'while') {
    return act.conditionExpression || 'Conditional path';
  }
  if (act.kind === 'forEach') {
    if (act.loopExpression) {
      const shortExpr = act.loopExpression.split('/').slice(-2).join('/');
      return `For each ${act.loopVariable || 'item'} in ${shortExpr}`;
    }
    return 'Loop over items';
  }
  if (act.kind === 'stageFile') {
    const op = act.stageFileConfig?.operation || 'Stage File';
    const schema = act.stageFileConfig?.schemaRef;
    return schema ? `${op} · ${schema}` : `Stage File · ${op}`;
  }
  if (act.kind === 'map') {
    const mapFile = act.mappingFilePath?.split('/').pop();
    return mapFile ? `XSLT Mapper · ${mapFile}` : 'Data Mapping';
  }
  if (act.kind === 'callIntegration') {
    return `Child Integration · ${act.targetIntegrationCode || 'Local'}`;
  }
  if (act.kind === 'jsCall') {
    return `JavaScript · ${act.jsFunctionName || act.jsLibraryRef || 'Function'}`;
  }
  if (act.kind === 'assign' || act.kind === 'stitch') {
    const count = act.assignments?.length ?? 0;
    return `${count} variable assignment${count === 1 ? '' : 's'}`;
  }
  if (act.kind === 'catch' || act.kind === 'catchAll') {
    return act.faultName && act.faultName !== 'DefaultFault'
      ? `Catches ${act.faultName}`
      : 'Handles scope errors';
  }
  if (act.kind === 'logger') {
    return act.logMessage ? `Logs ${act.logMessage.slice(0, 38)}` : 'Writes to Activity Stream';
  }
  if (act.kind === 'try' || act.kind === 'scope') {
    return act.faultHandlers.length > 0 ? 'Protected scope with fault handler' : 'Grouped scope';
  }
  if (act.kind === 'return') {
    return act.operation ? `Returns ${act.operation} response` : 'Returns integration reply';
  }
  return act.description || act.rawTag;
}

function countDescendants(act: CanonicalActivity): number {
  let total = act.children.length + act.faultHandlers.length;
  for (const ch of act.children) total += countDescendants(ch);
  for (const fh of act.faultHandlers) total += countDescendants(fh);
  return total;
}

/**
 * Builds a clean hierarchical compound workflow graph for a single CanonicalIntegration.
 */
export function buildSingleIntegrationGraph(
  integration: CanonicalIntegration,
  side: 'before' | 'after' | 'explore',
  comparison?: IntegrationComparisonResult,
  collapsedScopeIds: Set<string> = new Set()
): WorkflowGraphModel {
  const nodes: WorkflowGraphNode[] = [];
  const edges: WorkflowGraphEdge[] = [];
  const collapsibleIds: string[] = [];

  const diffByActivityId = new Map<string, ActivityDiffItem>();
  if (comparison) {
    for (const d of comparison.activityDiffs) {
      if (side === 'before' && d.before) diffByActivityId.set(d.before.id, d);
      if (side === 'after' && d.after) diffByActivityId.set(d.after.id, d);
    }
  }

  let edgeSeq = 0;
  const addEdge = (
    source: string,
    target: string,
    edgeKind: WorkflowGraphEdge['edgeKind'],
    scopeParentId: string | null,
    label?: string,
    diffStatus: DiffStatus = 'unchanged'
  ) => {
    edgeSeq++;
    edges.push({
      id: `e_${edgeSeq}_${source}_${target}`,
      source,
      target,
      label,
      edgeKind,
      diffStatus,
      scopeParentId,
    });
  };

  /**
   * Walks a sequence of sibling activities within `containerParentId`.
   * Returns exit tail node IDs at that same container level.
   */
  const emitSequence = (
    acts: CanonicalActivity[],
    containerParentId: string | null,
    entryFromIds: string[],
    entryEdgeKind: WorkflowGraphEdge['edgeKind'],
    entryLabel?: string
  ): string[] => {
    let currentTails = entryFromIds;
    let currentEdgeKind = entryEdgeKind;
    let currentLabel = entryLabel;

    for (const act of acts) {
      const diff = diffByActivityId.get(act.id);
      const status: DiffStatus = diff?.status ?? 'unchanged';
      const risk: RiskLevel = diff?.risk ?? 'noise';
      const descCount = countDescendants(act);
      const isContainer = COLLAPSIBLE_KINDS.has(act.kind) && descCount > 0;
      const isCollapsed = isContainer && collapsedScopeIds.has(act.id);
      const isGroupBox = GROUP_BOX_KINDS.has(act.kind) && descCount > 0 && !isCollapsed;

      if (isContainer) collapsibleIds.push(act.id);

      const firstPropDelta = diff?.propertyChanges[0];
      const inlineDelta =
        diff?.status === 'modified' && firstPropDelta
          ? {
              field: firstPropDelta.key,
              before: firstPropDelta.before,
              after: firstPropDelta.after,
            }
          : undefined;

      const nodeId = act.id;
      nodes.push({
        id: nodeId,
        activityId: act.id,
        matchedActivityId:
          side === 'before' ? diff?.after?.id : side === 'after' ? diff?.before?.id : undefined,
        label: act.name,
        previousLabel:
          diff?.status === 'renamed' && side === 'after' ? diff.before?.name : undefined,
        kind: act.kind,
        subtitle: buildSubtitle(act),
        badge: isCollapsed
          ? `+${descCount} steps`
          : act.kind === 'switch'
          ? `${act.children.length} paths`
          : undefined,
        diffStatus: status,
        risk,
        changeSummary: diff?.summary,
        inlineDelta,
        isContainer,
        isGroupBox,
        isCollapsed,
        childCount: descCount,
        hasFaultHandler: act.faultHandlers.length > 0,
        parentId: containerParentId,
        width: isGroupBox ? 320 : 272,
        height: isGroupBox ? 160 : inlineDelta ? 112 : diff?.status === 'renamed' ? 92 : 76,
        x: 0,
        y: 0,
        activity: act,
        diffItem: diff,
      });

      // Connect previous sibling tails into this node (at containerParentId level)
      for (const tail of currentTails) {
        addEdge(
          tail,
          nodeId,
          currentEdgeKind,
          containerParentId,
          currentLabel,
          status === 'removed' ? 'removed' : status
        );
      }
      currentEdgeKind = 'sequence';
      currentLabel = undefined;

      if (isCollapsed || (act.children.length === 0 && act.faultHandlers.length === 0)) {
        currentTails = [nodeId];
        continue;
      }

      // Case 1: Expanded True Nested Visual Group Box (Try/Scope, ForEach/While, Parallel, Fault Catch)
      if (isGroupBox) {
        if (act.kind === 'parallel') {
          // Each parallel branch sits side-by-side inside the Parallel group box
          for (const lane of act.children) {
            emitSequence([lane], nodeId, [], 'parallel');
          }
        } else {
          // Sequential chain inside this Scope / ForEach / Fault container
          const innerTails = emitSequence(act.children, nodeId, [], 'sequence');

          // Attach Fault Handler containers neatly inside the Scope container
          if (act.faultHandlers.length > 0) {
            for (const fh of act.faultHandlers) {
              emitSequence(
                [fh],
                nodeId,
                innerTails.length > 0 ? [innerTails[0]] : [],
                'fault',
                'On Error'
              );
            }
          }
        }
        // The next sibling outside this container connects cleanly from the container box itself!
        currentTails = [nodeId];
      }
      // Case 2: Switch branching (keep edge labels concise since Route cards display full condition expressions!)
      else if (act.kind === 'switch') {
        const branchTails: string[] = [];
        let caseIdx = 0;
        for (const branch of act.children) {
          caseIdx++;
          const branchLabel = branch.kind === 'otherwise' ? 'Otherwise' : `Route ${caseIdx}`;
          const bTails = emitSequence([branch], containerParentId, [nodeId], 'conditional', branchLabel);
          branchTails.push(...bTails);
        }
        currentTails = branchTails.length > 0 ? branchTails : [nodeId];
      }
      // Case 3: Branch / Case / Otherwise sequential body
      else {
        const innerTails =
          act.children.length > 0
            ? emitSequence(act.children, containerParentId, [nodeId], 'sequence')
            : [nodeId];
        currentTails = innerTails;
      }
    }

    return currentTails;
  };

  emitSequence(integration.activities, null, [], 'sequence');

  const replayOrder = nodes
    .filter((n) => n.diffStatus !== 'unchanged')
    .map((n) => n.id);

  return { nodes, edges, replayOrder, collapsibleIds };
}

/**
 * Builds the Combined Change Visualization graph:
 * Renders the updated nested compound topology and splices removed activities
 * cleanly into the exact container where they used to live.
 */
export function buildUnifiedComparisonGraph(
  comparison: IntegrationComparisonResult,
  collapsedScopeIds: Set<string> = new Set()
): WorkflowGraphModel {
  if (!comparison.after && comparison.before) {
    return buildSingleIntegrationGraph(comparison.before, 'before', comparison, collapsedScopeIds);
  }
  if (!comparison.before && comparison.after) {
    return buildSingleIntegrationGraph(comparison.after, 'after', comparison, collapsedScopeIds);
  }
  if (!comparison.after) {
    return { nodes: [], edges: [], replayOrder: [], collapsibleIds: [] };
  }

  const base = buildSingleIntegrationGraph(comparison.after, 'after', comparison, collapsedScopeIds);

  const beforeIdToAfterNodeId = new Map<string, string>();
  for (const d of comparison.activityDiffs) {
    if (d.before && d.after) {
      beforeIdToAfterNodeId.set(d.before.id, d.after.id);
    }
  }

  const nodeMap = new Map(base.nodes.map((n) => [n.id, n]));
  const removedDiffs = comparison.activityDiffs.filter((d) => d.status === 'removed' && d.before);
  let remEdgeIdx = 0;

  for (const rd of removedDiffs) {
    const bAct = rd.before!;
    const remNodeId = `removed_${bAct.id}`;

    let anchorNodeId: string | undefined;
    if (comparison.before) {
      const siblings = comparison.before.flatActivities.filter((a) => a.parentId === bAct.parentId);
      const myIdx = siblings.findIndex((s) => s.id === bAct.id);
      if (myIdx > 0) {
        const prevSib = siblings[myIdx - 1];
        anchorNodeId = beforeIdToAfterNodeId.get(prevSib.id) || `removed_${prevSib.id}`;
      }
      if (!anchorNodeId && bAct.parentId) {
        anchorNodeId = beforeIdToAfterNodeId.get(bAct.parentId) || `removed_${bAct.parentId}`;
      }
    }
    if (!anchorNodeId && base.nodes.length > 0) {
      anchorNodeId = base.nodes[0].id;
    }

    if (anchorNodeId && collapsedScopeIds.has(anchorNodeId)) continue;

    // Place removed node in the same visual compound parent as its anchor (or inside anchor if anchor is a group box)
    const anchorNode = anchorNodeId ? nodeMap.get(anchorNodeId) : undefined;
    const visualParentId = anchorNode?.isGroupBox
      ? anchorNode.id
      : anchorNode?.parentId ?? null;

    const newRemovedNode: WorkflowGraphNode = {
      id: remNodeId,
      activityId: bAct.id,
      label: bAct.name,
      kind: bAct.kind,
      subtitle: buildSubtitle(bAct),
      badge: 'Removed',
      diffStatus: 'removed',
      risk: rd.risk,
      changeSummary: rd.summary,
      isContainer: false,
      isGroupBox: false,
      isCollapsed: false,
      childCount: 0,
      hasFaultHandler: bAct.faultHandlers.length > 0,
      parentId: visualParentId,
      width: 272,
      height: 76,
      x: 0,
      y: 0,
      activity: bAct,
      diffItem: rd,
    };

    base.nodes.push(newRemovedNode);
    nodeMap.set(remNodeId, newRemovedNode);

    if (anchorNode && !anchorNode.isGroupBox) {
      remEdgeIdx++;
      base.edges.push({
        id: `e_removed_${remEdgeIdx}_${anchorNode.id}_${remNodeId}`,
        source: anchorNode.id,
        target: remNodeId,
        label: 'Removed',
        edgeKind: 'removed',
        diffStatus: 'removed',
        scopeParentId: visualParentId,
      });
    }

    base.replayOrder.push(remNodeId);
  }

  return base;
}
