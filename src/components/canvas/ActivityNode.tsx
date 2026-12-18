import React, { memo } from 'react';
import { Handle, Position, useViewport, type NodeProps } from '@xyflow/react';
import { ChevronRight } from 'lucide-react';
import type { ActivityKind, DiffStatus } from '../../engine/model/canonical';
import type { GraphOrientation, WorkflowGraphNode } from '../../engine/graph/workflowGraph';
import { OicActivityIcon } from '../icons/OicActivityIcon';

export interface ActivityNodeData extends Record<string, unknown> {
  graphNode: WorkflowGraphNode;
  orientation: GraphOrientation;
  isSelected: boolean;
  isActiveDiffFocus?: boolean; // True ONLY for the currently focused Diff Jumper / Walkthrough step
  isReplayActive: boolean;
  isFlowTracing?: boolean;
  overlayBlend?: number;
  isDimmed: boolean;
  highlightDiffs: boolean;
  onToggleCollapse?: (activityId: string) => void;
}

function getFamilyAccent(kind: ActivityKind): {
  label: string;
  medallionBg: string;
  accent: string;
} {
  switch (kind) {
    case 'trigger':
      return { label: 'Trigger', medallionBg: 'linear-gradient(135deg, #0f62fe, #0284c7)', accent: '#0f62fe' };
    case 'invoke':
      return { label: 'Invoke', medallionBg: 'linear-gradient(135deg, #0d9488, #059669)', accent: '#0d9488' };
    case 'map':
      return { label: 'Mapper', medallionBg: 'linear-gradient(135deg, #d97706, #f59e0b)', accent: '#d97706' };
    case 'stageFile':
      return { label: 'Stage File', medallionBg: 'linear-gradient(135deg, #c74634, #ea580c)', accent: '#c74634' };
    case 'switch':
    case 'case':
    case 'otherwise':
      return { label: kind === 'switch' ? 'Switch' : kind === 'otherwise' ? 'Otherwise' : 'Route', medallionBg: 'linear-gradient(135deg, #0284c7, #0ea5e9)', accent: '#0284c7' };
    case 'forEach':
    case 'while':
      return { label: 'Loop', medallionBg: 'linear-gradient(135deg, #0369a1, #0284c7)', accent: '#0284c7' };
    case 'parallel':
    case 'branch':
      return { label: 'Parallel', medallionBg: 'linear-gradient(135deg, #0f62fe, #0d9488)', accent: '#0f62fe' };
    case 'catch':
    case 'catchAll':
    case 'throw':
    case 'rethrow':
      return { label: 'Fault', medallionBg: 'linear-gradient(135deg, #dc2626, #e11d48)', accent: '#dc2626' };
    case 'callIntegration':
      return { label: 'Child Flow', medallionBg: 'linear-gradient(135deg, #1d4ed8, #2563eb)', accent: '#2563eb' };
    case 'jsCall':
      return { label: 'JavaScript', medallionBg: 'linear-gradient(135deg, #ca8a04, #eab308)', accent: '#ca8a04' };
    case 'return':
      return { label: 'Reply', medallionBg: 'linear-gradient(135deg, #059669, #10b981)', accent: '#059669' };
    case 'logger':
      return { label: 'Logger', medallionBg: 'linear-gradient(135deg, #475569, #64748b)', accent: '#64748b' };
    default:
      return { label: kind === 'assign' || kind === 'stitch' ? 'Assign' : 'Step', medallionBg: 'linear-gradient(135deg, #475569, #64748b)', accent: '#475569' };
  }
}

const DIFF_META: Record<
  DiffStatus,
  { text: string; bg: string; border: string; glow: string }
> = {
  added: {
    text: '+ Added',
    bg: 'var(--diff-added)',
    border: 'var(--diff-added)',
    glow: '0 0 0 4px rgba(5, 150, 105, 0.2), 0 12px 24px -6px rgba(5, 150, 105, 0.22)',
  },
  removed: {
    text: '- Removed',
    bg: 'var(--diff-removed)',
    border: 'var(--diff-removed)',
    glow: '0 0 0 4px rgba(220, 38, 38, 0.2), 0 12px 24px -6px rgba(220, 38, 38, 0.22)',
  },
  modified: {
    text: '~ Changed',
    bg: 'var(--diff-modified)',
    border: 'var(--diff-modified)',
    glow: '0 0 0 4px rgba(217, 119, 6, 0.22), 0 12px 24px -6px rgba(217, 119, 6, 0.22)',
  },
  renamed: {
    text: 'Renamed',
    bg: 'var(--diff-moved)',
    border: 'var(--diff-moved)',
    glow: '0 0 0 4px rgba(15, 98, 254, 0.2), 0 12px 24px -6px rgba(15, 98, 254, 0.2)',
  },
  moved: {
    text: 'Moved',
    bg: 'var(--diff-moved)',
    border: 'var(--diff-moved)',
    glow: '0 0 0 4px rgba(15, 98, 254, 0.2), 0 12px 24px -6px rgba(15, 98, 254, 0.2)',
  },
  unchanged: {
    text: '',
    bg: 'transparent',
    border: 'var(--border-hairline)',
    glow: '',
  },
};

export const ActivityNode: React.FC<NodeProps> = memo(({ data }) => {
  const d = data as ActivityNodeData;
  const {
    graphNode,
    orientation,
    isSelected,
    isActiveDiffFocus,
    isReplayActive,
    isFlowTracing,
    overlayBlend,
    isDimmed,
    highlightDiffs,
    onToggleCollapse,
  } = d;
  const { zoom } = useViewport();

  const family = getFamilyAccent(graphNode.kind);
  const diffMeta = DIFF_META[graphNode.diffStatus];
  const isChanged = graphNode.diffStatus !== 'unchanged';
  const showMarchingBorder = Boolean((isActiveDiffFocus || isReplayActive) && !graphNode.isGhost);
  const isHorizontal = orientation === 'RIGHT';
  const isCompactZoom = zoom < 0.3;

  const borderColor = isFlowTracing
    ? 'var(--accent-blueprint)'
    : showMarchingBorder
    ? 'transparent'
    : isSelected
    ? 'var(--accent-blueprint)'
    : isChanged && highlightDiffs
    ? diffMeta.border
    : 'var(--border-hairline)';

  const boxShadow = graphNode.isGhost
    ? 'none'
    : isFlowTracing
    ? '0 0 0 5px rgba(15, 98, 254, 0.24), 0 14px 32px -6px rgba(15, 98, 254, 0.32)'
    : showMarchingBorder
    ? `0 12px 30px -6px ${
        isChanged ? 'rgba(199, 70, 52, 0.25)' : 'rgba(15, 98, 254, 0.25)'
      }`
    : isSelected
    ? '0 0 0 4px var(--accent-blueprint-soft), var(--shadow-node-hover)'
    : isChanged && highlightDiffs
    ? diffMeta.glow
    : 'var(--shadow-node)';

  // In Overlay morph mode (overlayBlend 0 = Old, 1 = New):
  // - Added nodes smoothly fade in from 0.12 -> 1.0 as slider moves Old -> New
  // - Removed nodes smoothly fade out from 1.0 -> 0.12 as slider moves Old -> New
  // - Modified/Renamed nodes show Old values when blend < 0.5 and New values when blend >= 0.5
  const isOverlayMode = overlayBlend !== undefined;
  const overlayOpacity = isOverlayMode
    ? graphNode.diffStatus === 'added'
      ? Math.max(0.1, overlayBlend)
      : graphNode.diffStatus === 'removed'
      ? Math.max(0.1, 1 - overlayBlend)
      : 1
    : undefined;

  const displayTitle =
    isOverlayMode && overlayBlend < 0.5 && graphNode.previousLabel
      ? graphNode.previousLabel
      : graphNode.label;

  const displaySubtitle =
    isOverlayMode && graphNode.inlineDelta
      ? overlayBlend < 0.5
        ? graphNode.inlineDelta.before || graphNode.subtitle
        : graphNode.inlineDelta.after || graphNode.subtitle
      : graphNode.previousLabel
      ? `Renamed from ${graphNode.previousLabel}`
      : graphNode.subtitle;

  const opacity =
    overlayOpacity !== undefined
      ? overlayOpacity
      : graphNode.isGhost
      ? 0.28
      : isDimmed
      ? 0.18
      : isFlowTracing
      ? 1
      : highlightDiffs && !isChanged && !isSelected
      ? 0.72
      : 1;

  return (
    <div
      style={{
        width: graphNode.width,
        minHeight: isCompactZoom ? 48 : graphNode.height,
        backgroundColor: graphNode.isGhost ? 'transparent' : 'var(--bg-panel)',
        border: `${isSelected || isReplayActive || (isChanged && highlightDiffs) ? 2 : 1}px ${
          graphNode.diffStatus === 'removed' || graphNode.isGhost ? 'dashed' : 'solid'
        } ${borderColor}`,
        opacity,
        boxShadow,
        transition: 'opacity 180ms ease, border-color 160ms ease, box-shadow 180ms ease',
      }}
      className="relative flex flex-col justify-center rounded-[14px] select-none px-3.5 py-2.5 gap-2"
    >
      {/* Sleek Rotating / Marching Dashed SVG Perimeter Border ONLY on the Active Focused Difference */}
      {showMarchingBorder && (
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[2px] w-[calc(100%+4px)] h-[calc(100%+4px)] overflow-visible z-20"
        >
          <rect
            x="1.5"
            y="1.5"
            width="calc(100% - 3px)"
            height="calc(100% - 3px)"
            rx="15"
            ry="15"
            fill="none"
            stroke={isChanged ? diffMeta.border : 'var(--accent-blueprint)'}
            strokeWidth="2.5"
            strokeDasharray="8 6"
            className="oic-active-diff-border"
          />
        </svg>
      )}

      <Handle
        type="target"
        position={isHorizontal ? Position.Left : Position.Top}
        style={{
          width: 9,
          height: 9,
          background: 'var(--bg-panel)',
          border: `2px solid ${isChanged ? diffMeta.border : family.accent}`,
          borderRadius: 999,
        }}
      />

      {/* Sleek Single-Row Porcelain Studio Card */}
      <div className="flex items-center gap-3 min-w-0">
        <div
          style={{ background: family.medallionBg }}
          className="w-9 h-9 rounded-[10px] text-white flex items-center justify-center shrink-0 shadow-sm"
        >
          <OicActivityIcon kind={graphNode.kind} size={17} />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] font-medium text-[var(--ink-muted)] truncate">
              {family.label}
              {graphNode.activity.httpMethod ? ` · ${graphNode.activity.httpMethod}` : ''}
            </span>

            <div className="flex items-center gap-1 shrink-0">
              {isChanged && (
                <span
                  style={{ backgroundColor: diffMeta.bg, color: '#ffffff' }}
                  className="inline-flex items-center gap-1 text-[9.5px] font-semibold px-2 py-[1.5px] rounded-full shadow-xs"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  {diffMeta.text}
                </span>
              )}
              {graphNode.isCollapsed && onToggleCollapse && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleCollapse(graphNode.activityId);
                  }}
                  title="Expand nested steps"
                  className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded-full text-[10px] font-medium bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                >
                  <ChevronRight size={10} />
                  <span>{graphNode.childCount}</span>
                </button>
              )}
            </div>
          </div>

          <div
            className={`text-[13px] font-semibold leading-tight text-[var(--ink-primary)] truncate mt-0.5 ${
              graphNode.diffStatus === 'removed' && (!isOverlayMode || overlayBlend >= 0.5)
                ? 'line-through opacity-70'
                : ''
            }`}
            title={displayTitle}
          >
            {displayTitle}
          </div>

          {!isCompactZoom && (
            <div
              className="text-[11px] text-[var(--ink-secondary)] truncate mt-0.5"
              title={displaySubtitle}
            >
              {displaySubtitle}
            </div>
          )}
        </div>
      </div>

      {/* Compact Inline Change Preview inside Modified Leaf Cards */}
      {!isCompactZoom && graphNode.inlineDelta && !graphNode.isGhost && (
        <div className="rounded-[8px] border border-[var(--diff-modified-border)] overflow-hidden font-mono-tech text-[10px]">
          {graphNode.inlineDelta.before && (
            <div className="px-2 py-0.5 bg-[var(--diff-removed-bg)] text-[var(--diff-removed)] truncate">
              - {graphNode.inlineDelta.before}
            </div>
          )}
          {graphNode.inlineDelta.after && (
            <div className="px-2 py-0.5 bg-[var(--diff-added-bg)] text-[var(--diff-added)] truncate">
              + {graphNode.inlineDelta.after}
            </div>
          )}
        </div>
      )}

      <Handle
        type="source"
        position={isHorizontal ? Position.Right : Position.Bottom}
        style={{
          width: 9,
          height: 9,
          background: 'var(--bg-panel)',
          border: `2px solid ${isChanged ? diffMeta.border : family.accent}`,
          borderRadius: 999,
        }}
      />
    </div>
  );
});

ActivityNode.displayName = 'ActivityNode';
