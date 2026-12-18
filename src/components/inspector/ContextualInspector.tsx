import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Code2,
  ExternalLink,
  FileCode2,
  GitCompare,
  Info,
  ShieldCheck,
  Shuffle,
  X,
} from 'lucide-react';
import type {
  ActivityDiffItem,
  CanonicalActivity,
  ChangeIntelligenceFinding,
  MappingDiffResult,
} from '../../engine/model/canonical';
import { redactText, type RedactionMode } from '../../engine/security/archiveGuard';
import { OicActivityIcon } from '../icons/OicActivityIcon';

interface Props {
  activity: CanonicalActivity | null;
  diffItem?: ActivityDiffItem;
  findings: ChangeIntelligenceFinding[];
  linkedMappingDiff?: MappingDiffResult;
  redactionMode: RedactionMode;
  onClose: () => void;
  onJumpToSource: (filePath: string, line?: number) => void;
  onJumpToMapping: (mappingName: string) => void;
}

const RISK_STYLES: Record<string, { bg: string; text: string }> = {
  critical: { bg: 'var(--diff-removed-bg)', text: 'var(--diff-removed)' },
  high: { bg: 'var(--diff-modified-bg)', text: 'var(--diff-modified)' },
  medium: { bg: 'var(--diff-moved-bg)', text: 'var(--diff-moved)' },
  low: { bg: 'var(--diff-added-bg)', text: 'var(--diff-added)' },
  noise: { bg: 'var(--diff-noise-bg)', text: 'var(--diff-noise)' },
};

export const ContextualInspector: React.FC<Props> = ({
  activity,
  diffItem,
  findings,
  linkedMappingDiff,
  redactionMode,
  onClose,
  onJumpToSource,
  onJumpToMapping,
}) => {
  const [tab, setTab] = useState<'overview' | 'diff' | 'source'>('overview');

  if (!activity) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-[var(--bg-rail)] border-l border-[var(--border-hairline)]">
        <div className="w-10 h-10 rounded-[12px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--ink-muted)] mb-3">
          <Info size={18} />
        </div>
        <div className="text-[14px] font-semibold text-[var(--ink-primary)]">Inspector</div>
        <p className="mt-1 text-[12.5px] text-[var(--ink-muted)] max-w-[230px] leading-relaxed">
          Select any step on the canvas to inspect its configuration, change evidence, XSLT
          mappings, and XML source.
        </p>
      </div>
    );
  }

  const relatedFindings = findings.filter(
    (f) => f.activityId === activity.id || f.activityName === activity.name
  );
  const riskStyle = RISK_STYLES[diffItem?.risk ?? 'noise'];

  return (
    <aside className="h-full flex flex-col bg-[var(--bg-rail)] border-l border-[var(--border-hairline)] overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-[var(--border-subtle)] flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <OicActivityIcon
              kind={activity.kind}
              size={14}
              className="text-[var(--accent-blueprint)] shrink-0"
            />
            <span className="text-[11.5px] font-medium capitalize text-[var(--ink-muted)]">
              {activity.kind}
            </span>
            {diffItem && diffItem.status !== 'unchanged' && (
              <span
                style={{ backgroundColor: riskStyle.bg, color: riskStyle.text }}
                className="text-[10.5px] font-medium px-2 py-[1px] rounded-full capitalize"
              >
                {diffItem.status} · {diffItem.risk}
              </span>
            )}
          </div>
          <h3 className="text-[15px] font-semibold text-[var(--ink-primary)] truncate mt-1">
            {activity.name}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <X size={14} />
        </button>
      </div>

      {/* Segmented Tabs */}
      <div className="px-4 py-2.5 border-b border-[var(--border-subtle)]">
        <div className="grid grid-cols-3 p-0.5 rounded-[10px] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
          {[
            { id: 'overview', label: 'Info', icon: Info },
            { id: 'diff', label: `Changes (${relatedFindings.length})`, icon: GitCompare },
            { id: 'source', label: 'Source XML', icon: Code2 },
          ].map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`py-1 rounded-[8px] text-[11.5px] font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-panel)] text-[var(--ink-primary)] shadow-sm'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-[12.5px]">
        {tab === 'overview' && (
          <>
            <div className="flex flex-wrap gap-2">
              {activity.evidence.filePath && (
                <button
                  type="button"
                  onClick={() =>
                    onJumpToSource(activity.evidence.filePath, activity.evidence.startLine)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11.5px] font-medium bg-[var(--bg-panel)] border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[var(--ink-primary)] transition-colors cursor-pointer"
                >
                  <FileCode2 size={12} />
                  <span>
                    Source{activity.evidence.startLine ? ` :${activity.evidence.startLine}` : ''}
                  </span>
                  <ExternalLink size={10} className="opacity-60" />
                </button>
              )}
              {(activity.mappingFilePath || linkedMappingDiff) && (
                <button
                  type="button"
                  onClick={() =>
                    onJumpToMapping(
                      linkedMappingDiff?.mappingName ||
                        activity.mappingFilePath?.split('/').pop()?.replace(/\.xslt?$/i, '') ||
                        ''
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11.5px] font-medium bg-[var(--accent-blueprint-soft)] text-[var(--accent-blueprint)] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <Shuffle size={12} />
                  <span>Open Mapping</span>
                </button>
              )}
            </div>

            {/* Clean Rounded Properties Group */}
            <div className="rounded-[12px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] divide-y divide-[var(--border-subtle)] overflow-hidden">
              {[
                ['Element', `<${activity.rawTag}>`],
                ['Adapter', activity.adapterName],
                ['Adapter Type', activity.adapterType],
                ['Connection', activity.connectionId],
                ['HTTP Method', activity.httpMethod],
                ['Security Policy', activity.properties.securityPolicy || activity.properties.security],
                ['Media Type', activity.properties.RequestMediaType || activity.properties.ResponseMediaType],
                ['Operation', activity.operation],
                ['Endpoint', activity.endpoint ? redactText(activity.endpoint, redactionMode) : undefined],
                ['Condition', activity.conditionExpression],
                ['Loop Collection', activity.loopExpression],
                ['Iterator', activity.loopVariable],
                ['Stage Op', activity.stageFileConfig?.operation],
                ['Stage Schema', activity.stageFileConfig?.schemaRef],
                ['Stage File', activity.stageFileConfig?.fileName],
                ['Stage Dir', activity.stageFileConfig?.directory],
                ['Adapter Plugin', activity.properties['cloud.adapter.plugin.version']],
                ['Child Flow', activity.targetIntegrationCode],
                ['JS Library', activity.jsLibraryRef],
                ['JS Function', activity.jsFunctionName],
                ['Fault Name', activity.faultName],
                ['Log Expr', activity.logMessage],
                ['Wait', activity.waitDuration],
                ['XSLT File', activity.mappingFilePath],
              ]
                .filter(([, val]) => Boolean(val))
                .map(([label, val]) => (
                  <div key={label} className="grid grid-cols-[108px_1fr] px-3 py-2 gap-2">
                    <span className="text-[11.5px] text-[var(--ink-muted)]">{label}</span>
                    <span className="font-mono-tech text-[11.5px] text-[var(--ink-primary)] break-all">
                      {val}
                    </span>
                  </div>
                ))}
            </div>

            {/* JSON Request / Response Sample Payloads extracted from .jca */}
            {(activity.properties.RequestSample || activity.properties.ResponseSample) && (
              <div className="space-y-2">
                {activity.properties.RequestSample && (
                  <div className="space-y-1">
                    <div className="text-[11.5px] font-medium text-[var(--ink-muted)] px-1">
                      Sample Request Payload
                    </div>
                    <pre className="p-3 rounded-[12px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] font-mono-tech text-[10.5px] leading-relaxed overflow-x-auto max-h-44 whitespace-pre-wrap text-[var(--ink-primary)]">
                      {redactText(
                        activity.properties.RequestSample.replace(/&quot;/g, '"'),
                        redactionMode
                      )}
                    </pre>
                  </div>
                )}
                {activity.properties.ResponseSample && (
                  <div className="space-y-1">
                    <div className="text-[11.5px] font-medium text-[var(--ink-muted)] px-1">
                      Sample Response Payload
                    </div>
                    <pre className="p-3 rounded-[12px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] font-mono-tech text-[10.5px] leading-relaxed overflow-x-auto max-h-44 whitespace-pre-wrap text-[var(--ink-primary)]">
                      {redactText(
                        activity.properties.ResponseSample.replace(/&quot;/g, '"'),
                        redactionMode
                      )}
                    </pre>
                  </div>
                )}
              </div>
            )}

            {/* Complete Adapter & JCA Properties Table (Every Detail Included) */}
            {Object.keys(activity.properties).filter(
              (k) => !['RequestSample', 'ResponseSample', 'id', 'name', 'refUri'].includes(k)
            ).length > 0 && (
              <details className="rounded-[12px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] overflow-hidden">
                <summary className="px-3 py-2 text-[11.5px] font-medium text-[var(--ink-secondary)] cursor-pointer hover:bg-[var(--bg-hover)]">
                  All Technical Properties (
                  {
                    Object.keys(activity.properties).filter(
                      (k) => !['RequestSample', 'ResponseSample', 'id', 'name', 'refUri'].includes(k)
                    ).length
                  }
                  )
                </summary>
                <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] max-h-56 overflow-y-auto">
                  {Object.entries(activity.properties)
                    .filter(
                      ([k]) =>
                        !['RequestSample', 'ResponseSample', 'id', 'name', 'refUri'].includes(k)
                    )
                    .map(([k, v]) => (
                      <div key={k} className="grid grid-cols-[118px_1fr] px-3 py-1.5 gap-2 text-[11px]">
                        <span className="font-mono-tech text-[var(--ink-muted)] truncate" title={k}>
                          {k}
                        </span>
                        <span className="font-mono-tech text-[var(--ink-primary)] break-all">
                          {redactText(v, redactionMode)}
                        </span>
                      </div>
                    ))}
                </div>
              </details>
            )}

            {activity.assignments && activity.assignments.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11.5px] font-medium text-[var(--ink-muted)] px-1">
                  Variable Assignments
                </div>
                <div className="rounded-[12px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] divide-y divide-[var(--border-subtle)] overflow-hidden">
                  {activity.assignments.map((a, idx) => (
                    <div key={idx} className="px-3 py-2.5 font-mono-tech text-[11.5px]">
                      <div className="text-[var(--accent-blueprint)] font-medium">{a.variable}</div>
                      <div className="text-[var(--ink-secondary)] mt-0.5 break-all">
                        = {redactText(a.expression, redactionMode)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {diffItem && diffItem.propertyChanges.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11.5px] font-medium text-[var(--diff-modified)] px-1">
                  What Changed
                </div>
                <div className="rounded-[12px] bg-[var(--bg-panel)] border border-[var(--diff-modified-border)] divide-y divide-[var(--border-subtle)] overflow-hidden">
                  {diffItem.propertyChanges.map((pc, idx) => (
                    <div key={idx} className="p-3 space-y-1.5">
                      <div className="text-[11.5px] font-medium text-[var(--ink-primary)]">
                        {pc.key}
                      </div>
                      <div className="font-mono-tech text-[11px] px-2.5 py-1 rounded-[7px] bg-[var(--diff-removed-bg)] text-[var(--diff-removed)] break-all">
                        − {redactText(pc.before ?? '(empty)', redactionMode)}
                      </div>
                      <div className="font-mono-tech text-[11px] px-2.5 py-1 rounded-[7px] bg-[var(--diff-added-bg)] text-[var(--diff-added)] break-all">
                        + {redactText(pc.after ?? '(empty)', redactionMode)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'diff' && (
          <>
            {relatedFindings.length === 0 ? (
              <div className="p-6 rounded-[14px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-center">
                <ShieldCheck size={20} className="mx-auto text-[var(--diff-added)] mb-2" />
                <div className="font-semibold text-[var(--ink-primary)]">Unchanged Step</div>
                <p className="text-[12px] text-[var(--ink-muted)] mt-1">
                  No functional deltas detected under active rules.
                </p>
              </div>
            ) : (
              relatedFindings.map((f) => {
                const st = RISK_STYLES[f.risk];
                return (
                  <div
                    key={f.id}
                    className="rounded-[14px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] p-3.5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-[13px] text-[var(--ink-primary)] leading-snug">
                        {f.title}
                      </span>
                      <span
                        style={{ backgroundColor: st.bg, color: st.text }}
                        className="text-[10.5px] font-medium px-2 py-0.5 rounded-full capitalize shrink-0"
                      >
                        {f.risk}
                      </span>
                    </div>

                    <p className="text-[12px] text-[var(--ink-secondary)] leading-relaxed">
                      {redactText(f.whatChanged, redactionMode)}
                    </p>

                    {(f.previousValue || f.currentValue) && (
                      <div className="space-y-1.5 font-mono-tech text-[11px]">
                        {f.previousValue && (
                          <div className="px-2.5 py-1.5 rounded-[8px] bg-[var(--diff-removed-bg)] text-[var(--diff-removed)] break-all">
                            Before: {redactText(f.previousValue, redactionMode)}
                          </div>
                        )}
                        {f.currentValue && (
                          <div className="px-2.5 py-1.5 rounded-[8px] bg-[var(--diff-added-bg)] text-[var(--diff-added)] break-all">
                            After: {redactText(f.currentValue, redactionMode)}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
                      {f.triggeredRules.map((r) => (
                        <div key={r.code} className="flex items-start gap-1.5 text-[11.5px]">
                          <AlertTriangle
                            size={12}
                            className="mt-0.5 text-[var(--diff-modified)] shrink-0"
                          />
                          <span className="text-[var(--ink-secondary)]">
                            <strong className="font-mono-tech text-[10.5px] text-[var(--ink-primary)]">
                              {r.code}:
                            </strong>{' '}
                            {r.description}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5 text-[12px]">
                      <div className="text-[var(--ink-secondary)]">
                        <strong className="text-[var(--ink-primary)]">Impact:</strong>{' '}
                        {f.functionalImpact}
                      </div>
                      <div className="text-[var(--ink-secondary)]">
                        <strong className="text-[var(--ink-primary)]">Migration:</strong>{' '}
                        {f.migrationConsiderations}
                      </div>
                      <div className="text-[var(--ink-secondary)]">
                        <strong className="text-[var(--ink-primary)]">Validation:</strong>
                        <ul className="mt-1 space-y-1 pl-4 list-disc">
                          {f.recommendedTests.map((t, idx) => (
                            <li key={idx}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}

        {tab === 'source' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 font-mono-tech text-[11px] text-[var(--ink-muted)]">
              <span className="truncate">{activity.evidence.filePath}</span>
              {activity.evidence.startLine && <span>L{activity.evidence.startLine}</span>}
            </div>
            <pre className="p-3.5 rounded-[12px] bg-[var(--bg-panel)] border border-[var(--border-hairline)] font-mono-tech text-[11px] leading-relaxed overflow-x-auto text-[var(--ink-primary)] whitespace-pre">
              {redactText(
                activity.evidence.rawSnippet || '<!-- Source snippet unavailable -->',
                redactionMode
              )}
            </pre>
            <button
              type="button"
              onClick={() =>
                onJumpToSource(activity.evidence.filePath, activity.evidence.startLine)
              }
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-full text-[12.5px] font-medium bg-[var(--ink-primary)] text-[var(--ink-inverse)] hover:opacity-90 transition-opacity cursor-pointer"
            >
              <span>Open Full File Comparison</span>
              <ArrowRight size={13} />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
