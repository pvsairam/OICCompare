import React, { useEffect, useMemo, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
} from '@xyflow/react';
import ELK from 'elkjs/lib/elk.bundled.js';
import {
  AlertTriangle,
  Code2,
  Database,
  FileCode2,
  Globe,
  Link2,
  Plug,
  Workflow,
} from 'lucide-react';
import type {
  ArchiveComparisonResult,
  DependencyNode,
  DependencyNodeKind,
  ParsedArchive,
} from '../../engine/model/canonical';
import { buildDependencyGraph } from '../../engine/dependencies/dependencyAnalyzer';

const elk = new ELK();

interface Props {
  archive: ParsedArchive;
  comparison?: ArchiveComparisonResult;
}

const KIND_META: Record<
  DependencyNodeKind,
  { label: string; accent: string; Icon: React.FC<{ size?: number }> }
> = {
  integration: { label: 'INTEGRATION', accent: 'var(--accent-blueprint)', Icon: Workflow },
  connection: { label: 'CONNECTION', accent: 'var(--diff-added)', Icon: Plug },
  lookup: { label: 'DVM LOOKUP', accent: 'var(--diff-modified)', Icon: Database },
  schema: { label: 'SCHEMA', accent: 'var(--ink-secondary)', Icon: FileCode2 },
  library: { label: 'JS LIBRARY', accent: 'var(--accent-signal)', Icon: Code2 },
  'child-integration': { label: 'CHILD FLOW', accent: 'var(--accent-blueprint)', Icon: Link2 },
  endpoint: { label: 'EXTERNAL HOST', accent: 'var(--ink-muted)', Icon: Globe },
};

const DependencyGraphInner: React.FC<Props> = ({ archive, comparison }) => {
  const model = useMemo(() => buildDependencyGraph(archive, comparison), [archive, comparison]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [rfNodes, setRfNodes] = useState<Node[]>([]);
  const [rfEdges, setRfEdges] = useState<Edge[]>([]);
  const [showInferredOnly, setShowInferredOnly] = useState(false);

  const blastRadiusIds = useMemo(() => {
    if (!selectedNodeId) return new Set<string>();
    return new Set([selectedNodeId, ...(model.blastRadiusByNodeId[selectedNodeId] ?? [])]);
  }, [selectedNodeId, model]);

  useEffect(() => {
    let cancelled = false;

    const runLayout = async () => {
      const visibleEdges = showInferredOnly
        ? model.edges.filter((e) => e.confidence === 'inferred')
        : model.edges;

      const graph = {
        id: 'dep-root',
        layoutOptions: {
          'elk.algorithm': 'layered',
          'elk.direction': 'RIGHT',
          'elk.layered.spacing.nodeNodeBetweenLayers': '100',
          'elk.spacing.nodeNode': '40',
        },
        children: model.nodes.map((n) => ({ id: n.id, width: 224, height: 64 })),
        edges: visibleEdges.map((e) => ({
          id: e.id,
          sources: [e.source],
          targets: [e.target],
        })),
      };

      const laid = await elk.layout(graph);
      if (cancelled) return;

      const pos = new Map<string, { x: number; y: number }>();
      for (const ch of laid.children ?? []) {
        pos.set(ch.id, { x: Math.round(ch.x ?? 0), y: Math.round(ch.y ?? 0) });
      }

      const nodes: Node[] = model.nodes.map((dn) => {
        const meta = KIND_META[dn.kind];
        const p = pos.get(dn.id) ?? { x: 0, y: 0 };
        const isSelected = selectedNodeId === dn.id;
        const inBlast = blastRadiusIds.has(dn.id);
        const dimmed = selectedNodeId !== null && !inBlast;

        return {
          id: dn.id,
          position: p,
          draggable: true,
          style: {
            width: 240,
            padding: '10px 14px',
            borderRadius: 14,
            background: 'var(--bg-panel)',
            boxShadow: 'var(--shadow-node)',
            border: `${isSelected ? 2 : 1}px solid ${
              isSelected
                ? 'var(--accent-signal)'
                : dn.impacted || (inBlast && selectedNodeId !== null)
                ? 'var(--diff-modified)'
                : 'var(--border-hairline)'
            }`,
            opacity: dimmed ? 0.22 : 1,
            fontFamily: 'var(--font-sans)',
          },
          data: {
            label: (
              <div className="flex flex-col text-left">
                <div className="flex items-center justify-between gap-1">
                  <span
                    style={{ color: meta.accent }}
                    className="font-mono-tech text-[9px] font-semibold uppercase tracking-wider"
                  >
                    {meta.label}
                  </span>
                  {dn.changeStatus && dn.changeStatus !== 'unchanged' && (
                    <span className="font-mono-tech text-[8.5px] font-bold uppercase px-1 bg-[var(--diff-modified-bg)] text-[var(--diff-modified)]">
                      {dn.changeStatus}
                    </span>
                  )}
                  {dn.impacted && (!dn.changeStatus || dn.changeStatus === 'unchanged') && (
                    <span className="font-mono-tech text-[8.5px] font-bold uppercase px-1 bg-[var(--diff-removed-bg)] text-[var(--diff-removed)]">
                      IMPACTED
                    </span>
                  )}
                </div>
                <div className="font-display text-[12px] font-semibold text-[var(--ink-primary)] truncate mt-0.5">
                  {dn.label}
                </div>
                {dn.subLabel && (
                  <div className="font-mono-tech text-[9.5px] text-[var(--ink-muted)] truncate">
                    {dn.subLabel}
                  </div>
                )}
              </div>
            ),
          },
        };
      });

      const edges: Edge[] = visibleEdges.map((de) => {
        const isConfirmed = de.confidence === 'confirmed';
        const inBlast =
          selectedNodeId === null ||
          (blastRadiusIds.has(de.source) && blastRadiusIds.has(de.target));
        return {
          id: de.id,
          source: de.source,
          target: de.target,
          type: 'smoothstep',
          label: `${de.label}${isConfirmed ? '' : ' (inferred)'}`,
          labelStyle: {
            fontSize: 9.5,
            fontFamily: 'var(--font-mono)',
            fill: isConfirmed ? 'var(--ink-secondary)' : 'var(--diff-modified)',
          },
          labelBgStyle: { fill: 'var(--bg-canvas)', fillOpacity: 0.9 },
          style: {
            stroke: isConfirmed ? 'var(--border-strong)' : 'var(--diff-modified)',
            strokeWidth: inBlast && selectedNodeId ? 2 : 1.3,
            strokeDasharray: isConfirmed ? undefined : '5 4',
            opacity: inBlast ? 1 : 0.18,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: isConfirmed ? 'var(--border-strong)' : 'var(--diff-modified)',
          },
        };
      });

      setRfNodes(nodes);
      setRfEdges(edges);
    };

    runLayout();
    return () => {
      cancelled = true;
    };
  }, [model, selectedNodeId, blastRadiusIds, showInferredOnly]);

  const selectedNode: DependencyNode | undefined = model.nodes.find((n) => n.id === selectedNodeId);
  const impactedNodes = selectedNodeId
    ? (model.blastRadiusByNodeId[selectedNodeId] ?? [])
        .map((id) => model.nodes.find((n) => n.id === id))
        .filter((n): n is DependencyNode => Boolean(n))
    : [];

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg-canvas)]">
      {/* Main Interactive Dependency Canvas */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="px-4 py-2 bg-[var(--bg-panel)] border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 font-mono-tech text-[11px] text-[var(--ink-secondary)]">
            <span className="font-semibold text-[var(--ink-primary)]">
              Architecture &amp; Dependency Map
            </span>
            <span>
              {model.nodes.length} components · {model.edges.length} relationships
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-5 h-[2px] bg-[var(--border-strong)]" /> Confirmed
            </span>
            <span className="flex items-center gap-1.5 text-[var(--diff-modified)]">
              <span className="inline-block w-5 border-t-2 border-dashed border-[var(--diff-modified)]" />{' '}
              Inferred
            </span>
          </div>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 font-mono-tech text-[11px] text-[var(--ink-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={showInferredOnly}
                onChange={(e) => setShowInferredOnly(e.target.checked)}
              />
              Inferred links only
            </label>
            {selectedNodeId && (
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                className="px-2 py-0.5 text-[10.5px] font-mono-tech border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]"
              >
                Clear Blast Radius
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 studio-canvas-bg">
          <ReactFlow
            nodes={rfNodes}
            edges={rfEdges}
            fitView
            onNodeClick={(_, node) => setSelectedNodeId(node.id)}
            onPaneClick={() => setSelectedNodeId(null)}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--grid-dot)" />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
      </div>

      {/* Right Blast Radius & Evidence Panel */}
      <aside className="w-80 shrink-0 bg-[var(--bg-panel)] border-l border-[var(--border-hairline)] flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
          <div className="font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Impact &amp; Blast Radius Analysis
          </div>
          <div className="font-display text-[13.5px] font-bold text-[var(--ink-primary)] mt-0.5">
            {selectedNode ? selectedNode.label : 'Select any component'}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-[12px]">
          {selectedNode ? (
            <>
              <div className="border border-[var(--border-hairline)] divide-y divide-[var(--border-subtle)]">
                <div className="grid grid-cols-[90px_1fr] px-2.5 py-1.5">
                  <span className="font-mono-tech text-[10.5px] text-[var(--ink-muted)]">Kind</span>
                  <span className="font-mono-tech text-[11px] uppercase">{selectedNode.kind}</span>
                </div>
                {Object.entries(selectedNode.metadata).map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[90px_1fr] px-2.5 py-1.5 gap-1">
                    <span className="font-mono-tech text-[10.5px] text-[var(--ink-muted)] truncate">
                      {k}
                    </span>
                    <span className="font-mono-tech text-[11px] break-all">{v || '-'}</span>
                  </div>
                ))}
              </div>

              <div>
                <div className="flex items-center gap-1.5 font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-[var(--diff-modified)] mb-2">
                  <AlertTriangle size={12} />
                  <span>Potentially Impacted Dependents ({impactedNodes.length})</span>
                </div>
                {impactedNodes.length === 0 ? (
                  <p className="text-[11.5px] text-[var(--ink-muted)]">
                    No upstream integrations in this archive depend on this component.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {impactedNodes.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => setSelectedNodeId(n.id)}
                        className="w-full text-left px-2.5 py-2 border border-[var(--diff-modified-border)] bg-[var(--diff-modified-bg)] hover:opacity-90"
                      >
                        <div className="font-display text-[12px] font-semibold text-[var(--ink-primary)]">
                          {n.label}
                        </div>
                        <div className="font-mono-tech text-[10px] text-[var(--ink-secondary)]">
                          {n.kind} · {n.subLabel}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-3 text-[var(--ink-secondary)]">
              <p>
                Click any <strong>Connection</strong>, <strong>DVM Lookup</strong>,{' '}
                <strong>Schema</strong>, <strong>JS Library</strong>, or{' '}
                <strong>Child Integration</strong> to trace upstream blast radius.
              </p>
              <div className="p-3 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-1.5 font-mono-tech text-[10.5px]">
                <div className="font-semibold text-[var(--ink-primary)]">Evidence Guarantee</div>
                <div>
                  • <strong>Solid edges</strong> are deterministically confirmed from{' '}
                  <code>project.xml</code>, <code>.xsl</code>, or <code>.jca</code> references.
                </div>
                <div>
                  • <strong>Dashed edges</strong> are inferred heuristics (e.g., matching REST paths)
                  and explicitly labeled.
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};

export const DependencyGraphView: React.FC<Props> = (props) => (
  <ReactFlowProvider>
    <DependencyGraphInner {...props} />
  </ReactFlowProvider>
);
