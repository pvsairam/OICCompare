import React from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
} from '@xyflow/react';
import type { DiffStatus } from '../../engine/model/canonical';

export interface AnimatedFlowEdgeData extends Record<string, unknown> {
  edgeKind: 'sequence' | 'conditional' | 'parallel' | 'fault' | 'removed' | 'loop-back';
  diffStatus: DiffStatus;
  label?: string;
  isDimmed?: boolean;
  isFlowActive?: boolean; // True ONLY when sequential node-by-node tracer (or selection) is actively flowing across this edge!
}

function getWirePalette(
  edgeKind: AnimatedFlowEdgeData['edgeKind'],
  diffStatus: DiffStatus
): { stroke: string; pulse: string; pillBg: string; pillText: string } {
  if (edgeKind === 'removed' || diffStatus === 'removed') {
    return {
      stroke: 'var(--diff-removed)',
      pulse: 'var(--diff-removed)',
      pillBg: 'var(--diff-removed-bg)',
      pillText: 'var(--diff-removed)',
    };
  }
  if (edgeKind === 'fault') {
    return {
      stroke: 'var(--diff-fault)',
      pulse: 'var(--diff-fault)',
      pillBg: 'var(--diff-fault-bg)',
      pillText: 'var(--diff-fault)',
    };
  }
  if (diffStatus === 'added') {
    return {
      stroke: 'var(--diff-added)',
      pulse: 'var(--diff-added)',
      pillBg: 'var(--diff-added-bg)',
      pillText: 'var(--diff-added)',
    };
  }
  if (diffStatus === 'modified') {
    return {
      stroke: 'var(--diff-modified)',
      pulse: 'var(--diff-modified)',
      pillBg: 'var(--diff-modified-bg)',
      pillText: 'var(--diff-modified)',
    };
  }
  if (edgeKind === 'parallel' || edgeKind === 'conditional') {
    return {
      stroke: 'var(--accent-blueprint)',
      pulse: 'var(--accent-blueprint)',
      pillBg: 'var(--accent-blueprint-soft)',
      pillText: 'var(--accent-blueprint)',
    };
  }
  return {
    stroke: 'var(--flow-wire)',
    pulse: 'var(--accent-blueprint)',
    pillBg: 'var(--bg-panel)',
    pillText: 'var(--ink-secondary)',
  };
}

export const AnimatedFlowEdge: React.FC<EdgeProps> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}) => {
  const d = (data || { edgeKind: 'sequence', diffStatus: 'unchanged' }) as AnimatedFlowEdgeData;
  const palette = getWirePalette(d.edgeKind, d.diffStatus);

  // Smooth cubic bezier prevents overlapping right-angle edge bundles around Switch branches
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: 0.28,
  });

  const isRemoved = d.edgeKind === 'removed' || d.diffStatus === 'removed';
  const isFault = d.edgeKind === 'fault';
  const isActive = Boolean(d.isFlowActive) && !isRemoved;
  const opacity = d.isDimmed ? 0.14 : isActive ? 1 : 0.78;

  return (
    <>
      {/* Calm, Crisp Base Connector Line (Zero distracting motion at rest!) */}
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: isActive ? palette.pulse : palette.stroke,
          strokeWidth: isActive ? 2.6 : d.diffStatus !== 'unchanged' ? 2 : 1.5,
          strokeDasharray: isActive ? '6 5' : isRemoved || isFault ? '5 4' : undefined,
          opacity,
          transition: 'stroke-width 180ms ease, opacity 180ms ease',
        }}
        className={isActive ? 'oic-flow-animated-wire' : ''}
      />

      {/* Subtle Luminous Glow Rail on the Active Step's Incoming Flow Wire (Clean animated dashes, no bouncing dot) */}
      {isActive && (
        <path
          d={edgePath}
          fill="none"
          stroke={palette.pulse}
          strokeWidth={6}
          strokeOpacity={0.14}
        />
      )}

      {/* Concise Non-Intrusive Edge Pill Label */}
      {d.label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'none',
              backgroundColor: palette.pillBg,
              color: palette.pillText,
              border: '1px solid var(--border-hairline)',
              opacity: d.isDimmed ? 0.14 : 0.95,
            }}
            className="px-2 py-[1px] rounded-full text-[10px] font-medium shadow-xs whitespace-nowrap"
          >
            {d.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};
