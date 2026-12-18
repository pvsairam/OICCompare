import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Columns2,
  FileCode2,
  Filter,
  Info,
  Rows3,
  Search,
  Workflow,
} from 'lucide-react';
import type {
  CanonicalActivity,
  FileDiffResult,
  SourceLineDiffHunk,
} from '../../engine/model/canonical';
import { redactText, type RedactionMode } from '../../engine/security/archiveGuard';

interface Props {
  fileDiffs: FileDiffResult[];
  activities: CanonicalActivity[];
  initialFilePath?: string | null;
  redactionMode: RedactionMode;
  onJumpToActivity: (activityId: string) => void;
}

const STATUS_BADGE: Record<FileDiffResult['status'], { label: string; color: string; bg: string }> = {
  modified: { label: 'MOD', color: 'var(--diff-modified)', bg: 'var(--diff-modified-bg)' },
  added: { label: 'ADD', color: 'var(--diff-added)', bg: 'var(--diff-added-bg)' },
  removed: { label: 'REM', color: 'var(--diff-removed)', bg: 'var(--diff-removed-bg)' },
  'noise-only': { label: 'NOISE', color: 'var(--diff-noise)', bg: 'var(--diff-noise-bg)' },
  unchanged: { label: 'EQ', color: 'var(--ink-muted)', bg: 'var(--bg-subtle)' },
  unsupported: { label: 'BIN', color: 'var(--diff-fault)', bg: 'var(--diff-fault-bg)' },
};

/**
 * Lightweight, zero-XSS XML/JSON/JS syntax highlighter rendered via pure React spans.
 */
function highlightCodeTokens(line: string): React.ReactNode {
  // Split XML tags, attributes, and quoted strings safely as React text nodes (zero innerHTML!)
  const parts = line.split(/(<\/?[\w:.-]+|\/?>|[\w:.-]+=|"[^"]*"|'[^']*'|<!--.*?-->)/g);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('<!--')) {
      return (
        <span key={idx} className="text-[var(--ink-muted)] italic">
          {part}
        </span>
      );
    }
    if (part.startsWith('<') || part === '>' || part === '/>') {
      return (
        <span key={idx} className="text-[var(--accent-blueprint)] font-medium">
          {part}
        </span>
      );
    }
    if (part.endsWith('=')) {
      return (
        <span key={idx} className="text-[var(--accent-signal)]">
          {part}
        </span>
      );
    }
    if ((part.startsWith('"') && part.endsWith('"')) || (part.startsWith("'") && part.endsWith("'"))) {
      return (
        <span key={idx} className="text-[var(--diff-added)]">
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const SourceCodeDiffView: React.FC<Props> = ({
  fileDiffs,
  activities,
  initialFilePath,
  redactionMode,
  onJumpToActivity,
}) => {
  const [selectedId, setSelectedId] = useState<string>(() => {
    if (initialFilePath) {
      const match = fileDiffs.find(
        (f) => f.afterPath === initialFilePath || f.beforePath === initialFilePath
      );
      if (match) return match.id;
    }
    return fileDiffs.find((f) => f.status === 'modified')?.id || fileDiffs[0]?.id || '';
  });
  const [viewMode, setViewMode] = useState<'split' | 'inline'>('split');
  const [contentMode, setContentMode] = useState<'raw' | 'normalized'>('raw');
  const [statusFilter, setStatusFilter] = useState<string>('changed');
  const [searchTerm, setSearchTerm] = useState('');
  const [activeHunkIdx, setActiveHunkIdx] = useState(0);

  useEffect(() => {
    if (!initialFilePath) return;
    const match = fileDiffs.find(
      (f) => f.afterPath === initialFilePath || f.beforePath === initialFilePath
    );
    if (match) {
      setSelectedId(match.id);
      setActiveHunkIdx(0);
    }
  }, [initialFilePath, fileDiffs]);

  const leftScrollRef = useRef<HTMLDivElement>(null);
  const rightScrollRef = useRef<HTMLDivElement>(null);
  const scrollingPaneRef = useRef<'left' | 'right' | null>(null);

  const filteredFiles = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return fileDiffs.filter((f) => {
      if (statusFilter === 'changed' && (f.status === 'unchanged' || f.status === 'noise-only')) {
        return false;
      }
      if (statusFilter === 'noise' && f.status !== 'noise-only') return false;
      if (q && !f.normalizedPath.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [fileDiffs, statusFilter, searchTerm]);

  const selectedFile =
    fileDiffs.find((f) => f.id === selectedId) || filteredFiles[0] || fileDiffs[0];

  const activeHunks: SourceLineDiffHunk[] = useMemo(() => {
    if (!selectedFile) return [];
    return contentMode === 'normalized' ? selectedFile.normalizedHunks : selectedFile.hunks;
  }, [selectedFile, contentMode]);

  const syncScroll = (source: 'left' | 'right') => {
    if (scrollingPaneRef.current && scrollingPaneRef.current !== source) return;
    scrollingPaneRef.current = source;
    const from = source === 'left' ? leftScrollRef.current : rightScrollRef.current;
    const to = source === 'left' ? rightScrollRef.current : leftScrollRef.current;
    if (from && to) {
      to.scrollTop = from.scrollTop;
      to.scrollLeft = from.scrollLeft;
    }
    requestAnimationFrame(() => {
      scrollingPaneRef.current = null;
    });
  };

  const scrollToHunk = (idx: number) => {
    if (activeHunks.length === 0) return;
    const bounded = (idx + activeHunks.length) % activeHunks.length;
    setActiveHunkIdx(bounded);
    const el = document.getElementById(`diff-hunk-${bounded}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const linkedActs = useMemo(() => {
    if (!selectedFile) return [];
    return selectedFile.linkedActivityIds
      .map((id) => activities.find((a) => a.id === id))
      .filter((a): a is CanonicalActivity => Boolean(a));
  }, [selectedFile, activities]);

  return (
    <div className="flex h-full w-full bg-[var(--bg-canvas)] overflow-hidden">
      {/* Left Archive Diff File Rail */}
      <div className="w-72 shrink-0 flex flex-col bg-[var(--bg-panel)] border-r border-[var(--border-hairline)]">
        <div className="p-2.5 border-b border-[var(--border-hairline)] space-y-2">
          <div className="relative flex items-center">
            <Search size={12} className="absolute left-2 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter source files…"
              className="w-full pl-7 pr-2 py-1 text-[11.5px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--ink-primary)]"
            />
          </div>
          <div className="flex items-center gap-1">
            {[
              { id: 'changed', label: 'Changed' },
              { id: 'all', label: `All (${fileDiffs.length})` },
              { id: 'noise', label: 'Noise Only' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`flex-1 py-1 text-[10.5px] font-mono-tech border ${
                  statusFilter === f.id
                    ? 'bg-[var(--ink-primary)] text-[var(--ink-inverse)] border-[var(--ink-primary)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--border-hairline)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
          {filteredFiles.map((fd) => {
            const st = STATUS_BADGE[fd.status];
            const active = selectedFile?.id === fd.id;
            const fileName = (fd.afterPath || fd.beforePath || fd.normalizedPath).split('/').pop();
            return (
              <button
                key={fd.id}
                type="button"
                onClick={() => {
                  setSelectedId(fd.id);
                  setActiveHunkIdx(0);
                }}
                className={`w-full text-left px-3 py-2 flex items-start justify-between gap-2 transition-colors ${
                  active
                    ? 'bg-[var(--accent-blueprint-soft)] border-l-2 border-l-[var(--accent-blueprint)]'
                    : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-mono-tech text-[11.5px] font-medium text-[var(--ink-primary)] truncate">
                    {fileName}
                  </div>
                  <div className="font-mono-tech text-[9.5px] text-[var(--ink-muted)] truncate">
                    {fd.category} · +{fd.addedLines} / −{fd.removedLines}
                  </div>
                </div>
                <span
                  style={{ color: st.color, backgroundColor: st.bg }}
                  className="font-mono-tech text-[9px] font-semibold px-1.5 py-0.5 shrink-0"
                >
                  {st.label}
                </span>
              </button>
            );
          })}
          {filteredFiles.length === 0 && (
            <div className="p-6 text-center text-[11.5px] text-[var(--ink-muted)]">
              No files match the active filter.
            </div>
          )}
        </div>
      </div>

      {/* Right Code Comparison Stage */}
      <div className="flex-1 flex flex-col min-w-0 bg-[var(--bg-panel)]">
        {selectedFile ? (
          <>
            {/* Code Comparison Toolbar */}
            <div className="px-4 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <FileCode2 size={14} className="text-[var(--accent-blueprint)] shrink-0" />
                <span className="font-mono-tech text-[11.5px] font-semibold text-[var(--ink-primary)] truncate">
                  {selectedFile.afterPath || selectedFile.beforePath}
                </span>
                <span className="font-mono-tech text-[10.5px] text-[var(--diff-added)]">
                  +{selectedFile.addedLines}
                </span>
                <span className="font-mono-tech text-[10.5px] text-[var(--diff-removed)]">
                  −{selectedFile.removedLines}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {/* Raw vs Normalized Toggle */}
                <div className="flex border border-[var(--border-hairline)] bg-[var(--bg-panel)]">
                  <button
                    type="button"
                    onClick={() => setContentMode('raw')}
                    className={`px-2 py-1 text-[10.5px] font-mono-tech ${
                      contentMode === 'raw'
                        ? 'bg-[var(--ink-primary)] text-[var(--ink-inverse)]'
                        : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    Original Raw
                  </button>
                  <button
                    type="button"
                    onClick={() => setContentMode('normalized')}
                    className={`px-2 py-1 text-[10.5px] font-mono-tech ${
                      contentMode === 'normalized'
                        ? 'bg-[var(--ink-primary)] text-[var(--ink-inverse)]'
                        : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    Normalized
                  </button>
                </div>

                {/* Split vs Inline Toggle */}
                <div className="flex border border-[var(--border-hairline)] bg-[var(--bg-panel)]">
                  <button
                    type="button"
                    onClick={() => setViewMode('split')}
                    title="Synchronized side-by-side diff"
                    className={`flex items-center gap-1 px-2 py-1 text-[10.5px] font-mono-tech ${
                      viewMode === 'split'
                        ? 'bg-[var(--ink-primary)] text-[var(--ink-inverse)]'
                        : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    <Columns2 size={11} />
                    <span>Split</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('inline')}
                    title="Inline unified diff"
                    className={`flex items-center gap-1 px-2 py-1 text-[10.5px] font-mono-tech ${
                      viewMode === 'inline'
                        ? 'bg-[var(--ink-primary)] text-[var(--ink-inverse)]'
                        : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    <Rows3 size={11} />
                    <span>Inline</span>
                  </button>
                </div>

                {/* Hunk Navigation */}
                {activeHunks.length > 0 && (
                  <div className="flex items-center gap-1 font-mono-tech text-[10.5px] text-[var(--ink-secondary)]">
                    <button
                      type="button"
                      onClick={() => scrollToHunk(activeHunkIdx - 1)}
                      className="p-1 border border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)]"
                      title="Previous diff hunk"
                    >
                      <ChevronUp size={12} />
                    </button>
                    <span>
                      {activeHunkIdx + 1}/{activeHunks.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => scrollToHunk(activeHunkIdx + 1)}
                      className="p-1 border border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)]"
                      title="Next diff hunk"
                    >
                      <ChevronDown size={12} />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Linked Activities Navigation Strip */}
            {linkedActs.length > 0 && (
              <div className="px-4 py-1.5 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] flex items-center gap-1.5 overflow-x-auto">
                <Workflow size={12} className="text-[var(--ink-muted)] shrink-0" />
                <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--ink-muted)] shrink-0">
                  Linked Activities:
                </span>
                {linkedActs.slice(0, 8).map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => onJumpToActivity(act.id)}
                    className="px-2 py-0.5 text-[10.5px] font-mono-tech bg-[var(--bg-subtle)] hover:bg-[var(--accent-blueprint-soft)] hover:text-[var(--accent-blueprint)] border border-[var(--border-hairline)] shrink-0"
                  >
                    {act.name}
                  </button>
                ))}
              </div>
            )}

            {/* Transparent Ignored Noise Explanation Banner */}
            {selectedFile.ignoredNoise.length > 0 && (
              <div className="px-4 py-1.5 border-b border-[var(--border-hairline)] bg-[var(--diff-noise-bg)] flex items-center gap-2 text-[11px] text-[var(--ink-secondary)]">
                <Filter size={12} className="shrink-0 text-[var(--ink-muted)]" />
                <span>
                  <strong className="font-mono-tech">Normalized export noise:</strong>{' '}
                  {selectedFile.ignoredNoise
                    .map((n) => `${n.ruleLabel} (${n.occurrences}×)`)
                    .join(' · ')}
                </span>
              </div>
            )}

            {/* Diff Render Area */}
            {selectedFile.status === 'unsupported' ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <Info size={22} className="text-[var(--diff-fault)] mb-2" />
                <div className="font-display font-semibold text-[14px]">
                  Unsupported Binary Artifact
                </div>
                <p className="text-[12px] text-[var(--ink-secondary)] mt-1 max-w-md">
                  {selectedFile.notes}
                </p>
                <div className="mt-3 font-mono-tech text-[11px] text-[var(--ink-muted)] space-y-1">
                  <div>Original SHA-256: {selectedFile.beforeHash || 'N/A'}</div>
                  <div>Updated SHA-256: {selectedFile.afterHash || 'N/A'}</div>
                </div>
              </div>
            ) : activeHunks.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <div className="font-display font-semibold text-[14px] text-[var(--ink-primary)]">
                  {selectedFile.status === 'noise-only'
                    ? 'Functionally Identical (Export Noise Only)'
                    : 'No Line Differences'}
                </div>
                <p className="text-[12px] text-[var(--ink-muted)] mt-1 max-w-md">
                  {selectedFile.status === 'noise-only'
                    ? 'Switch to "Original Raw" above to inspect the filtered timestamps, generated xml:id attributes, or renumbered processor paths.'
                    : 'Both archives contain identical source content for this artifact.'}
                </p>
              </div>
            ) : viewMode === 'inline' ? (
              <div className="flex-1 overflow-auto font-mono-tech text-[11.5px] leading-[1.6]">
                {activeHunks.map((hunk, hIdx) => (
                  <div key={hIdx} id={`diff-hunk-${hIdx}`} className="border-b border-[var(--border-hairline)]">
                    <div className="px-4 py-1 bg-[var(--bg-subtle)] text-[10.5px] text-[var(--accent-blueprint)] border-b border-[var(--border-subtle)]">
                      @@ −{hunk.oldStart},{hunk.oldLines} +{hunk.newStart},{hunk.newLines} @@
                    </div>
                    {hunk.lines.map((line, lIdx) => {
                      const bg =
                        line.type === 'added'
                          ? 'var(--diff-added-bg)'
                          : line.type === 'removed'
                          ? 'var(--diff-removed-bg)'
                          : 'transparent';
                      const marker = line.type === 'added' ? '+' : line.type === 'removed' ? '−' : ' ';
                      return (
                        <div
                          key={lIdx}
                          style={{ backgroundColor: bg }}
                          className="grid grid-cols-[44px_44px_20px_1fr] px-2 hover:brightness-95"
                        >
                          <span className="text-right pr-2 text-[var(--ink-muted)] select-none text-[10.5px]">
                            {line.oldLineNumber ?? ''}
                          </span>
                          <span className="text-right pr-2 text-[var(--ink-muted)] select-none text-[10.5px]">
                            {line.newLineNumber ?? ''}
                          </span>
                          <span
                            className={`text-center select-none font-bold ${
                              line.type === 'added'
                                ? 'text-[var(--diff-added)]'
                                : line.type === 'removed'
                                ? 'text-[var(--diff-removed)]'
                                : 'text-[var(--ink-muted)]'
                            }`}
                          >
                            {marker}
                          </span>
                          <span className="whitespace-pre">
                            {line.wordChanges ? (
                              line.wordChanges.map((w, wi) => (
                                <span
                                  key={wi}
                                  style={{
                                    backgroundColor: w.added
                                      ? 'var(--diff-added-border)'
                                      : w.removed
                                      ? 'var(--diff-removed-border)'
                                      : 'transparent',
                                  }}
                                >
                                  {redactText(w.value, redactionMode)}
                                </span>
                              ))
                            ) : (
                              highlightCodeTokens(redactText(line.content, redactionMode))
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            ) : (
              /* Synchronized Split Side-by-Side Diff */
              <div className="flex-1 grid grid-cols-2 min-h-0 divide-x divide-[var(--border-strong)] font-mono-tech text-[11.5px] leading-[1.6]">
                <div
                  ref={leftScrollRef}
                  onScroll={() => syncScroll('left')}
                  className="overflow-auto"
                >
                  <div className="sticky top-0 z-10 px-3 py-1 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                    Original ({selectedFile.beforePath || 'not present'})
                  </div>
                  {activeHunks.map((hunk, hIdx) => (
                    <div key={hIdx} id={`diff-hunk-${hIdx}`}>
                      <div className="px-3 py-0.5 bg-[var(--bg-rail)] text-[10px] text-[var(--ink-muted)]">
                        @@ Line {hunk.oldStart} @@
                      </div>
                      {hunk.lines
                        .filter((l) => l.type !== 'added')
                        .map((line, lIdx) => (
                          <div
                            key={lIdx}
                            style={{
                              backgroundColor:
                                line.type === 'removed' ? 'var(--diff-removed-bg)' : 'transparent',
                            }}
                            className="grid grid-cols-[44px_1fr] px-2"
                          >
                            <span className="text-right pr-2 text-[var(--ink-muted)] select-none text-[10.5px]">
                              {line.oldLineNumber ?? ''}
                            </span>
                            <span className="whitespace-pre">
                              {line.wordChanges
                                ? line.wordChanges.map((w, wi) => (
                                    <span
                                      key={wi}
                                      style={{
                                        backgroundColor: w.removed
                                          ? 'var(--diff-removed-border)'
                                          : 'transparent',
                                      }}
                                    >
                                      {redactText(w.value, redactionMode)}
                                    </span>
                                  ))
                                : highlightCodeTokens(redactText(line.content, redactionMode))}
                            </span>
                          </div>
                        ))}
                    </div>
                  ))}
                </div>

                <div
                  ref={rightScrollRef}
                  onScroll={() => syncScroll('right')}
                  className="overflow-auto"
                >
                  <div className="sticky top-0 z-10 px-3 py-1 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                    Updated ({selectedFile.afterPath || 'removed'})
                  </div>
                  {activeHunks.map((hunk, hIdx) => (
                    <div key={hIdx}>
                      <div className="px-3 py-0.5 bg-[var(--bg-rail)] text-[10px] text-[var(--ink-muted)]">
                        @@ Line {hunk.newStart} @@
                      </div>
                      {hunk.lines
                        .filter((l) => l.type !== 'removed')
                        .map((line, lIdx) => (
                          <div
                            key={lIdx}
                            style={{
                              backgroundColor:
                                line.type === 'added' ? 'var(--diff-added-bg)' : 'transparent',
                            }}
                            className="grid grid-cols-[44px_1fr] px-2"
                          >
                            <span className="text-right pr-2 text-[var(--ink-muted)] select-none text-[10.5px]">
                              {line.newLineNumber ?? ''}
                            </span>
                            <span className="whitespace-pre">
                              {line.wordChanges
                                ? line.wordChanges.map((w, wi) => (
                                    <span
                                      key={wi}
                                      style={{
                                        backgroundColor: w.added
                                          ? 'var(--diff-added-border)'
                                          : 'transparent',
                                      }}
                                    >
                                      {redactText(w.value, redactionMode)}
                                    </span>
                                  ))
                                : highlightCodeTokens(redactText(line.content, redactionMode))}
                            </span>
                          </div>
                        ))}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-[12px] text-[var(--ink-muted)]">
            No source files available to compare.
          </div>
        )}
      </div>
    </div>
  );
};
