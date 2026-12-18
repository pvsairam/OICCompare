import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type Viewport,
} from '@xyflow/react';
import {
  ArrowDown,
  ArrowRight,
  Crosshair,
  Download,
  Focus,
  FoldHorizontal,
  Highlighter,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Search,
  SkipBack,
  SkipForward,
  UnfoldHorizontal,
} from 'lucide-react';
import type {
  ActivityDiffItem,
  CanonicalActivity,
  CanonicalIntegration,
  DiffStatus,
  IntegrationComparisonResult,
} from '../../engine/model/canonical';
import {
  buildSingleIntegrationGraph,
  buildUnifiedComparisonGraph,
  type GraphOrientation,
  type VisualComparisonMode,
  type WorkflowGraphModel,
  type WorkflowGraphNode,
} from '../../engine/graph/workflowGraph';
import { layoutGraphAsync } from '../../workers/engineClient';
import { exportGraphToSvg } from '../../engine/reports/exporters';
import { ActivityNode, type ActivityNodeData } from './ActivityNode';
import { ScopeContainerNode } from './ScopeContainerNode';
import { AnimatedFlowEdge, type AnimatedFlowEdgeData } from './AnimatedFlowEdge';

const nodeTypes = {
  oicActivity: ActivityNode,
  oicScope: ScopeContainerNode,
};

const edgeTypes = {
  animatedFlow: AnimatedFlowEdge,
};

function getEdgeStroke(
  edgeKind: WorkflowGraphModel['edges'][number]['edgeKind'],
  diffStatus: DiffStatus
): { stroke: string; dash?: string; width: number } {
  if (edgeKind === 'removed' || diffStatus === 'removed') {
    return { stroke: 'var(--diff-removed)', dash: '5 4', width: 1.75 };
  }
  if (edgeKind === 'fault') {
    return { stroke: 'var(--diff-fault)', dash: '4 4', width: 1.65 };
  }
  if (diffStatus === 'added') {
    return { stroke: 'var(--diff-added)', width: 2 };
  }
  if (diffStatus === 'modified') {
    return { stroke: 'var(--diff-modified)', width: 1.85 };
  }
  if (edgeKind === 'parallel') {
    return { stroke: 'var(--accent-blueprint)', width: 1.65 };
  }
  return { stroke: 'var(--border-strong)', width: 1.45 };
}

interface ExecutionWaveStep {
  nodeIds: string[];
  incomingEdgeKeys: string[];
  title: string;
  subtitle: string;
}

/**
 * Builds true node-by-node execution waves for the Walkthrough tab:
 * - Follows real execution order from Trigger to Reply.
 * - Parallel blocks activate all concurrent branches simultaneously in the same wave.
 * - Switch blocks follow ONLY the selected route condition (skipping unchosen routes).
 * - Scope/ForEach containers execute inner steps in sequence; Fault Handlers run only when Simulate Fault is enabled.
 * - Records the EXACT incoming edge(s) arriving at each wave so wire animation is never a step ahead.
 */
function buildWalkthroughWaves(
  model: WorkflowGraphModel,
  selectedSwitchRoutes: Record<string, string>,
  simulateFault: boolean
): ExecutionWaveStep[] {
  const realNodes = model.nodes.filter((n) => !n.isGhost && n.diffStatus !== 'removed');
  if (realNodes.length === 0) return [];

  const nodeMap = new Map(realNodes.map((n) => [n.id, n]));
  const outEdges = new Map<string, WorkflowGraphModel['edges']>();
  for (const e of model.edges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) continue;
    const list = outEdges.get(e.source) ?? [];
    list.push(e);
    outEdges.set(e.source, list);
  }

  const childrenByParent = new Map<string, WorkflowGraphNode[]>();
  for (const n of realNodes) {
    if (n.parentId && nodeMap.has(n.parentId)) {
      const list = childrenByParent.get(n.parentId) ?? [];
      list.push(n);
      childrenByParent.set(n.parentId, list);
    }
  }

  const makeWave = (ids: string[], incomingEdgeKeys: string[]): ExecutionWaveStep => {
    const names = ids.map((id) => nodeMap.get(id)?.label).filter(Boolean) as string[];
    const first = nodeMap.get(ids[0]);
    return {
      nodeIds: ids,
      incomingEdgeKeys,
      title: names.join(' + '),
      subtitle:
        ids.length > 1
          ? `Running ${ids.length} parallel steps concurrently`
          : first?.subtitle || first?.kind || 'Step',
    };
  };

  const walkScope = (
    startIds: string[],
    initialIncomingEdges: string[],
    visited: Set<string>
  ): ExecutionWaveStep[] => {
    const steps: ExecutionWaveStep[] = [];
    let frontier = startIds.filter((id) => nodeMap.has(id) && !visited.has(id));
    let incomingForFrontier = initialIncomingEdges;

    let guard = 0;
    while (frontier.length > 0 && guard < 150) {
      guard++;
      const waveIds: string[] = [];
      for (const id of frontier) {
        if (!visited.has(id)) {
          visited.add(id);
          waveIds.push(id);
        }
      }
      if (waveIds.length === 0) break;

      steps.push(makeWave(waveIds, incomingForFrontier));

      // If any node in this wave is a nested GroupBox (Scope, ForEach, Parallel, Fault), walk inside it next!
      for (const id of waveIds) {
        const node = nodeMap.get(id)!;
        if (node.isGroupBox) {
          const innerKids = childrenByParent.get(id) ?? [];
          if (innerKids.length > 0) {
            if (node.kind === 'parallel') {
              const innerIncomingTargets = new Set(
                model.edges
                  .filter((e) => innerKids.some((k) => k.id === e.target))
                  .map((e) => e.target)
              );
              const branchStarts = innerKids
                .filter((k) => !innerIncomingTargets.has(k.id))
                .map((k) => k.id);
              steps.push(...walkScope(branchStarts, [], visited));
            } else {
              const normalKids = innerKids.filter(
                (k) => k.kind !== 'catch' && k.kind !== 'catchAll'
              );
              const faultKids = innerKids.filter(
                (k) => k.kind === 'catch' || k.kind === 'catchAll'
              );
              const innerIncomingTargets = new Set(
                model.edges
                  .filter((e) => normalKids.some((k) => k.id === e.target))
                  .map((e) => e.target)
              );
              const entryNormal = normalKids
                .filter((k) => !innerIncomingTargets.has(k.id))
                .map((k) => k.id);
              steps.push(...walkScope(entryNormal, [], visited));

              if (simulateFault && faultKids.length > 0) {
                const faultEdges = model.edges
                  .filter((e) => e.edgeKind === 'fault' && faultKids.some((fk) => fk.id === e.target))
                  .map((e) => `${e.source}->${e.target}`);
                steps.push(...walkScope(faultKids.map((k) => k.id), faultEdges, visited));
              }
            }
          }
        }
      }

      // Advance to the next node(s) at this scope level and record exact incoming edge keys!
      const nextNodeSet = new Set<string>();
      const nextEdges: string[] = [];

      for (const id of waveIds) {
        const node = nodeMap.get(id)!;
        const outs = (outEdges.get(id) ?? []).filter((e) => {
          const target = nodeMap.get(e.target);
          if (!target || target.parentId !== node.parentId) return false;
          if (e.edgeKind === 'fault' && !simulateFault) return false;
          if (e.edgeKind === 'removed') return false;
          return true;
        });

        if (node.kind === 'switch' && outs.length > 0) {
          const chosenTargetId = selectedSwitchRoutes[node.id] || outs[0].target;
          const chosenEdge = outs.find((e) => e.target === chosenTargetId) || outs[0];
          if (!visited.has(chosenEdge.target)) {
            nextNodeSet.add(chosenEdge.target);
            nextEdges.push(`${chosenEdge.source}->${chosenEdge.target}`);
          }
        } else {
          for (const e of outs) {
            if (!visited.has(e.target)) {
              nextNodeSet.add(e.target);
              nextEdges.push(`${e.source}->${e.target}`);
            }
          }
        }
      }

      frontier = Array.from(nextNodeSet);
      incomingForFrontier = nextEdges;
    }

    return steps;
  };

  const rootNodes = realNodes.filter((n) => !n.parentId);
  const rootIncomingTargets = new Set(
    model.edges
      .filter((e) => rootNodes.some((r) => r.id === e.target) && rootNodes.some((r) => r.id === e.source))
      .map((e) => e.target)
  );
  const roots = rootNodes.filter((r) => !rootIncomingTargets.has(r.id)).map((r) => r.id);
  return walkScope(roots.length > 0 ? roots : [rootNodes[0].id], [], new Set<string>());
}

function toReactFlowElements(
  model: WorkflowGraphModel,
  orientation: GraphOrientation,
  selectedNodeId: string | null,
  activeDiffFocusId: string | null,
  walkthroughNodeIds: Set<string>,
  walkthroughEdgeKeys: Set<string>,
  overlayBlend: number | undefined,
  focusMode: boolean,
  highlightDiffs: boolean,
  searchQuery: string,
  onToggleCollapse: (activityId: string) => void
): { nodes: Node[]; edges: Edge[] } {
  const q = searchQuery.trim().toLowerCase();

  const resolvedSelectedId = selectedNodeId
    ? model.nodes.find((n) => n.id === selectedNodeId || n.activityId === selectedNodeId)?.id ??
      selectedNodeId
    : null;

  const focusedIds = new Set<string>();
  if (focusMode) {
    if (resolvedSelectedId) {
      focusedIds.add(resolvedSelectedId);
      for (const e of model.edges) {
        if (e.source === resolvedSelectedId) focusedIds.add(e.target);
        if (e.target === resolvedSelectedId) focusedIds.add(e.source);
      }
    } else {
      for (const n of model.nodes) {
        if (n.diffStatus !== 'unchanged') {
          focusedIds.add(n.id);
          for (const e of model.edges) {
            if (e.source === n.id) focusedIds.add(e.target);
            if (e.target === n.id) focusedIds.add(e.source);
          }
        }
      }
    }
  }

  const nodes: Node[] = model.nodes.map((gn) => {
    const matchesSearch =
      !q ||
      gn.label.toLowerCase().includes(q) ||
      (gn.subtitle?.toLowerCase().includes(q) ?? false) ||
      gn.kind.toLowerCase().includes(q);
    const dimmedByFocus = focusMode && focusedIds.size > 0 && !focusedIds.has(gn.id);
    const dimmedBySearch = Boolean(q) && !matchesSearch;

    const isThisSelected = Boolean(
      selectedNodeId && (selectedNodeId === gn.id || selectedNodeId === gn.activityId)
    );
    const isThisDiffFocus = Boolean(
      activeDiffFocusId && (activeDiffFocusId === gn.id || activeDiffFocusId === gn.activityId)
    );

    const data: ActivityNodeData = {
      graphNode: gn,
      orientation,
      isSelected: isThisSelected,
      isActiveDiffFocus: isThisDiffFocus,
      isReplayActive: false,
      isFlowTracing: walkthroughNodeIds.has(gn.id),
      overlayBlend,
      isDimmed: dimmedByFocus || dimmedBySearch,
      highlightDiffs,
      onToggleCollapse,
    };

    return {
      id: gn.id,
      type: gn.isGroupBox ? 'oicScope' : 'oicActivity',
      position: { x: gn.x, y: gn.y },
      parentId: gn.parentId ?? undefined,
      extent: gn.parentId ? ('parent' as const) : undefined,
      zIndex: gn.isGroupBox ? 1 : 10,
      data,
      draggable: false,
      selectable: !gn.isGhost,
    };
  });

  const edges: Edge[] = model.edges.map((ge) => {
    const styleInfo = getEdgeStroke(ge.edgeKind, ge.diffStatus);
    const isDimmed =
      focusMode &&
      focusedIds.size > 0 &&
      (!focusedIds.has(ge.source) || !focusedIds.has(ge.target));

    const overlayEdgeDimmed =
      overlayBlend !== undefined
        ? (ge.diffStatus === 'added' && overlayBlend < 0.25) ||
          ((ge.edgeKind === 'removed' || ge.diffStatus === 'removed') && overlayBlend > 0.75)
        : false;

    // Animated dashed wire ONLY on the exact incoming edge arriving at the current Walkthrough step!
    const isFlowActive =
      walkthroughEdgeKeys.size > 0 && walkthroughEdgeKeys.has(`${ge.source}->${ge.target}`);

    const edgeData: AnimatedFlowEdgeData = {
      edgeKind: ge.edgeKind,
      diffStatus: ge.diffStatus,
      label: ge.label,
      isDimmed: isDimmed || overlayEdgeDimmed,
      isFlowActive,
    };
    return {
      id: ge.id,
      source: ge.source,
      target: ge.target,
      type: 'animatedFlow',
      data: edgeData,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 15,
        height: 15,
        color: isFlowActive ? 'var(--accent-blueprint)' : styleInfo.stroke,
      },
    };
  });

  return { nodes, edges };
}

interface SinglePaneProps {
  paneId: string;
  label?: string;
  model: WorkflowGraphModel;
  orientation: GraphOrientation;
  selectedNodeId: string | null;
  activeDiffFocusId: string | null;
  walkthroughNodeIds: Set<string>;
  walkthroughEdgeKeys: Set<string>;
  overlayBlend?: number;
  focusMode: boolean;
  highlightDiffs: boolean;
  showMiniMap?: boolean;
  searchQuery: string;
  externalViewport?: Viewport | null;
  onViewportChange?: (vp: Viewport) => void;
  onSelectNode: (node: WorkflowGraphNode) => void;
  onToggleCollapse: (activityId: string) => void;
  centerOnNodeId?: string | null;
}

const FlowPaneInner: React.FC<SinglePaneProps> = ({
  label,
  model,
  orientation,
  selectedNodeId,
  activeDiffFocusId,
  walkthroughNodeIds,
  walkthroughEdgeKeys,
  overlayBlend,
  focusMode,
  highlightDiffs,
  showMiniMap = true,
  searchQuery,
  externalViewport,
  onViewportChange,
  onSelectNode,
  onToggleCollapse,
  centerOnNodeId,
}) => {
  const { fitView, setCenter, setViewport, getViewport } = useReactFlow();
  const isSyncingRef = useRef(false);
  const [zoomPct, setZoomPct] = useState(100);

  const { nodes, edges } = useMemo(
    () =>
      toReactFlowElements(
        model,
        orientation,
        selectedNodeId,
        activeDiffFocusId,
        walkthroughNodeIds,
        walkthroughEdgeKeys,
        overlayBlend,
        focusMode,
        highlightDiffs,
        searchQuery,
        onToggleCollapse
      ),
    [
      model,
      orientation,
      selectedNodeId,
      activeDiffFocusId,
      walkthroughNodeIds,
      walkthroughEdgeKeys,
      overlayBlend,
      focusMode,
      highlightDiffs,
      searchQuery,
      onToggleCollapse,
    ]
  );

  useEffect(() => {
    if (model.nodes.length === 0) return;
    const timer = setTimeout(() => {
      if (orientation === 'RIGHT' && model.nodes.length > 5) {
        const focusTarget =
          model.nodes.find((n) => n.diffStatus !== 'unchanged' && !n.isGroupBox) ||
          model.nodes[0];
        if (focusTarget) {
          const cx = (focusTarget.absX ?? focusTarget.x) + focusTarget.width / 2;
          const cy = (focusTarget.absY ?? focusTarget.y) + focusTarget.height / 2;
          setCenter(cx, cy, { zoom: 0.82, duration: 260 });
          return;
        }
      }
      fitView({ padding: 0.22, duration: 260, maxZoom: 0.94, minZoom: 0.48 });
    }, 45);
    return () => clearTimeout(timer);
  }, [model.nodes.length, orientation, fitView, setCenter]);

  useEffect(() => {
    if (!centerOnNodeId) return;
    const target = model.nodes.find(
      (n) => n.id === centerOnNodeId || n.activityId === centerOnNodeId
    );
    if (target) {
      const cx = (target.absX ?? target.x) + target.width / 2;
      const cy = (target.absY ?? target.y) + target.height / 2;
      setCenter(cx, cy, {
        zoom: Math.max(0.86, getViewport().zoom),
        duration: 320,
      });
    }
  }, [centerOnNodeId, model.nodes, setCenter, getViewport]);

  useEffect(() => {
    if (!externalViewport) return;
    const curr = getViewport();
    if (
      Math.abs(curr.x - externalViewport.x) > 1 ||
      Math.abs(curr.y - externalViewport.y) > 1 ||
      Math.abs(curr.zoom - externalViewport.zoom) > 0.005
    ) {
      isSyncingRef.current = true;
      setViewport(externalViewport, { duration: 0 });
      setZoomPct(Math.round(externalViewport.zoom * 100));
      setTimeout(() => {
        isSyncingRef.current = false;
      }, 16);
    }
  }, [externalViewport, setViewport, getViewport]);

  return (
    <div className="relative w-full h-full studio-canvas-bg">
      {label && (
        <div className="absolute top-3 left-3 z-10 px-3 py-1 rounded-full studio-bar border border-[var(--border-hairline)] text-[11.5px] font-medium text-[var(--ink-secondary)]">
          {label}
        </div>
      )}

      <div className="absolute bottom-4 left-14 z-10 px-2.5 py-1 rounded-full studio-bar border border-[var(--border-hairline)] font-mono-tech text-[11px] text-[var(--ink-muted)]">
        {zoomPct}% · {model.nodes.filter((n) => !n.isGhost).length} steps
      </div>

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onlyRenderVisibleElements
        minZoom={0.18}
        maxZoom={2.2}
        fitView
        onNodeClick={(_, rfNode) => {
          const d = rfNode.data as ActivityNodeData;
          if (!d.graphNode.isGhost) onSelectNode(d.graphNode);
        }}
        onMove={(_, vp) => {
          setZoomPct(Math.round(vp.zoom * 100));
          if (!isSyncingRef.current && onViewportChange) {
            onViewportChange(vp);
          }
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.1} color="var(--grid-dot)" />
        <Controls showInteractive={false} position="bottom-left" />
        {showMiniMap && (
          <MiniMap
            position="bottom-right"
            style={{ width: 132, height: 84 }}
            pannable
            zoomable
            nodeColor={(n) => {
              const gn = (n.data as ActivityNodeData)?.graphNode;
              if (!gn) return '#6e727d';
              if (gn.diffStatus === 'added') return '#059669';
              if (gn.diffStatus === 'removed') return '#dc2626';
              if (gn.diffStatus === 'modified') return '#d97706';
              if (gn.diffStatus === 'renamed' || gn.diffStatus === 'moved') return '#0f62fe';
              return '#94a3b8';
            }}
            maskColor="rgba(0, 0, 0, 0.12)"
          />
        )}
      </ReactFlow>
    </div>
  );
};

const FlowPane: React.FC<SinglePaneProps> = (props) => (
  <ReactFlowProvider>
    <FlowPaneInner {...props} />
  </ReactFlowProvider>
);

interface FlowComparisonCanvasProps {
  mode: 'explore' | 'compare';
  integration?: CanonicalIntegration;
  comparison?: IntegrationComparisonResult;
  selectedActivityId: string | null;
  selectedDiffId?: string | null;
  onSelectActivity: (activity: CanonicalActivity, diffItem?: WorkflowGraphNode['diffItem']) => void;
}

export const FlowComparisonCanvas: React.FC<FlowComparisonCanvasProps> = ({
  mode,
  integration,
  comparison,
  selectedActivityId,
  selectedDiffId,
  onSelectActivity,
}) => {
  const [visualMode, setVisualMode] = useState<VisualComparisonMode>(
    mode === 'compare' ? 'unified' : 'original'
  );
  const [orientation, setOrientation] = useState<GraphOrientation>('DOWN');
  const [collapsedScopes, setCollapsedScopes] = useState<Set<string>>(new Set());
  const [focusMode, setFocusMode] = useState(false);
  const [highlightDiffs, setHighlightDiffs] = useState(mode === 'compare');
  const [searchQuery, setSearchQuery] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLayouting, setIsLayouting] = useState(false);

  const [sharedViewport, setSharedViewport] = useState<Viewport | null>(null);
  const [selectedBeforeId, setSelectedBeforeId] = useState<string | null>(null);
  const [selectedAfterId, setSelectedAfterId] = useState<string | null>(null);
  const [centerBeforeNodeId, setCenterBeforeNodeId] = useState<string | null>(null);
  const [centerAfterNodeId, setCenterAfterNodeId] = useState<string | null>(null);

  // ============================================================================
  // 1. DIFFERENCE FINDER STATE (Strictly for jumping between detected diffs)
  //    diffCursor === -1 means no diff focused yet; first Next Diff click lands on Diff 1!
  // ============================================================================
  const [diffCursor, setDiffCursor] = useState(-1);
  const [activeDiffBeforeId, setActiveDiffBeforeId] = useState<string | null>(null);
  const [activeDiffAfterId, setActiveDiffAfterId] = useState<string | null>(null);
  const internalSelectionRef = useRef<string | null>(null);

  // ============================================================================
  // 2. OVERLAY BLEND STATE (0 = Old Flow, 1 = New Flow)
  // ============================================================================
  const [overlayBlend, setOverlayBlend] = useState(0.5);

  // ============================================================================
  // 3. FLOW WALKTHROUGH STATE (Strictly for node-by-node execution simulation)
  // ============================================================================
  const [walkthroughIdx, setWalkthroughIdx] = useState(0);
  const [walkthroughPlaying, setWalkthroughPlaying] = useState(false);
  const [selectedSwitchRoutes, setSelectedSwitchRoutes] = useState<Record<string, string>>({});
  const [simulateFault, setSimulateFault] = useState(false);

  const [primaryModel, setPrimaryModel] = useState<WorkflowGraphModel>({
    nodes: [],
    edges: [],
    replayOrder: [],
    collapsibleIds: [],
  });
  const [splitRightModel, setSplitRightModel] = useState<WorkflowGraphModel>({
    nodes: [],
    edges: [],
    replayOrder: [],
    collapsibleIds: [],
  });

  // Reset per-integration state cleanly when switching archives or integrations
  useEffect(() => {
    setDiffCursor(-1);
    setWalkthroughIdx(0);
    setWalkthroughPlaying(false);
    setActiveDiffBeforeId(null);
    setActiveDiffAfterId(null);
    setSplitRightModel({ nodes: [], edges: [], replayOrder: [], collapsibleIds: [] });
    if (mode === 'explore') {
      setVisualMode('original');
    } else if (visualMode === 'original' && comparison) {
      setVisualMode('unified');
    }
  }, [mode, comparison?.integrationKey, integration?.id]);

  const toggleScopeCollapse = useCallback((activityId: string) => {
    setCollapsedScopes((prev) => {
      const next = new Set(prev);
      if (next.has(activityId)) next.delete(activityId);
      else next.add(activityId);
      return next;
    });
  }, []);

  // Build & compute ELK layouts for the active view mode
  useEffect(() => {
    let cancelled = false;

    const computeLayouts = async () => {
      setIsLayouting(true);
      try {
        if (mode === 'explore' && integration) {
          const raw = buildSingleIntegrationGraph(integration, 'explore', undefined, collapsedScopes);
          const laid = await layoutGraphAsync(raw, orientation);
          if (!cancelled) setPrimaryModel(laid);
          return;
        }

        if (!comparison) return;

        if (visualMode === 'unified' || visualMode === 'overlay') {
          const raw = buildUnifiedComparisonGraph(comparison, collapsedScopes);
          const laid = await layoutGraphAsync(raw, orientation);
          if (!cancelled) setPrimaryModel(laid);
        } else if (visualMode === 'replay') {
          // Walkthrough runs on the clean Updated integration (so removed ghosts don't pollute execution flow!)
          const targetInt = comparison.after || comparison.before;
          if (targetInt) {
            const raw = buildSingleIntegrationGraph(
              targetInt,
              comparison.after ? 'after' : 'before',
              comparison,
              collapsedScopes
            );
            const laid = await layoutGraphAsync(raw, orientation);
            if (!cancelled) setPrimaryModel(laid);
          }
        } else if (visualMode === 'original' && comparison.before) {
          const raw = buildSingleIntegrationGraph(comparison.before, 'before', comparison, collapsedScopes);
          const laid = await layoutGraphAsync(raw, orientation);
          if (!cancelled) setPrimaryModel(laid);
        } else if (visualMode === 'updated' && comparison.after) {
          const raw = buildSingleIntegrationGraph(comparison.after, 'after', comparison, collapsedScopes);
          const laid = await layoutGraphAsync(raw, orientation);
          if (!cancelled) setPrimaryModel(laid);
        } else if (visualMode === 'split') {
          const rawL = comparison.before
            ? buildSingleIntegrationGraph(comparison.before, 'before', comparison, collapsedScopes)
            : { nodes: [], edges: [], replayOrder: [], collapsibleIds: [] };
          const rawR = comparison.after
            ? buildSingleIntegrationGraph(comparison.after, 'after', comparison, collapsedScopes)
            : { nodes: [], edges: [], replayOrder: [], collapsibleIds: [] };
          const [laidL, laidR] = await Promise.all([
            layoutGraphAsync(rawL, orientation),
            layoutGraphAsync(rawR, orientation),
          ]);
          if (!cancelled) {
            setPrimaryModel(laidL);
            setSplitRightModel(laidR);
          }
        }
      } finally {
        if (!cancelled) setIsLayouting(false);
      }
    };

    computeLayouts();
    return () => {
      cancelled = true;
    };
  }, [mode, integration, comparison, visualMode, orientation, collapsedScopes]);

  // ============================================================================
  // DIFFERENCE FINDER: Always built from ALL real activity diffs in comparison!
  // Never loses removed steps in Split view and never drops counts across modes!
  // ============================================================================
  const allOrderedDiffs: ActivityDiffItem[] = useMemo(() => {
    if (!comparison) return [];
    const changed = comparison.activityDiffs.filter((d) => d.status !== 'unchanged');

    // Sort by visual coordinates from the active layout(s) so Prev / Next walks smoothly in flow order
    const coordOf = (d: ActivityDiffItem): { x: number; y: number } => {
      const aNode =
        (visualMode === 'split' ? splitRightModel.nodes : primaryModel.nodes).find(
          (n) =>
            (d.after && (n.id === d.after.id || n.activityId === d.after.id)) ||
            (d.status === 'removed' && d.before && n.id === `removed_${d.before.id}`)
        );
      if (aNode) return { x: aNode.absX ?? aNode.x, y: aNode.absY ?? aNode.y };
      const bNode = primaryModel.nodes.find(
        (n) => d.before && (n.id === d.before.id || n.activityId === d.before.id)
      );
      if (bNode) return { x: bNode.absX ?? bNode.x, y: bNode.absY ?? bNode.y };
      return { x: 0, y: (d.after?.orderIndex ?? d.before?.orderIndex ?? 0) * 100 };
    };

    return [...changed].sort((a, b) => {
      const ca = coordOf(a);
      const cb = coordOf(b);
      return orientation === 'RIGHT' ? ca.x - cb.x || ca.y - cb.y : ca.y - cb.y || ca.x - cb.x;
    });
  }, [comparison, primaryModel.nodes, splitRightModel.nodes, visualMode, orientation]);

  const jumpToDiffIndex = useCallback(
    (nextIndex: number) => {
      if (allOrderedDiffs.length === 0) return;
      const wrapped = (nextIndex + allOrderedDiffs.length) % allOrderedDiffs.length;
      setDiffCursor(wrapped);
      const diff = allOrderedDiffs[wrapped];

      const beforeId = diff.before?.id ?? null;
      const afterId =
        diff.status === 'removed' && visualMode !== 'split' && diff.before
          ? `removed_${diff.before.id}`
          : diff.after?.id ?? null;

      setActiveDiffBeforeId(beforeId);
      setActiveDiffAfterId(afterId);
      setSelectedBeforeId(beforeId);
      setSelectedAfterId(afterId);
      setCenterBeforeNodeId(beforeId);
      setCenterAfterNodeId(afterId);

      const act = diff.after || diff.before;
      if (act) {
        internalSelectionRef.current = `${act.id}::${diff.id}`;
        onSelectActivity(act, diff);
      }
    },
    [allOrderedDiffs, visualMode, onSelectActivity]
  );

  // Keep active diff focus IDs valid if user switches between Combined and Side-by-Side
  useEffect(() => {
    if (diffCursor < 0 || diffCursor >= allOrderedDiffs.length) return;
    if (visualMode !== 'unified' && visualMode !== 'split') return;
    const diff = allOrderedDiffs[diffCursor];
    const beforeId = diff.before?.id ?? null;
    const afterId =
      diff.status === 'removed' && visualMode !== 'split' && diff.before
        ? `removed_${diff.before.id}`
        : diff.after?.id ?? null;
    setActiveDiffBeforeId(beforeId);
    setActiveDiffAfterId(afterId);
    setSelectedBeforeId(beforeId);
    setSelectedAfterId(afterId);
  }, [visualMode, diffCursor, allOrderedDiffs]);

  // ============================================================================
  // WALKTHROUGH: True Node-by-Node Execution Waves (Switch + Parallel + Fault!)
  // ============================================================================
  const switchChoices = useMemo(() => {
    return primaryModel.nodes
      .filter((n) => n.kind === 'switch' && !n.isGhost)
      .map((sw) => {
        const routes = primaryModel.edges
          .filter((e) => e.source === sw.id)
          .map((e) => primaryModel.nodes.find((n) => n.id === e.target))
          .filter((n): n is WorkflowGraphNode => Boolean(n));
        return { switchNode: sw, routes };
      })
      .filter((item) => item.routes.length > 1);
  }, [primaryModel]);

  const walkthroughWaves = useMemo(
    () =>
      visualMode === 'replay'
        ? buildWalkthroughWaves(primaryModel, selectedSwitchRoutes, simulateFault)
        : [],
    [visualMode, primaryModel, selectedSwitchRoutes, simulateFault]
  );

  const activeWalkthroughWave =
    visualMode === 'replay' && walkthroughWaves.length > 0
      ? walkthroughWaves[walkthroughIdx % walkthroughWaves.length]
      : undefined;

  const walkthroughNodeIds = useMemo(
    () => new Set(activeWalkthroughWave?.nodeIds ?? []),
    [activeWalkthroughWave]
  );

  const walkthroughEdgeKeys = useMemo(
    () => new Set(activeWalkthroughWave?.incomingEdgeKeys ?? []),
    [activeWalkthroughWave]
  );

  useEffect(() => {
    if (visualMode !== 'replay' || !walkthroughPlaying || walkthroughWaves.length === 0) return;
    const timer = setInterval(() => {
      setWalkthroughIdx((i) => (i + 1) % walkthroughWaves.length);
    }, 1500);
    return () => clearInterval(timer);
  }, [visualMode, walkthroughPlaying, walkthroughWaves.length]);

  // Center gently on current Walkthrough step when user steps through manually or via Play
  useEffect(() => {
    if (visualMode !== 'replay' || !activeWalkthroughWave) return;
    const firstId = activeWalkthroughWave.nodeIds[0];
    if (firstId) {
      setCenterAfterNodeId(firstId);
      const found = primaryModel.nodes.find((n) => n.id === firstId);
      if (found) {
        internalSelectionRef.current = `${found.activity.id}::${found.diffItem?.id ?? ''}`;
        onSelectActivity(found.activity, found.diffItem);
      }
    }
  }, [visualMode, walkthroughIdx, activeWalkthroughWave?.nodeIds[0]]);

  // Sync external selection ONLY when triggered outside the canvas (Left Rail / Summary)
  useEffect(() => {
    if (!selectedActivityId) return;
    if (visualMode === 'replay') return;

    const sig = `${selectedActivityId}::${selectedDiffId ?? ''}`;
    if (internalSelectionRef.current === sig) {
      internalSelectionRef.current = null;
      return;
    }

    if (comparison) {
      // Match strictly by unique diff.id first, then after.id, and only fall back to before.id
      // (prevents before/after sequential ID collisions like act_18 in before vs act_18 in after!)
      const diff =
        (selectedDiffId
          ? comparison.activityDiffs.find((d) => d.id === selectedDiffId)
          : undefined) ||
        comparison.activityDiffs.find((d) => d.after?.id === selectedActivityId) ||
        comparison.activityDiffs.find((d) => d.before?.id === selectedActivityId);

      const bId = diff?.before?.id ?? null;
      const aId =
        diff?.status === 'removed' && visualMode !== 'split' && diff.before
          ? `removed_${diff.before.id}`
          : diff?.after?.id ?? selectedActivityId;

      setSelectedBeforeId(bId);
      setSelectedAfterId(aId);
      if (diff && diff.status !== 'unchanged') {
        setActiveDiffBeforeId(bId);
        setActiveDiffAfterId(aId);
        const idx = allOrderedDiffs.findIndex((d) => d.id === diff.id);
        if (idx >= 0) setDiffCursor(idx);
      } else {
        setActiveDiffBeforeId(null);
        setActiveDiffAfterId(null);
      }
      setCenterBeforeNodeId(bId);
      setCenterAfterNodeId(aId);
    } else {
      setSelectedAfterId(selectedActivityId);
      setCenterAfterNodeId(selectedActivityId);
    }
  }, [selectedActivityId, selectedDiffId, visualMode, comparison, allOrderedDiffs]);

  const handleNodeSelect = useCallback(
    (gn: WorkflowGraphNode, paneSide?: 'before' | 'after') => {
      // In Walkthrough mode, clicking a step jumps the walkthrough to that step (never touches Difference Finder!)
      if (visualMode === 'replay') {
        const waveIdx = walkthroughWaves.findIndex((w) => w.nodeIds.includes(gn.id));
        if (waveIdx >= 0) {
          setWalkthroughPlaying(false);
          setWalkthroughIdx(waveIdx);
        }
        internalSelectionRef.current = `${gn.activity.id}::${gn.diffItem?.id ?? ''}`;
        onSelectActivity(gn.activity, gn.diffItem);
        return;
      }

      const bId =
        paneSide === 'before'
          ? gn.id
          : gn.diffItem?.before?.id ?? (gn.diffStatus === 'removed' ? gn.activityId : null);
      const aId =
        paneSide === 'after'
          ? gn.id
          : gn.diffItem?.after?.id ?? (gn.diffStatus !== 'removed' ? gn.id : null);

      setSelectedBeforeId(bId);
      setSelectedAfterId(aId);
      if (gn.diffStatus !== 'unchanged') {
        setActiveDiffBeforeId(bId);
        setActiveDiffAfterId(aId);
        // Match strictly by unique diff.id so shifted before/after IDs never collide
        const matchingIdx = gn.diffItem
          ? allOrderedDiffs.findIndex((d) => d.id === gn.diffItem!.id)
          : allOrderedDiffs.findIndex(
              (d) => (aId && d.after?.id === aId) || (bId && d.before?.id === bId)
            );
        if (matchingIdx >= 0) setDiffCursor(matchingIdx);
      } else {
        setActiveDiffBeforeId(null);
        setActiveDiffAfterId(null);
      }
      internalSelectionRef.current = `${gn.activity.id}::${gn.diffItem?.id ?? ''}`;
      onSelectActivity(gn.activity, gn.diffItem);
    },
    [visualMode, walkthroughWaves, onSelectActivity, allOrderedDiffs]
  );

  const handleExportSvg = () => {
    const svg = exportGraphToSvg(
      primaryModel,
      comparison?.name || integration?.name || 'OIC Integration Flow'
    );
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(comparison?.code || integration?.code || 'oic-flow').toLowerCase()}-${visualMode}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPng = () => {
    const svg = exportGraphToSvg(
      primaryModel,
      comparison?.name || integration?.name || 'OIC Integration Flow'
    );
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((pngBlob) => {
          if (pngBlob) {
            const pngUrl = URL.createObjectURL(pngBlob);
            const a = document.createElement('a');
            a.href = pngUrl;
            a.download = `${(comparison?.code || integration?.code || 'oic-flow').toLowerCase()}-${visualMode}.png`;
            a.click();
            URL.revokeObjectURL(pngUrl);
          }
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const currentDiffItem =
    diffCursor >= 0 && allOrderedDiffs.length > 0
      ? allOrderedDiffs[diffCursor % allOrderedDiffs.length]
      : undefined;

  return (
    <div
      className={`flex flex-col w-full h-full bg-[var(--bg-canvas)] ${
        isFullscreen ? 'fixed inset-0 z-50' : 'relative'
      }`}
    >
      {/* Clean Non-Overlapping Top Canvas Control Bar */}
      <div className="shrink-0 px-4 py-2 bg-[var(--bg-rail)] border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 z-20">
        {/* Left: Mode Switcher */}
        <div className="flex items-center gap-2">
          {mode === 'compare' && comparison ? (
            <div
              role="tablist"
              aria-label="Visual comparison modes"
              style={{ boxShadow: 'var(--shadow-node)' }}
              className="inline-flex items-center p-1 rounded-full studio-bar border border-[var(--border-hairline)]"
            >
              {(
                [
                  { id: 'unified', label: 'Combined' },
                  { id: 'split', label: 'Side-by-Side' },
                  { id: 'original', label: 'Old Flow' },
                  { id: 'updated', label: 'New Flow' },
                  { id: 'overlay', label: 'Overlay' },
                  { id: 'replay', label: 'Walkthrough' },
                ] as { id: VisualComparisonMode; label: string }[]
              ).map((tab) => {
                const active = visualMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setVisualMode(tab.id);
                      setWalkthroughPlaying(false);
                      if (tab.id === 'replay') {
                        setWalkthroughIdx(0);
                        setActiveDiffBeforeId(null);
                        setActiveDiffAfterId(null);
                      }
                    }}
                    className={`px-3 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer ${
                      active
                        ? 'bg-[var(--ink-primary)] text-[var(--ink-inverse)] shadow-sm'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div
              role="tablist"
              aria-label="Integration view modes"
              style={{ boxShadow: 'var(--shadow-node)' }}
              className="inline-flex items-center p-1 rounded-full studio-bar border border-[var(--border-hairline)]"
            >
              {(
                [
                  { id: 'original', label: 'Integration Flow' },
                  { id: 'replay', label: 'Walkthrough' },
                ] as { id: VisualComparisonMode; label: string }[]
              ).map((tab) => {
                const active = visualMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setVisualMode(tab.id);
                      setWalkthroughPlaying(false);
                      if (tab.id === 'replay') setWalkthroughIdx(0);
                    }}
                    className={`px-3 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer ${
                      active
                        ? 'bg-[var(--ink-primary)] text-[var(--ink-inverse)] shadow-sm'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}

          {isLayouting && (
            <span className="px-2.5 py-1 rounded-full studio-bar border border-[var(--border-hairline)] text-[11px] text-[var(--accent-blueprint)]">
              Laying out...
            </span>
          )}
        </div>

        {/* Right: Clean Tool Cluster */}
        <div
          style={{ boxShadow: 'var(--shadow-node)' }}
          className="inline-flex items-center gap-1 p-1 rounded-full studio-bar border border-[var(--border-hairline)]"
        >
          <div className="relative flex items-center pl-2">
            <Search size={12} className="text-[var(--ink-muted)] pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find step..."
              aria-label="Search activities in flow"
              className="pl-1.5 pr-2 py-1 w-28 sm:w-36 text-[12px] bg-transparent text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none"
            />
          </div>

          <div className="w-[1px] h-4 bg-[var(--border-hairline)]" />

          <button
            type="button"
            onClick={() => setOrientation((o) => (o === 'DOWN' ? 'RIGHT' : 'DOWN'))}
            title="Switch Top to Bottom / Left to Right layout"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          >
            {orientation === 'DOWN' ? <ArrowDown size={12} /> : <ArrowRight size={12} />}
            <span className="hidden xl:inline">
              {orientation === 'DOWN' ? 'Top to Bottom' : 'Left to Right'}
            </span>
          </button>

          {primaryModel.collapsibleIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (collapsedScopes.size > 0) setCollapsedScopes(new Set());
                else setCollapsedScopes(new Set(primaryModel.collapsibleIds));
              }}
              title={collapsedScopes.size > 0 ? 'Expand all scopes' : 'Collapse all scopes'}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              {collapsedScopes.size > 0 ? <UnfoldHorizontal size={12} /> : <FoldHorizontal size={12} />}
            </button>
          )}

          {mode === 'compare' && visualMode !== 'replay' && (
            <button
              type="button"
              onClick={() => setHighlightDiffs((h) => !h)}
              title="Highlight every added, modified, and removed step on the diagram"
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold transition-colors cursor-pointer ${
                highlightDiffs
                  ? 'bg-[var(--diff-modified-bg)] text-[var(--diff-modified)] border border-[var(--diff-modified-border)]'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Highlighter size={12} />
              <span className="hidden xl:inline">Highlight Changes</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setFocusMode((f) => !f)}
            title="Dim unrelated steps to focus on changes or the selected step"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium transition-colors cursor-pointer ${
              focusMode
                ? 'bg-[var(--accent-blueprint-soft)] text-[var(--accent-blueprint)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Focus size={12} />
            <span className="hidden xl:inline">Focus</span>
          </button>

          <button
            type="button"
            onClick={handleExportSvg}
            title="Export diagram as SVG"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          >
            <Download size={11} />
            <span>SVG</span>
          </button>

          <button
            type="button"
            onClick={handleExportPng}
            title="Export diagram as 2x PNG"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          >
            <span>PNG</span>
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((fs) => !fs)}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      </div>

      {/* Main Canvas Viewport */}
      <div className="relative flex-1 min-h-0 flex">
        {visualMode === 'split' && mode === 'compare' ? (
          orientation === 'RIGHT' ? (
            /* Horizontal Split -> Stacked TOP (Original) & BOTTOM (Updated) */
            <div className="grid grid-rows-[1fr_auto_1fr] w-full h-full">
              <div className="min-h-0 relative">
                <FlowPane
                  paneId="top"
                  label={`1 · Original (${comparison?.before?.version || 'v1'})`}
                  model={primaryModel}
                  orientation={orientation}
                  selectedNodeId={selectedBeforeId}
                  activeDiffFocusId={activeDiffBeforeId}
                  walkthroughNodeIds={new Set()}
                  walkthroughEdgeKeys={new Set()}
                  focusMode={focusMode}
                  highlightDiffs={highlightDiffs}
                  showMiniMap={false}
                  searchQuery={searchQuery}
                  externalViewport={sharedViewport}
                  onViewportChange={setSharedViewport}
                  onSelectNode={(n) => handleNodeSelect(n, 'before')}
                  onToggleCollapse={toggleScopeCollapse}
                  centerOnNodeId={centerBeforeNodeId}
                />
              </div>

              <div className="h-9 px-5 bg-[var(--bg-panel)] border-y border-[var(--border-strong)] flex items-center justify-between text-[11.5px] shadow-xs z-10">
                <span className="font-semibold text-[var(--ink-primary)]">
                  ↑ Original Diagram · Below: Updated Diagram ↓
                </span>
                <div className="flex items-center gap-3 font-mono-tech text-[11px]">
                  <span className="text-[var(--diff-added)] font-semibold">
                    +{comparison?.summary.addedActivities ?? 0} Added
                  </span>
                  <span className="text-[var(--diff-removed)] font-semibold">
                    -{comparison?.summary.removedActivities ?? 0} Removed
                  </span>
                  <span className="text-[var(--diff-modified)] font-semibold">
                    ~{comparison?.summary.modifiedActivities ?? 0} Modified
                  </span>
                  <span className="text-[var(--diff-moved)] font-semibold">
                    {(comparison?.summary.renamedActivities ?? 0) +
                      (comparison?.summary.movedActivities ?? 0)}{' '}
                    Renamed/Moved
                  </span>
                </div>
              </div>

              <div className="min-h-0 relative">
                <FlowPane
                  paneId="bottom"
                  label={`2 · Updated (${comparison?.after?.version || 'v2'})`}
                  model={splitRightModel}
                  orientation={orientation}
                  selectedNodeId={selectedAfterId}
                  activeDiffFocusId={activeDiffAfterId}
                  walkthroughNodeIds={new Set()}
                  walkthroughEdgeKeys={new Set()}
                  focusMode={focusMode}
                  highlightDiffs={highlightDiffs}
                  showMiniMap={false}
                  searchQuery={searchQuery}
                  externalViewport={sharedViewport}
                  onViewportChange={setSharedViewport}
                  onSelectNode={(n) => handleNodeSelect(n, 'after')}
                  onToggleCollapse={toggleScopeCollapse}
                  centerOnNodeId={centerAfterNodeId}
                />
              </div>
            </div>
          ) : (
            /* Vertical Split -> Side-by-Side LEFT (Original) & RIGHT (Updated) */
            <div className="grid grid-cols-2 w-full h-full divide-x divide-[var(--border-strong)]">
              <FlowPane
                paneId="left"
                label={`1 · Original (${comparison?.before?.version || 'v1'})`}
                model={primaryModel}
                orientation={orientation}
                selectedNodeId={selectedBeforeId}
                activeDiffFocusId={activeDiffBeforeId}
                walkthroughNodeIds={new Set()}
                walkthroughEdgeKeys={new Set()}
                focusMode={focusMode}
                highlightDiffs={highlightDiffs}
                showMiniMap={false}
                searchQuery={searchQuery}
                externalViewport={sharedViewport}
                onViewportChange={setSharedViewport}
                onSelectNode={(n) => handleNodeSelect(n, 'before')}
                onToggleCollapse={toggleScopeCollapse}
                centerOnNodeId={centerBeforeNodeId}
              />
              <FlowPane
                paneId="right"
                label={`2 · Updated (${comparison?.after?.version || 'v2'})`}
                model={splitRightModel}
                orientation={orientation}
                selectedNodeId={selectedAfterId}
                activeDiffFocusId={activeDiffAfterId}
                walkthroughNodeIds={new Set()}
                walkthroughEdgeKeys={new Set()}
                focusMode={focusMode}
                highlightDiffs={highlightDiffs}
                showMiniMap={false}
                searchQuery={searchQuery}
                externalViewport={sharedViewport}
                onViewportChange={setSharedViewport}
                onSelectNode={(n) => handleNodeSelect(n, 'after')}
                onToggleCollapse={toggleScopeCollapse}
                centerOnNodeId={centerAfterNodeId}
              />
            </div>
          )
        ) : (
          <FlowPane
            paneId="main"
            label={
              visualMode === 'overlay'
                ? 'Overlay: drag the bottom slider to compare Old vs New in place'
                : visualMode === 'replay'
                ? 'Flow Walkthrough: step node by node through integration execution'
                : undefined
            }
            model={primaryModel}
            orientation={orientation}
            selectedNodeId={visualMode === 'replay' ? null : selectedAfterId}
            activeDiffFocusId={visualMode === 'replay' ? null : activeDiffAfterId}
            walkthroughNodeIds={walkthroughNodeIds}
            walkthroughEdgeKeys={walkthroughEdgeKeys}
            overlayBlend={visualMode === 'overlay' ? overlayBlend : undefined}
            focusMode={focusMode}
            highlightDiffs={visualMode === 'replay' ? false : highlightDiffs}
            showMiniMap={true}
            searchQuery={searchQuery}
            onSelectNode={(n) => handleNodeSelect(n, 'after')}
            onToggleCollapse={toggleScopeCollapse}
            centerOnNodeId={centerAfterNodeId}
          />
        )}

        {/* ========================================================================
            DOCK 1: DIFFERENCE FINDER (Only in Combined & Side-by-Side modes)
            Independent from Walkthrough! Always tracks ALL detected activity diffs!
           ======================================================================== */}
        {mode === 'compare' &&
          (visualMode === 'unified' || visualMode === 'split') &&
          allOrderedDiffs.length > 0 && (
            <div
              style={{ boxShadow: 'var(--shadow-instrument)' }}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-4 py-2 rounded-full studio-bar border border-[var(--border-strong)]"
            >
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--ink-primary)] shrink-0">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{
                    backgroundColor: !currentDiffItem
                      ? 'var(--accent-blueprint)'
                      : currentDiffItem.status === 'added'
                      ? 'var(--diff-added)'
                      : currentDiffItem.status === 'removed'
                      ? 'var(--diff-removed)'
                      : currentDiffItem.status === 'modified'
                      ? 'var(--diff-modified)'
                      : 'var(--diff-moved)',
                  }}
                />
                <span>
                  {diffCursor >= 0
                    ? `Diff ${(diffCursor % allOrderedDiffs.length) + 1} of ${allOrderedDiffs.length}`
                    : `${allOrderedDiffs.length} ${allOrderedDiffs.length === 1 ? 'Diff' : 'Diffs'} Found`}
                </span>
              </span>

              <span className="text-[12px] font-medium text-[var(--ink-secondary)] max-w-[240px] truncate">
                {currentDiffItem
                  ? `${currentDiffItem.after?.name || currentDiffItem.before?.name} (${currentDiffItem.status})`
                  : 'Click Next Diff to highlight each change'}
              </span>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    jumpToDiffIndex(diffCursor < 0 ? allOrderedDiffs.length - 1 : diffCursor - 1)
                  }
                  className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] cursor-pointer"
                >
                  ← Prev
                </button>
                <button
                  type="button"
                  onClick={() => jumpToDiffIndex(diffCursor < 0 ? 0 : diffCursor + 1)}
                  className="px-3 py-1 rounded-full text-[11px] font-semibold text-white cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #0f62fe, #0284c7)' }}
                >
                  Next Diff →
                </button>
              </div>
            </div>
          )}

        {/* ========================================================================
            DOCK 2: OVERLAY MORPH SLIDER (Only in Overlay mode)
           ======================================================================== */}
        {mode === 'compare' && visualMode === 'overlay' && (
          <div
            style={{ boxShadow: 'var(--shadow-instrument)' }}
            className="absolute bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3.5 px-5 py-3 rounded-full studio-bar border border-[var(--border-strong)]"
          >
            <button
              type="button"
              onClick={() => setOverlayBlend(0)}
              className={`px-2.5 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer ${
                overlayBlend <= 0.1
                  ? 'bg-[var(--diff-removed)] text-white'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              Old Flow
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={overlayBlend}
              onChange={(e) => setOverlayBlend(parseFloat(e.target.value))}
              aria-label="Blend between Old Flow and New Flow"
              className="w-44 sm:w-56 accent-[var(--accent-blueprint)] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setOverlayBlend(1)}
              className={`px-2.5 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer ${
                overlayBlend >= 0.9
                  ? 'bg-[var(--diff-added)] text-white'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              New Flow
            </button>
            <span className="font-mono-tech text-[11px] text-[var(--ink-muted)] w-10 text-right">
              {Math.round(overlayBlend * 100)}%
            </span>
          </div>
        )}

        {/* ========================================================================
            DOCK 3: FLOW WALKTHROUGH PLAYER (Only in Walkthrough mode)
            Steps node-by-node following Switch conditions & Parallel branches!
           ======================================================================== */}
        {visualMode === 'replay' && walkthroughWaves.length > 0 && (
          <div
            style={{ boxShadow: 'var(--shadow-instrument)' }}
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col gap-2 px-4 py-3 rounded-[18px] studio-bar border border-[var(--border-strong)] max-w-2xl w-[92%]"
          >
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label="Previous step"
                  onClick={() => {
                    setWalkthroughPlaying(false);
                    setWalkthroughIdx(
                      (i) => (i - 1 + walkthroughWaves.length) % walkthroughWaves.length
                    );
                  }}
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] cursor-pointer"
                >
                  <SkipBack size={14} />
                </button>
                <button
                  type="button"
                  aria-label={walkthroughPlaying ? 'Pause walkthrough' : 'Play walkthrough'}
                  onClick={() => setWalkthroughPlaying((p) => !p)}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-white hover:opacity-90 cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #0f62fe, #0284c7)' }}
                >
                  {walkthroughPlaying ? <Pause size={14} /> : <Play size={14} />}
                </button>
                <button
                  type="button"
                  aria-label="Next step"
                  onClick={() => {
                    setWalkthroughPlaying(false);
                    setWalkthroughIdx((i) => (i + 1) % walkthroughWaves.length);
                  }}
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] cursor-pointer"
                >
                  <SkipForward size={14} />
                </button>
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--accent-blueprint-soft)] text-[var(--accent-blueprint)] shrink-0">
                    Step {(walkthroughIdx % walkthroughWaves.length) + 1} of{' '}
                    {walkthroughWaves.length}
                  </span>
                  <span className="text-[13.5px] font-semibold truncate text-[var(--ink-primary)]">
                    {activeWalkthroughWave?.title}
                  </span>
                </div>
                <div className="text-[11.5px] text-[var(--ink-secondary)] truncate mt-0.5">
                  {activeWalkthroughWave?.subtitle}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  activeWalkthroughWave?.nodeIds[0] &&
                  setCenterAfterNodeId(activeWalkthroughWave.nodeIds[0])
                }
                title="Center on current step"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] cursor-pointer"
              >
                <Crosshair size={14} />
              </button>
            </div>

            {/* Condition Branch Picker + Fault Path Simulator */}
            {(switchChoices.length > 0 || primaryModel.nodes.some((n) => n.kind === 'catch' || n.kind === 'catchAll')) && (
              <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2 text-[11px]">
                {switchChoices.map(({ switchNode, routes }) => {
                  const chosen = selectedSwitchRoutes[switchNode.id] || routes[0]?.id;
                  return (
                    <div key={switchNode.id} className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[var(--ink-muted)] font-medium">
                        {switchNode.label} path:
                      </span>
                      {routes.map((rt) => (
                        <button
                          key={rt.id}
                          type="button"
                          onClick={() => {
                            setSelectedSwitchRoutes((prev) => ({ ...prev, [switchNode.id]: rt.id }));
                            setWalkthroughIdx(0);
                          }}
                          className={`px-2.5 py-0.5 rounded-full font-medium cursor-pointer transition-colors ${
                            chosen === rt.id
                              ? 'bg-[var(--ink-primary)] text-[var(--ink-inverse)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {rt.label}
                        </button>
                      ))}
                    </div>
                  );
                })}

                {primaryModel.nodes.some((n) => n.kind === 'catch' || n.kind === 'catchAll') && (
                  <label className="ml-auto inline-flex items-center gap-1.5 text-[var(--ink-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simulateFault}
                      onChange={(e) => {
                        setSimulateFault(e.target.checked);
                        setWalkthroughIdx(0);
                      }}
                    />
                    <span>Simulate Fault Path</span>
                  </label>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
