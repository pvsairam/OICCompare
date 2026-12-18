import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  Globe,
  Printer,
  Shield,
  X,
} from 'lucide-react';
import type { ArchiveComparisonResult, CanonicalIntegration } from '../../engine/model/canonical';
import {
  buildSingleIntegrationGraph,
  buildUnifiedComparisonGraph,
} from '../../engine/graph/workflowGraph';
import { layoutWorkflowGraph } from '../../engine/graph/elkLayout';
import {
  generateStandaloneHtmlReport,
  type ReportTemplateKind,
} from '../../engine/reports/htmlReportGenerator';
import {
  exportComparisonToExcelXml,
  exportComparisonToMarkdown,
  exportDesignDocToMarkdown,
  exportFindingsToCsv,
  triggerFileDownload,
} from '../../engine/reports/exporters';
import type { RedactionMode } from '../../engine/security/archiveGuard';

interface Props {
  open: boolean;
  onClose: () => void;
  comparison?: ArchiveComparisonResult | null;
  singleIntegration?: CanonicalIntegration | null;
  redactionMode: RedactionMode;
  onRedactionModeChange: (mode: RedactionMode) => void;
}

const TEMPLATES: { id: ReportTemplateKind; label: string; desc: string }[] = [
  {
    id: 'technical-comparison',
    label: 'Technical Comparison Dossier',
    desc: 'Full evidence report with interactive flow diagrams, findings, mappings, and source diffs.',
  },
  {
    id: 'executive-summary',
    label: 'Executive Comparison Brief',
    desc: 'Concise leadership overview of risk posture, key architectural changes, and migration readiness.',
  },
  {
    id: 'migration-assessment',
    label: 'Migration & Drift Assessment',
    desc: 'Focused on connection drift, security policy shifts, DVM updates, and regression tests.',
  },
  {
    id: 'mapping-specification',
    label: 'Mapping Specification',
    desc: 'Field-level XSLT source-to-target transformation documentation and XPath deltas.',
  },
  {
    id: 'change-approval',
    label: 'Change Review & Sign-Off',
    desc: 'CAB-ready change approval document with architect, security, and release sign-off tables.',
  },
];

export const ReportBuilderModal: React.FC<Props> = ({
  open,
  onClose,
  comparison,
  singleIntegration,
  redactionMode,
  onRedactionModeChange,
}) => {
  const [template, setTemplate] = useState<ReportTemplateKind>('technical-comparison');
  const [preparedBy, setPreparedBy] = useState('');
  const [includeSourceDiffs, setIncludeSourceDiffs] = useState(true);
  const [includeMappings, setIncludeMappings] = useState(true);
  const [includeIgnoredNoise, setIncludeIgnoredNoise] = useState(true);
  const [includeDiagrams, setIncludeDiagrams] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lastExported, setLastExported] = useState<string | null>(null);

  if (!open) return null;

  const baseSlug = (
    comparison?.integrationComparisons[0]?.code ||
    singleIntegration?.code ||
    'oic-compare-report'
  ).toLowerCase();

  const buildHtmlAndAction = async (mode: 'download' | 'print') => {
    if (!comparison) return;
    setBusy(true);
    try {
      const primary = comparison.integrationComparisons[0];
      let diagrams;
      if (includeDiagrams && primary) {
        const [unified, original, updated] = await Promise.all([
          layoutWorkflowGraph(buildUnifiedComparisonGraph(comparison.integrationComparisons[0]), 'DOWN'),
          primary.before
            ? layoutWorkflowGraph(buildSingleIntegrationGraph(primary.before, 'before', primary), 'DOWN')
            : Promise.resolve(undefined),
          primary.after
            ? layoutWorkflowGraph(buildSingleIntegrationGraph(primary.after, 'after', primary), 'DOWN')
            : Promise.resolve(undefined),
        ]);
        diagrams = { unified, original, updated };
      }

      const html = generateStandaloneHtmlReport(
        comparison,
        {
          template,
          redactionMode,
          includeSourceDiffs,
          includeMappings,
          includeIgnoredNoise,
          includeDiagrams,
          preparedBy: preparedBy || undefined,
        },
        diagrams
      );

      if (mode === 'download') {
        triggerFileDownload(html, `${baseSlug}-${template}.html`, 'text/html;charset=utf-8');
        setLastExported(`${baseSlug}-${template}.html (Offline Interactive HTML)`);
      } else {
        const win = window.open('', '_blank', 'noopener,noreferrer');
        if (win) {
          win.document.write(html);
          win.document.close();
          setTimeout(() => win.print(), 350);
        }
        setLastExported('Opened print-formatted PDF view');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Enterprise Report & Documentation Studio"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
    >
      <div
        style={{ boxShadow: 'var(--shadow-instrument)' }}
        className="w-full max-w-3xl rounded-[20px] bg-[var(--bg-panel)] border border-[var(--border-strong)] flex flex-col max-h-[90vh] overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-between">
          <div>
            <div className="font-mono-tech text-[10px] font-semibold uppercase tracking-[0.09em] text-[var(--accent-signal)]">
              LOCAL DELIVERABLE GENERATOR · ZERO NETWORK TRANSMISSION
            </div>
            <h2 className="font-display text-[17px] font-bold text-[var(--ink-primary)] mt-0.5">
              Enterprise Report &amp; Documentation Studio
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report studio"
            className="p-1.5 hover:bg-[var(--bg-hover)] text-[var(--ink-muted)]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Template Selection */}
          {comparison && (
            <div>
              <div className="font-mono-tech text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-2">
                1. Deliverable Template
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {TEMPLATES.map((t) => {
                  const active = template === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTemplate(t.id)}
                      className={`text-left p-3.5 rounded-[12px] border transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--accent-blueprint)] bg-[var(--accent-blueprint-soft)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <div className="font-display text-[12.5px] font-bold text-[var(--ink-primary)]">
                        {t.label}
                      </div>
                      <div className="text-[11px] text-[var(--ink-secondary)] mt-0.5">{t.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Privacy & Redaction Controls */}
          <div className="p-4 border border-[var(--border-hairline)] bg-[var(--bg-subtle)] space-y-3">
            <div className="flex items-center gap-1.5 font-mono-tech text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
              <Shield size={13} className="text-[var(--diff-added)]" />
              <span>2. Sensitive Information Redaction Policy</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'secrets-only',
                    label: 'Secrets & Credentials',
                    sub: 'Masks passwords, tokens, API keys, private keys (Recommended)',
                  },
                  {
                    id: 'strict-enterprise',
                    label: 'Strict Enterprise',
                    sub: 'Also masks external hostnames, JDBC URLs, and emails',
                  },
                  {
                    id: 'none',
                    label: 'Unredacted Raw',
                    sub: 'Internal trusted review only: no masking applied',
                  },
                ] as { id: RedactionMode; label: string; sub: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onRedactionModeChange(opt.id)}
                  className={`text-left p-2.5 border ${
                    redactionMode === opt.id
                      ? 'border-[var(--diff-added)] bg-[var(--diff-added-bg)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-panel)]'
                  }`}
                >
                  <div className="font-mono-tech text-[11px] font-semibold text-[var(--ink-primary)]">
                    {opt.label}
                  </div>
                  <div className="text-[10.5px] text-[var(--ink-secondary)] mt-0.5">{opt.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Section Toggles */}
          {comparison && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2 text-[12px]">
                <div className="font-mono-tech text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  3. Included Sections
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeDiagrams}
                    onChange={(e) => setIncludeDiagrams(e.target.checked)}
                  />
                  <span>Embedded Interactive SVG Flow Diagrams</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeMappings}
                    onChange={(e) => setIncludeMappings(e.target.checked)}
                  />
                  <span>XSLT Mapping Field Specification Table</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeSourceDiffs}
                    onChange={(e) => setIncludeSourceDiffs(e.target.checked)}
                  />
                  <span>Normalized Source Code Diff Hunks</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeIgnoredNoise}
                    onChange={(e) => setIncludeIgnoredNoise(e.target.checked)}
                  />
                  <span>Transparent Ignored Export Noise Ledger</span>
                </label>
              </div>

              <div className="space-y-2">
                <label className="block font-mono-tech text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  Prepared By (Optional Metadata)
                </label>
                <input
                  type="text"
                  value={preparedBy}
                  onChange={(e) => setPreparedBy(e.target.value)}
                  placeholder="e.g. Integration Architecture Team"
                  className="w-full px-3 py-2 text-[12px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--ink-primary)]"
                />
              </div>
            </div>
          )}

          {lastExported && (
            <div className="flex items-center gap-2 px-3 py-2 bg-[var(--diff-added-bg)] border border-[var(--diff-added-border)] text-[12px] text-[var(--diff-added)] font-mono-tech">
              <CheckCircle2 size={14} />
              <span>Exported: {lastExported}</span>
            </div>
          )}
        </div>

        {/* Export Action Footer */}
        <div className="px-5 py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {comparison ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => buildHtmlAndAction('download')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[12px] font-medium bg-[var(--ink-primary)] text-[var(--ink-inverse)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <Globe size={13} />
                  <span>{busy ? 'Generating…' : 'Interactive HTML Report'}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => buildHtmlAndAction('print')}
                  className="flex items-center gap-1.5 px-3 py-2 font-mono-tech text-[11px] border border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] text-[var(--ink-primary)]"
                >
                  <Printer size={12} />
                  <span>Print / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const md = exportComparisonToMarkdown(comparison, redactionMode);
                    triggerFileDownload(md, `${baseSlug}-comparison.md`, 'text/markdown;charset=utf-8');
                    setLastExported(`${baseSlug}-comparison.md`);
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 font-mono-tech text-[11px] border border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)]"
                >
                  <FileText size={12} />
                  <span>Markdown</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const xls = exportComparisonToExcelXml(comparison, redactionMode);
                    triggerFileDownload(xls, `${baseSlug}-analysis.xls`, 'application/vnd.ms-excel');
                    setLastExported(`${baseSlug}-analysis.xls`);
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 font-mono-tech text-[11px] border border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)]"
                >
                  <FileSpreadsheet size={12} />
                  <span>Excel (.xls)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const csv = exportFindingsToCsv(comparison, redactionMode);
                    triggerFileDownload(csv, `${baseSlug}-findings.csv`, 'text/csv;charset=utf-8');
                    setLastExported(`${baseSlug}-findings.csv`);
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 font-mono-tech text-[11px] border border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)]"
                >
                  <Download size={12} />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const json = JSON.stringify(
                      {
                        verdict: comparison.verdict,
                        verdictExplanation: comparison.verdictExplanation,
                        beforeArchive: {
                          filename: comparison.beforeArchive.filename,
                          sha256: comparison.beforeArchive.sha256,
                          format: comparison.beforeArchive.format,
                        },
                        afterArchive: {
                          filename: comparison.afterArchive.filename,
                          sha256: comparison.afterArchive.sha256,
                          format: comparison.afterArchive.format,
                        },
                        rules: comparison.rules,
                        findings: comparison.allFindings,
                        ignoredDifferences: comparison.allIgnoredDifferences,
                        unsupportedLimitations: comparison.unsupportedLimitations,
                      },
                      null,
                      2
                    );
                    triggerFileDownload(json, `${baseSlug}-evidence.json`, 'application/json');
                    setLastExported(`${baseSlug}-evidence.json`);
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 font-mono-tech text-[11px] border border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)]"
                >
                  <FileJson size={12} />
                  <span>JSON</span>
                </button>
              </>
            ) : singleIntegration ? (
              <button
                type="button"
                onClick={() => {
                  const md = exportDesignDocToMarkdown(singleIntegration, redactionMode);
                  triggerFileDownload(md, `${baseSlug}-design-doc.md`, 'text/markdown;charset=utf-8');
                  setLastExported(`${baseSlug}-design-doc.md`);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 font-mono-tech text-[11.5px] font-semibold bg-[var(--accent-signal)] text-white hover:opacity-90"
              >
                <FileCode2 size={13} />
                <span>Download Integration Design Document (.md)</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
