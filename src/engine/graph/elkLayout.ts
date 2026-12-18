/**
 * Hierarchical Compound ELK Layout Engine
 * Computes true nested container geometry (Scope, ForEach, Parallel, Fault Handler boxes
 * sized automatically around their enclosed steps) for both Vertical (DOWN) and Horizontal (RIGHT).
 * Never silently flattens compound graphs!
 */

import ELK, { type ElkNode } from 'elkjs/lib/elk.bundled.js';
import type {
  GraphOrientation,
  WorkflowGraphModel,
  WorkflowGraphNode,
} from './workflowGraph';

const elk = new ELK();

export async function layoutWorkflowGraph(
  model: WorkflowGraphModel,
  orientation: GraphOrientation = 'DOWN'
): Promise<WorkflowGraphModel> {
  if (model.nodes.length === 0) return model;

  const isHorizontal = orientation === 'RIGHT';
  const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
  const childrenByParent = new Map<string | null, WorkflowGraphNode[]>();

  for (const n of model.nodes) {
    const pid = n.parentId && nodeMap.has(n.parentId) ? n.parentId : null;
    const list = childrenByParent.get(pid) ?? [];
    list.push(n);
    childrenByParent.set(pid, list);
  }

  // Group edges cleanly by shared parent container so ELK routes each level without cross-hierarchy conflicts
  const edgesByParent = new Map<string | null, WorkflowGraphModel['edges']>();
  for (const e of model.edges) {
    const src = nodeMap.get(e.source);
    const tgt = nodeMap.get(e.target);
    if (!src || !tgt || e.source === e.target) continue;
    const sharedParent =
      src.parentId === tgt.parentId
        ? src.parentId && nodeMap.has(src.parentId)
          ? src.parentId
          : null
        : null;
    const list = edgesByParent.get(sharedParent) ?? [];
    list.push(e);
    edgesByParent.set(sharedParent, list);
  }

  const buildElkNode = (parentId: string | null): ElkNode => {
    const kids = childrenByParent.get(parentId) ?? [];
    const scopeEdges = edgesByParent.get(parentId) ?? [];
    const parentNode = parentId ? nodeMap.get(parentId) : undefined;

    const topPadding = parentNode?.inlineDelta ? 112 : 76;
    const layoutOptions: Record<string, string> = {
      'elk.algorithm': 'layered',
      'elk.direction': orientation,
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.spacing.nodeNodeBetweenLayers': isHorizontal ? '118' : '82',
      'elk.spacing.nodeNode': isHorizontal ? '60' : '58',
    };

    if (parentId !== null) {
      layoutOptions['elk.padding'] = `[top=${topPadding},left=26,bottom=26,right=26]`;
    } else {
      layoutOptions['elk.hierarchyHandling'] = 'INCLUDE_CHILDREN';
    }

    return {
      id: parentId ?? 'root',
      layoutOptions,
      children: kids.map((child) => {
        const grandKids = childrenByParent.get(child.id) ?? [];
        if (child.isGroupBox && grandKids.length > 0) {
          return buildElkNode(child.id);
        }
        return {
          id: child.id,
          width: child.width,
          height: child.height,
        };
      }),
      edges: scopeEdges.map((e) => ({
        id: e.id,
        sources: [e.source],
        targets: [e.target],
      })),
    };
  };

  const elkRoot = buildElkNode(null);
  const laidOut = await elk.layout(elkRoot);

  const geomMap = new Map<
    string,
    { x: number; y: number; width: number; height: number; absX: number; absY: number }
  >();

  const collectCoords = (elkNode: ElkNode, parentAbsX: number, parentAbsY: number) => {
    for (const ch of elkNode.children ?? []) {
      const x = Math.round(ch.x ?? 0);
      const y = Math.round(ch.y ?? 0);
      const width = Math.round(ch.width ?? 272);
      const height = Math.round(ch.height ?? 76);
      const absX = parentAbsX + x;
      const absY = parentAbsY + y;
      geomMap.set(ch.id, { x, y, width, height, absX, absY });
      if (ch.children && ch.children.length > 0) {
        collectCoords(ch, absX, absY);
      }
    }
  };
  collectCoords(laidOut, 0, 0);

  // Emit parent containers strictly before their children (required by ReactFlow compound nodes)
  const orderedNodes: WorkflowGraphNode[] = [];
  const emitOrdered = (pid: string | null) => {
    for (const n of childrenByParent.get(pid) ?? []) {
      const g = geomMap.get(n.id);
      orderedNodes.push(
        g
          ? {
              ...n,
              x: g.x,
              y: g.y,
              width: g.width,
              height: g.height,
              absX: g.absX,
              absY: g.absY,
            }
          : n
      );
      emitOrdered(n.id);
    }
  };
  emitOrdered(null);

  const validIds = new Set(orderedNodes.map((n) => n.id));
  const validEdges = model.edges.filter(
    (e) => validIds.has(e.source) && validIds.has(e.target) && e.source !== e.target
  );

  return {
    ...model,
    nodes: orderedNodes,
    edges: validEdges,
  };
}
