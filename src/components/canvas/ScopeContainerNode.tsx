import React, { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { ChevronDown, ShieldAlert } from 'lucide-react';
import type { ActivityKind, DiffStatus } from '../../engine/model/canonical';
import type { ActivityNodeData } from './ActivityNode';
import { OicActivityIcon } from '../icons/OicActivityIcon';

function getScopeStyle(kind: ActivityKind): {
  title: string;
  tintBg: string;
  headerBg: string;
  accent: string;
  borderDefault: string;
  dashed: boolean;
} {
  if (kind === 'forEach' || kind === 'while') {
    return {
      title: kind === 'forEach' ? 'Loop' : 'While Loop',
      tintBg: 'rgba(2, 132, 199, 0.045)',
      headerBg: 'rgba(2, 132, 199, 0.09)',
      accent: '#0284c7',
      borderDefault: 'rgba(2, 132, 199, 0.34)',
      dashed: false,
    };
  }
  if (kind === 'catch' || kind === 'catchAll') {
    return {
      title: 'Fault Handler',
      tintBg: 'rgba(220, 38, 38, 0.045)',
      headerBg: 'rgba(220, 38, 38, 0.09)',
      accent: '#dc2626',
      borderDefault: 'rgba(220, 38, 38, 0.38)',
      dashed: true,
    };
  }
  if (kind === 'parallel') {
    return {
      title: 'Parallel Execution',
      tintBg: 'rgba(13, 148, 136, 0.045)',
      headerBg: 'rgba(13, 148, 136, 0.09)',
      accent: '#0d9488',
      borderDefault: 'rgba(13, 148, 136, 0.34)',
      dashed: false,
    };
  }
  return {
    title: 'Scope',
    tintBg: 'rgba(100, 116, 139, 0.05)',
    headerBg: 'rgba(100, 116, 139, 0.09)',
    accent: '#475569',
    borderDefault: 'rgba(100, 116, 139, 0.32)',
    dashed: false,
  };
}

const DIFF_BADGE: Record<DiffStatus, { text: string; bg: string; border: string }> = {
  added: { text: '+ Added', bg: 'var(--diff-added)', border: 'var(--diff-added)' },
  removed: { text: '- Removed', bg: 'var(--diff-removed)', border: 'var(--diff-removed)' },
  modified: { text: '~ Changed', bg: 'var(--diff-modified)', border: 'var(--diff-modified)' },
  renamed: { text: 'Renamed', bg: 'var(--diff-moved)', border: 'var(--diff-moved)' },
  moved: { text: 'Moved', bg: 'var(--diff-moved)', border: 'var(--diff-moved)' },
  unchanged: { text: '', bg: 'transparent', border: '' },
};

export const ScopeContainerNode: React.FC<NodeProps> = memo(({ data }) => {
  const d = data as ActivityNodeData;
  const {
    graphNode,
    orientation,
    isSelected,
    isActiveDiffFocus,
    isReplayActive,
    isFlowTracing,
    overlayBlend,
    highlightDiffs,
    onToggleCollapse,
  } = d;

  const st = getScopeStyle(graphNode.kind);
  const diffMeta = DIFF_BADGE[graphNode.diffStatus];
  const isChanged = graphNode.diffStatus !== 'unchanged';
  const showMarchingBorder = Boolean((isActiveDiffFocus || isReplayActive) && !graphNode.isGhost);
  const isHorizontal = orientation === 'RIGHT';

  const overlayOpacity =
    overlayBlend !== undefined
      ? graphNode.diffStatus === 'added'
        ? Math.max(0.1, overlayBlend)
        : graphNode.diffStatus === 'removed'
        ? Math.max(0.1, 1 - overlayBlend)
        : 1
      : 1;

  const borderColor = isFlowTracing
    ? 'var(--accent-blueprint)'
    : showMarchingBorder
    ? 'transparent'
    : isSelected
    ? 'var(--accent-blueprint)'
    : isChanged && highlightDiffs
    ? diffMeta.border
    : st.borderDefault;

  return (
    <div
      style={{
        width: graphNode.width,
        height: graphNode.height,
        opacity: overlayOpacity,
        backgroundColor: st.tintBg,
        border: `${isChanged || isSelected || isFlowTracing || showMarchingBorder ? 2 : 1.5}px ${st.dashed ? 'dashed' : 'solid'} ${borderColor}`,
        boxShadow: isFlowTracing
          ? '0 0 0 5px rgba(15, 98, 254, 0.22), 0 12px 28px -6px rgba(15, 98, 254, 0.24)'
          : showMarchingBorder
          ? '0 10px 26px -6px rgba(199, 70, 52, 0.18)'
          : isChanged && highlightDiffs
          ? `0 0 0 4px ${
              graphNode.diffStatus === 'added'
                ? 'var(--diff-added-bg)'
                : graphNode.diffStatus === 'removed'
                ? 'var(--diff-removed-bg)'
                : 'var(--diff-modified-bg)'
            }`
          : 'none',
      }}
      className="relative rounded-[20px] select-none transition-all"
    >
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
            rx="21"
            ry="21"
            fill="none"
            stroke={isChanged ? diffMeta.border : 'var(--accent-blueprint)'}
            strokeWidth="2.8"
            strokeDasharray="9 6"
            className="oic-active-diff-border"
          />
        </svg>
      )}
      <Handle
        type="target"
        position={isHorizontal ? Position.Left : Position.Top}
        style={{
          width: 10,
          height: 10,
          background: 'var(--bg-panel)',
          border: `2px solid ${isChanged ? diffMeta.border : st.accent}`,
          borderRadius: 999,
        }}
      />

      {/* Sleek Container Header Bar */}
      <div
        style={{ backgroundColor: st.headerBg }}
        className="px-4 py-2.5 rounded-t-[18px] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            style={{ backgroundColor: st.accent }}
            className="w-7 h-7 rounded-[8px] text-white flex items-center justify-center shrink-0 shadow-xs"
          >
            <OicActivityIcon kind={graphNode.kind} size={14} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-bold text-[var(--ink-primary)] truncate">
                {graphNode.label}
              </span>
              <span
                style={{ color: st.accent }}
                className="text-[10.5px] font-semibold px-2 py-[1px] rounded-full bg-[var(--bg-panel)] border border-[var(--border-subtle)] shrink-0"
              >
                {st.title}
              </span>
              {graphNode.hasFaultHandler && (
                <ShieldAlert size={12} className="text-[var(--diff-fault)] shrink-0" />
              )}
            </div>
            {graphNode.subtitle && (
              <div className="text-[11px] text-[var(--ink-secondary)] truncate">
                {graphNode.subtitle}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isChanged && (
            <span
              style={{ backgroundColor: diffMeta.bg, color: '#ffffff' }}
              className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-0.5 rounded-full shadow-xs"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-white" />
              {diffMeta.text}
            </span>
          )}
          {onToggleCollapse && !graphNode.isGhost && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCollapse(graphNode.activityId);
              }}
              title="Collapse scope"
              className="w-6 h-6 rounded-full flex items-center justify-center bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              <ChevronDown size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Compact Inline Expression Change Strip inside Container Header when modified */}
      {graphNode.inlineDelta && !graphNode.isGhost && (
        <div className="mx-4 mt-2 px-3 py-1 rounded-[9px] bg-[var(--bg-panel)] border border-[var(--diff-modified-border)] flex items-center gap-2 font-mono-tech text-[10px] overflow-hidden">
          <span className="text-[var(--diff-removed)] line-through truncate max-w-[44%]">
            {graphNode.inlineDelta.before}
          </span>
          <span className="text-[var(--ink-muted)] shrink-0">→</span>
          <span className="text-[var(--diff-added)] font-semibold truncate max-w-[48%]">
            {graphNode.inlineDelta.after}
          </span>
        </div>
      )}

      <Handle
        type="source"
        position={isHorizontal ? Position.Right : Position.Bottom}
        style={{
          width: 10,
          height: 10,
          background: 'var(--bg-panel)',
          border: `2px solid ${isChanged ? diffMeta.border : st.accent}`,
          borderRadius: 999,
        }}
      />
    </div>
  );
});

ScopeContainerNode.displayName = 'ScopeContainerNode';
