import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Code2,
  Download,
  FileOutput,
  Filter,
  GitCompare,
  Layers,
  Shuffle,
  Workflow,
} from 'lucide-react';
import type {
  ArchiveComparisonResult,
  ChangeIntelligenceFinding,
  IntegrationComparisonResult,
  RiskLevel,
} from '../../engine/model/canonical';
import { redactText, type RedactionMode } from '../../engine/security/archiveGuard';

interface Props {
  comparison: ArchiveComparisonResult;
  activeIntegration?: IntegrationComparisonResult;
  redactionMode: RedactionMode;
  onJumpToFlow: (activityId?: string) => void;
  onJumpToSource: (filePath: string) => void;
  onJumpToMappings: () => void;
  onQuickDownloadHtml: () => void;
  onOpenReportStudio: () => void;
  onOpenRules: () => void;
}

const RISK_META: Record<RiskLevel, { label: string; bg: string; color: string; border: string }> = {
  critical: {
    label: 'Critical',
    bg: 'var(--diff-removed-bg)',
    color: 'var(--diff-removed)',
    border: 'var(--diff-removed-border)',
  },
  high: {
    label: 'High Risk',
    bg: 'var(--diff-modified-bg)',
    color: 'var(--diff-modified)',
    border: 'var(--diff-modified-border)',
  },
  medium: {
    label: 'Medium',
    bg: 'var(--diff-moved-bg)',
    color: 'var(--diff-moved)',
    border: 'var(--diff-moved-border)',
  },
  low: {
    label: 'Low',
    bg: 'var(--diff-added-bg)',
    color: 'var(--diff-added)',
    border: 'var(--diff-added-border)',
  },
  noise: {
    label: 'Info',
    bg: 'var(--diff-noise-bg)',
    color: 'var(--diff-noise)',
    border: 'var(--border-hairline)',
  },
};

export const ComparisonSummaryView: React.FC<Props> = ({
  comparison,
  activeIntegration,
  redactionMode,
  onJumpToFlow,
  onJumpToSource,
  onJumpToMappings,
  onQuickDownloadHtml,
  onOpenReportStudio,
  onOpenRules,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [downloading, setDownloading] = useState(false);

  const findings = comparison.allFindings;
  const visibleFindings =
    categoryFilter === 'all'
      ? findings
      : findings.filter((f) => f.category === categoryFilter);

  const summary = activeIntegration?.summary;
  const totalAdded = comparison.integrationComparisons.reduce(
    (s, ic) => s + ic.summary.addedActivities,
    0
  );
  const totalRemoved = comparison.integrationComparisons.reduce(
    (s, ic) => s + ic.summary.removedActivities,
    0
  );
  const totalModified = comparison.integrationComparisons.reduce(
    (s, ic) =>
      s + ic.summary.modifiedActivities + ic.summary.renamedActivities + ic.summary.movedActivities,
    0
  );
  const totalMapChanges = comparison.integrationComparisons.reduce(
    (s, ic) => s + ic.summary.mappingChanges,
    0
  );

  const handleInstantHtml = async () => {
    setDownloading(true);
    try {
      await onQuickDownloadHtml();
    } finally {
      setDownloading(false);
    }
  };

  const renderFindingCard = (f: ChangeIntelligenceFinding) => {
    const rm = RISK_META[f.risk];
    return (
      <div
        key={f.id}
        style={{ boxShadow: 'var(--shadow-node)' }}
        className="rounded-[16px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] overflow-hidden"
      >
        <div className="px-5 py-3.5 bg-[var(--bg-subtle)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              style={{ backgroundColor: rm.bg, color: rm.color, border: `1px solid ${rm.border}` }}
              className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full shrink-0"
            >
              {rm.label}
            </span>
            <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-[var(--ink-secondary)] capitalize shrink-0">
              {f.category}
            </span>
            <h3 className="text-[14.5px] font-bold text-[var(--ink-primary)] truncate">
              {f.title}
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {f.activityId && (
              <button
                type="button"
                onClick={() => onJumpToFlow(f.activityId)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11.5px] font-medium bg-[var(--accent-blueprint-soft)] text-[var(--accent-blueprint)] hover:opacity-85 cursor-pointer"
              >
                <Workflow size={12} />
                <span>Show on Flow</span>
              </button>
            )}
            {f.category === 'mapping' && (
              <button
                type="button"
                onClick={onJumpToMappings}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11.5px] font-medium bg-[var(--diff-modified-bg)] text-[var(--diff-modified)] hover:opacity-85 cursor-pointer"
              >
                <Shuffle size={12} />
                <span>Open Mapping</span>
              </button>
            )}
            {f.evidence.filePath && (
              <button
                type="button"
                onClick={() => onJumpToSource(f.evidence.filePath)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11.5px] font-medium bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <Code2 size={12} />
                <span>XML Diff</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-5 space-y-3.5 text-[13px]">
          <p className="text-[var(--ink-primary)] leading-relaxed font-medium">
            {redactText(f.whatChanged, redactionMode)}
          </p>

          {(f.previousValue || f.currentValue) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono-tech text-[11.5px]">
              <div className="p-3 rounded-[10px] bg-[var(--diff-removed-bg)] border border-[var(--diff-removed-border)] text-[var(--diff-removed)] break-all">
                <div className="text-[10px] font-bold uppercase tracking-wider opacity-75 mb-1">
                  Before (Original)
                </div>
                {redactText(f.previousValue || '(not present)', redactionMode)}
              </div>
              <div className="p-3 rounded-[10px] bg-[var(--diff-added-bg)] border border-[var(--diff-added-border)] text-[var(--diff-added)] break-all">
                <div className="text-[10px] font-bold uppercase tracking-wider opacity-75 mb-1">
                  After (Updated)
                </div>
                {redactText(f.currentValue || '(removed)', redactionMode)}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-subtle)] text-[12.5px]">
            <div>
              <span className="font-semibold text-[var(--ink-primary)]">Functional Impact: </span>
              <span className="text-[var(--ink-secondary)]">{f.functionalImpact}</span>
            </div>
            <div>
              <span className="font-semibold text-[var(--ink-primary)]">Evidence File: </span>
              <span className="font-mono-tech text-[11.5px] text-[var(--ink-muted)] break-all">
                {f.evidence.filePath}
                {f.evidence.startLine ? `:L${f.evidence.startLine}` : ''}
              </span>
            </div>
          </div>

          {f.recommendedTests.length > 0 && (
            <div className="pt-2 border-t border-[var(--border-subtle)] text-[12px] text-[var(--ink-secondary)]">
              <strong className="text-[var(--ink-primary)]">Recommended Validation: </strong>
              {f.recommendedTests[0]}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="h-full w-full overflow-y-auto studio-canvas-bg">
      <div className="max-w-[1160px] mx-auto px-6 py-8 space-y-6">
        {/* Hero Executive Verdict & Instant Action Card */}
        <section
          style={{ boxShadow: 'var(--shadow-instrument)' }}
          className="rounded-[22px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] p-6 sm:p-7 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2">
                <span
                  className="text-[11.5px] font-semibold px-3 py-0.5 rounded-full capitalize"
                  style={{
                    backgroundColor:
                      comparison.verdict === 'changed'
                        ? 'var(--diff-modified-bg)'
                        : comparison.verdict === 'analyzed-with-limitations'
                        ? 'var(--diff-removed-bg)'
                        : 'var(--diff-added-bg)',
                    color:
                      comparison.verdict === 'changed'
                        ? 'var(--diff-modified)'
                        : comparison.verdict === 'analyzed-with-limitations'
                        ? 'var(--diff-removed)'
                        : 'var(--diff-added)',
                  }}
                >
                  {comparison.verdict.replace(/-/g, ' ')}
                </span>
                <span className="font-mono-tech text-[11.5px] text-[var(--ink-muted)]">
                  Analyzed locally in {comparison.compareDurationMs}ms
                </span>
              </div>
              <h1 className="font-display text-[26px] font-bold text-[var(--ink-primary)]">
                {activeIntegration?.name || comparison.afterArchive.filename} Comparison Results
              </h1>
              <p className="text-[13.5px] text-[var(--ink-secondary)] max-w-3xl">
                {comparison.verdictExplanation}
              </p>
            </div>

            {/* Crystal-Clear Primary Download & Visual Flow Actions */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={downloading}
                onClick={handleInstantHtml}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-[13px] font-semibold text-white shadow-md hover:opacity-92 transition-opacity cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #c74634, #e05a3f)' }}
              >
                <Download size={14} />
                <span>{downloading ? 'Building Report…' : 'Download HTML Report'}</span>
              </button>

              <button
                type="button"
                onClick={onOpenReportStudio}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-[13px] font-medium bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-[var(--ink-primary)] cursor-pointer"
              >
                <FileOutput size={14} />
                <span>PDF / Excel / MD</span>
              </button>

              <button
                type="button"
                onClick={() => onJumpToFlow()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-[13px] font-semibold text-white shadow-sm hover:opacity-92 cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #0f62fe, #0284c7)' }}
              >
                <Workflow size={14} />
                <span>View Flow Diagram</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>

          {/* Archive Pair Provenance Bar */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-4 border-t border-[var(--border-subtle)] text-[12px]">
            <div className="px-4 py-2.5 rounded-[12px] bg-[var(--bg-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  Original Baseline ({comparison.beforeArchive.format})
                </div>
                <div className="font-semibold text-[var(--ink-primary)] truncate">
                  {comparison.beforeArchive.filename}
                </div>
              </div>
              <span className="font-mono-tech text-[10.5px] text-[var(--ink-muted)] shrink-0">
                SHA {comparison.beforeArchive.sha256.slice(0, 10)}
              </span>
            </div>

            <div className="px-4 py-2.5 rounded-[12px] bg-[var(--bg-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  Updated Target ({comparison.afterArchive.format})
                </div>
                <div className="font-semibold text-[var(--ink-primary)] truncate">
                  {comparison.afterArchive.filename}
                </div>
              </div>
              <span className="font-mono-tech text-[10.5px] text-[var(--ink-muted)] shrink-0">
                SHA {comparison.afterArchive.sha256.slice(0, 10)}
              </span>
            </div>
          </div>

          {/* 4 Bold Semantic Change KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-4 rounded-[14px] bg-[var(--diff-added-bg)] border border-[var(--diff-added-border)]">
              <div className="text-[11.5px] font-medium text-[var(--diff-added)]">Added Steps</div>
              <div className="font-display text-[28px] font-bold text-[var(--diff-added)] mt-0.5">
                +{totalAdded}
              </div>
            </div>
            <div className="p-4 rounded-[14px] bg-[var(--diff-removed-bg)] border border-[var(--diff-removed-border)]">
              <div className="text-[11.5px] font-medium text-[var(--diff-removed)]">Removed Steps</div>
              <div className="font-display text-[28px] font-bold text-[var(--diff-removed)] mt-0.5">
                −{totalRemoved}
              </div>
            </div>
            <div className="p-4 rounded-[14px] bg-[var(--diff-modified-bg)] border border-[var(--diff-modified-border)]">
              <div className="text-[11.5px] font-medium text-[var(--diff-modified)]">
                Modified / Renamed
              </div>
              <div className="font-display text-[28px] font-bold text-[var(--diff-modified)] mt-0.5">
                {totalModified}
              </div>
            </div>
            <div className="p-4 rounded-[14px] bg-[var(--accent-blueprint-soft)] border border-[var(--diff-moved-border)]">
              <div className="text-[11.5px] font-medium text-[var(--accent-blueprint)]">
                Changed Field Mappings
              </div>
              <div className="font-display text-[28px] font-bold text-[var(--accent-blueprint)] mt-0.5">
                {totalMapChanges}
              </div>
            </div>
          </div>
        </section>

        {/* Unsupported Limitations Warning (if any) */}
        {comparison.unsupportedLimitations.length > 0 && (
          <div className="p-4 rounded-[14px] bg-[var(--diff-removed-bg)] border border-[var(--diff-removed-border)] flex items-start gap-3 text-[12.5px] text-[var(--diff-removed)]">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <div>
              <strong>Analysis Limitations Detected:</strong>{' '}
              {comparison.unsupportedLimitations.length} binary or unsupported entry(s) could not be
              semantically inspected. Inspect them in the Explorer tab before sign-off.
            </div>
          </div>
        )}

        {/* Filter Bar & Full Detailed Findings Feed */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <GitCompare size={16} className="text-[var(--accent-blueprint)]" />
              <h2 className="font-display text-[18px] font-bold text-[var(--ink-primary)]">
                All Differences Found ({visibleFindings.length})
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: `All (${findings.length})` },
                { id: 'orchestration', label: 'Orchestration' },
                { id: 'mapping', label: 'Mappings' },
                { id: 'connection', label: 'Connections' },
                { id: 'schema', label: 'Schemas' },
                { id: 'fault-handling', label: 'Faults' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-3 py-1 rounded-full text-[12px] font-medium transition-colors cursor-pointer ${
                    categoryFilter === cat.id
                      ? 'bg-[var(--ink-primary)] text-[var(--ink-inverse)]'
                      : 'bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {visibleFindings.length === 0 ? (
            <div className="p-10 rounded-[18px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-center space-y-2">
              <CheckCircle2 size={28} className="mx-auto text-[var(--diff-added)]" />
              <div className="font-display text-[16px] font-bold text-[var(--ink-primary)]">
                No Functional Differences in This Category
              </div>
              <p className="text-[13px] text-[var(--ink-muted)] max-w-md mx-auto">
                {comparison.allIgnoredDifferences.length > 0
                  ? `${comparison.allIgnoredDifferences.length} non-functional Oracle export noise matches were transparently filtered.`
                  : 'Both archives match for this category.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">{visibleFindings.map(renderFindingCard)}</div>
          )}
        </section>

        {/* Transparent Ignored Noise Audit Footer */}
        {comparison.allIgnoredDifferences.length > 0 && (
          <section className="p-5 rounded-[16px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Filter size={16} className="text-[var(--ink-muted)] mt-0.5 shrink-0" />
              <div>
                <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                  {comparison.allIgnoredDifferences.length} Oracle Export Noise Rules Applied
                  Transparently
                </div>
                <div className="text-[12px] text-[var(--ink-secondary)] mt-0.5">
                  Auto-generated <code>xml:id</code>, export timestamps, and renumbered{' '}
                  <code>processor_N</code> paths were normalized without hiding functional logic.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenRules}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-medium bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-[var(--ink-primary)] cursor-pointer"
            >
              <Layers size={12} />
              <span>Inspect Filtered Noise &amp; Rules</span>
            </button>
          </section>
        )}
      </div>
    </div>
  );
};
