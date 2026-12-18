import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calculator,
  Database,
  FileCode2,
  GitFork,
  Search,
  Shuffle,
  Tag,
} from 'lucide-react';
import type {
  CanonicalMapping,
  MappingDiffResult,
  MappingRuleDiff,
} from '../../engine/model/canonical';
import { redactText, type RedactionMode } from '../../engine/security/archiveGuard';

interface Props {
  mode: 'explore' | 'compare';
  mappings: CanonicalMapping[];
  mappingDiffs?: MappingDiffResult[];
  initialMappingName?: string | null;
  redactionMode: RedactionMode;
  onJumpToSource: (filePath: string, line?: number) => void;
}

export const MappingIntelligenceView: React.FC<Props> = ({
  mode,
  mappings,
  mappingDiffs = [],
  initialMappingName,
  redactionMode,
  onJumpToSource,
}) => {
  const [selectedName, setSelectedName] = useState<string>(
    initialMappingName ||
      mappingDiffs[0]?.mappingName ||
      mappings[0]?.name ||
      ''
  );
  const [filter, setFilter] = useState<'all' | 'changed' | 'lookups' | 'conditionals'>('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (initialMappingName) {
      setSelectedName(initialMappingName);
    }
  }, [initialMappingName]);

  const activeDiff =
    mode === 'compare'
      ? mappingDiffs.find((m) => m.mappingName === selectedName) || mappingDiffs[0]
      : undefined;

  const activeSingle =
    mode === 'explore'
      ? mappings.find((m) => m.name === selectedName) || mappings[0]
      : undefined;

  const filteredRuleDiffs: MappingRuleDiff[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list: MappingRuleDiff[] =
      mode === 'compare' && activeDiff
        ? activeDiff.ruleDiffs
        : (activeSingle?.fieldRules ?? []).map(
            (r): MappingRuleDiff => ({
              id: r.id,
              targetPath: r.targetPath,
              status: 'unchanged',
              after: r,
              changes: [],
              risk: 'noise',
              semanticEquivalenceNote: 'Single-archive static extraction.',
            })
          );

    return list.filter((rd) => {
      const rule = rd.after || rd.before;
      if (filter === 'changed' && rd.status === 'unchanged') return false;
      if (filter === 'lookups' && (!rule || rule.lookupRefs.length === 0)) return false;
      if (filter === 'conditionals' && (!rule || !rule.isConditional)) return false;
      if (q) {
        const hay = `${rd.targetPath} ${rd.before?.xpathExpression ?? ''} ${rd.after?.xpathExpression ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mode, activeDiff, activeSingle, filter, search]);

  const mapList =
    mode === 'compare'
      ? mappingDiffs.map((m) => ({
          name: m.mappingName,
          sub: `${m.linkedActivityName || 'XSLT'} · +${m.addedCount} −${m.removedCount} ~${m.modifiedCount}`,
          status: m.status,
        }))
      : mappings.map((m) => ({
          name: m.name,
          sub: `${m.linkedActivityName || 'XSLT'} · ${m.fieldRules.length} field rules`,
          status: 'unchanged' as const,
        }));

  return (
    <div className="flex h-full w-full bg-[var(--bg-canvas)] overflow-hidden">
      {/* Left Mapping List */}
      <div className="w-64 shrink-0 bg-[var(--bg-panel)] border-r border-[var(--border-hairline)] flex flex-col">
        <div className="px-3 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center gap-1.5">
          <Shuffle size={13} className="text-[var(--accent-blueprint)]" />
          <span className="font-mono-tech text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
            XSLT Transformations ({mapList.length})
          </span>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
          {mapList.map((m) => {
            const active =
              (activeDiff?.mappingName || activeSingle?.name) === m.name;
            return (
              <button
                key={m.name}
                type="button"
                onClick={() => setSelectedName(m.name)}
                className={`w-full text-left px-3 py-2.5 transition-colors ${
                  active
                    ? 'bg-[var(--accent-blueprint-soft)] border-l-2 border-l-[var(--accent-blueprint)]'
                    : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className="font-mono-tech text-[11.5px] font-semibold text-[var(--ink-primary)] truncate">
                  {m.name}
                </div>
                <div className="font-mono-tech text-[10px] text-[var(--ink-muted)] truncate mt-0.5">
                  {m.sub}
                </div>
              </button>
            );
          })}
          {mapList.length === 0 && (
            <div className="p-6 text-center text-[11.5px] text-[var(--ink-muted)]">
              No XSLT stylesheets found in this integration.
            </div>
          )}
        </div>
      </div>

      {/* Right Visual Source -> Transform -> Target Matrix */}
      <div className="flex-1 flex flex-col min-w-0 bg-[var(--bg-panel)]">
        {/* Toolbar */}
        <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-[14px] font-bold text-[var(--ink-primary)]">
              {activeDiff?.mappingName || activeSingle?.name || 'Mapping Intelligence'}
            </h2>
            {(activeDiff?.afterPath || activeSingle?.filePath) && (
              <button
                type="button"
                onClick={() =>
                  onJumpToSource(activeDiff?.afterPath || activeSingle?.filePath || '')
                }
                className="flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-mono-tech border border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)]"
              >
                <FileCode2 size={11} />
                <span>View Raw XSLT</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex items-center">
              <Search size={12} className="absolute left-2 text-[var(--ink-muted)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search target field or XPath…"
                className="pl-7 pr-2 py-1 w-52 text-[11.5px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-[var(--ink-primary)]"
              />
            </div>

            <div className="flex border border-[var(--border-hairline)] bg-[var(--bg-panel)]">
              {(
                [
                  { id: 'all', label: 'All' },
                  ...(mode === 'compare' ? [{ id: 'changed', label: 'Changed' }] : []),
                  { id: 'lookups', label: 'Lookups' },
                  { id: 'conditionals', label: 'Conditional' },
                ] as { id: typeof filter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-2.5 py-1 text-[10.5px] font-mono-tech ${
                    filter === tab.id
                      ? 'bg-[var(--ink-primary)] text-[var(--ink-inverse)]'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Honest Static Analysis Disclosure Banner */}
        <div className="px-4 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center gap-2 text-[11px] text-[var(--ink-secondary)]">
          <AlertCircle size={13} className="text-[var(--accent-blueprint)] shrink-0" />
          <span>
            {activeDiff?.staticAnalysisDisclaimer ||
              'Static XSLT/XPath analyzer extracts source paths, target fields, DVM lookups, conditions, defaults, and calculations without executing untrusted XSLT. Semantic equivalence of rewritten expressions requires payload test validation.'}
          </span>
        </div>

        {/* Visual Three-Column Mapping Matrix Header */}
        <div className="grid grid-cols-[1.2fr_1.6fr_1.1fr] px-4 py-2 border-b border-[var(--border-strong)] bg-[var(--bg-rail)] font-mono-tech text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--ink-secondary)]">
          <div>Source Field(s) / Inputs</div>
          <div>Transformation Logic &amp; XPath Delta</div>
          <div>Target Element Path</div>
        </div>

        {/* Mapping Rules Rows */}
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
          {filteredRuleDiffs.map((rd) => {
            const rule = rd.after || rd.before!;
            const rowBg =
              rd.status === 'added'
                ? 'var(--diff-added-bg)'
                : rd.status === 'removed'
                ? 'var(--diff-removed-bg)'
                : rd.status === 'modified'
                ? 'var(--diff-modified-bg)'
                : 'transparent';

            return (
              <div
                key={rd.id}
                style={{ backgroundColor: rowBg }}
                className="grid grid-cols-[1.2fr_1.6fr_1.1fr] px-4 py-3 gap-4 items-start text-[11.5px]"
              >
                {/* Source Column */}
                <div className="space-y-1 min-w-0">
                  {rule.sourcePaths.length > 0 ? (
                    rule.sourcePaths.map((sp, i) => (
                      <div
                        key={i}
                        className="font-mono-tech text-[11px] px-2 py-0.5 bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-[var(--ink-primary)] break-all"
                      >
                        {redactText(sp, redactionMode)}
                      </div>
                    ))
                  ) : rule.constantValue !== undefined ? (
                    <span className="inline-flex items-center gap-1 font-mono-tech text-[10.5px] px-2 py-0.5 bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-[var(--ink-secondary)]">
                      <Tag size={10} /> Constant: &ldquo;{rule.constantValue}&rdquo;
                    </span>
                  ) : (
                    <span className="font-mono-tech text-[10.5px] text-[var(--ink-muted)]">
                      (derived expression)
                    </span>
                  )}
                  {rule.forEachContext && (
                    <div className="font-mono-tech text-[10px] text-[var(--ink-muted)]">
                      Loop: {rule.forEachContext}
                    </div>
                  )}
                </div>

                {/* Transformation Center Column */}
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1">
                    {rd.status !== 'unchanged' && (
                      <span
                        className="font-mono-tech text-[9.5px] font-bold uppercase px-1.5 py-[1px] border border-current"
                        style={{
                          color:
                            rd.status === 'added'
                              ? 'var(--diff-added)'
                              : rd.status === 'removed'
                              ? 'var(--diff-removed)'
                              : 'var(--diff-modified)',
                        }}
                      >
                        {rd.status}
                      </span>
                    )}
                    {rule.lookupRefs.map((lr, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1 font-mono-tech text-[9.5px] px-1.5 py-[1px] bg-[var(--accent-blueprint-soft)] text-[var(--accent-blueprint)] border border-[var(--diff-moved-border)]"
                      >
                        <Database size={9} /> DVM: {lr.lookupName}
                      </span>
                    ))}
                    {rule.isConditional && (
                      <span className="inline-flex items-center gap-1 font-mono-tech text-[9.5px] px-1.5 py-[1px] bg-[var(--bg-panel)] border border-[var(--border-strong)] text-[var(--ink-secondary)]">
                        <GitFork size={9} /> Conditional
                      </span>
                    )}
                    {rule.isCalculation && (
                      <span className="inline-flex items-center gap-1 font-mono-tech text-[9.5px] px-1.5 py-[1px] bg-[var(--bg-panel)] border border-[var(--border-strong)] text-[var(--accent-signal)]">
                        <Calculator size={9} /> Calc
                      </span>
                    )}
                    {rule.functionsUsed.map((fn) => (
                      <span
                        key={fn}
                        className="font-mono-tech text-[9.5px] px-1.5 py-[1px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-[var(--ink-muted)]"
                      >
                        {fn}()
                      </span>
                    ))}
                  </div>

                  {rd.status === 'modified' && rd.before && rd.after ? (
                    <div className="space-y-1 font-mono-tech text-[10.5px]">
                      <div className="px-2 py-1 bg-[var(--diff-removed-bg)] text-[var(--diff-removed)] border border-[var(--diff-removed-border)] break-all">
                        − {redactText(rd.before.xpathExpression, redactionMode)}
                      </div>
                      <div className="px-2 py-1 bg-[var(--diff-added-bg)] text-[var(--diff-added)] border border-[var(--diff-added-border)] break-all">
                        + {redactText(rd.after.xpathExpression, redactionMode)}
                      </div>
                    </div>
                  ) : (
                    <div className="font-mono-tech text-[11px] px-2 py-1 bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-[var(--ink-primary)] break-all">
                      {redactText(rule.xpathExpression, redactionMode)}
                    </div>
                  )}

                  {rule.conditionExpression && (
                    <div className="font-mono-tech text-[10px] text-[var(--ink-secondary)]">
                      Guard: {rule.conditionExpression}
                    </div>
                  )}
                  {rule.defaultValue !== undefined && (
                    <div className="font-mono-tech text-[10px] text-[var(--ink-muted)]">
                      Fallback default: &ldquo;{rule.defaultValue}&rdquo;
                    </div>
                  )}
                </div>

                {/* Target Column */}
                <div className="flex items-start gap-2 min-w-0">
                  <ArrowRight size={13} className="mt-0.5 text-[var(--ink-muted)] shrink-0" />
                  <div className="min-w-0">
                    <div
                      className={`font-mono-tech text-[11.5px] font-semibold text-[var(--ink-primary)] break-all ${
                        rd.status === 'removed' ? 'line-through opacity-75' : ''
                      }`}
                    >
                      {rd.targetPath}
                    </div>
                    {rule.lineNumber && (
                      <button
                        type="button"
                        onClick={() =>
                          onJumpToSource(
                            activeDiff?.afterPath || activeDiff?.beforePath || activeSingle?.filePath || '',
                            rule.lineNumber
                          )
                        }
                        className="font-mono-tech text-[10px] text-[var(--accent-blueprint)] hover:underline mt-0.5"
                      >
                        XSLT Line {rule.lineNumber}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {filteredRuleDiffs.length === 0 && (
            <div className="p-10 text-center text-[12px] text-[var(--ink-muted)]">
              No mapping rules match the current filter criteria.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
