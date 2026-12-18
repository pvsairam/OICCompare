import React from 'react';
import { Filter, Sliders, X } from 'lucide-react';
import type {
  ComparisonRulesConfig,
  IgnoredDifferenceRecord,
} from '../../engine/model/canonical';

interface Props {
  open: boolean;
  onClose: () => void;
  rules: ComparisonRulesConfig;
  onChangeRules: (next: ComparisonRulesConfig) => void;
  ignoredDifferences: IgnoredDifferenceRecord[];
}

const RULE_META: { key: keyof ComparisonRulesConfig; label: string; desc: string }[] = [
  {
    key: 'ignoreGeneratedXmlIds',
    label: 'Ignore Generated xml:id & generatedId',
    desc: 'OIC regenerates internal XML ID attributes on every export run without affecting runtime flow.',
  },
  {
    key: 'ignoreTimestamps',
    label: 'Ignore Export & Audit Timestamps',
    desc: 'Normalizes timestamp, createdTime, modifiedTime, and lastUpdatedTime values.',
  },
  {
    key: 'ignoreProcessorNumbers',
    label: 'Normalize Auto-Numbered Processor / App Paths',
    desc: 'Normalizes processor_42 → processor_N, resourcegroup_11 → resourcegroup_N, application_10 → application_N.',
  },
  {
    key: 'ignoreNamespacePrefixes',
    label: 'Normalize Generated Namespace Prefixes',
    desc: 'Normalizes sequential Mapper prefixes (orajs0, nsmpr4, nstrgmpr2) that vary between exports.',
  },
  {
    key: 'ignoreAuditMetadata',
    label: 'Ignore Author / Audit User Fields',
    desc: 'Ignores lastUpdatedBy and createdBy export metadata.',
  },
  {
    key: 'ignoreFormattingWhitespace',
    label: 'Ignore Line-Ending & Trailing Whitespace',
    desc: 'Normalizes CRLF/LF and trailing indentation differences.',
  },
  {
    key: 'ignoreEnvironmentEndpoints',
    label: 'Normalize Environment Hostnames (DEV ↔ PROD)',
    desc: 'Optional: treats differing host domains (e.g. fa-dev vs fa-prod) as expected environment drift rather than functional changes.',
  },
  {
    key: 'detectRenames',
    label: 'Detect Renamed Activities',
    desc: 'Matches activities with changed display names that share scope, kind, and adapter/operation signature.',
  },
  {
    key: 'detectMoves',
    label: 'Detect Moved & Reordered Activities',
    desc: 'Identifies activities relocated across scopes or shifted in execution sequence.',
  },
];

export const ComparisonRulesModal: React.FC<Props> = ({
  open,
  onClose,
  rules,
  onChangeRules,
  ignoredDifferences,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Comparison Rules & Noise Transparency"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
    >
      <div
        style={{ boxShadow: 'var(--shadow-instrument)' }}
        className="w-full max-w-3xl rounded-[20px] bg-[var(--bg-panel)] border border-[var(--border-strong)] flex flex-col max-h-[88vh] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5 font-mono-tech text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--accent-blueprint)]">
              <Sliders size={11} />
              <span>DETERMINISTIC COMPARISON ENGINE RULES</span>
            </div>
            <h2 className="font-display text-[17px] font-bold text-[var(--ink-primary)] mt-0.5">
              Noise Filtering &amp; Ignored Differences Ledger
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison rules"
            className="p-1.5 hover:bg-[var(--bg-hover)] text-[var(--ink-muted)]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          <div className="space-y-2">
            {RULE_META.map((item) => (
              <label
                key={item.key}
                className="flex items-start gap-3 p-2.5 border border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={rules[item.key]}
                  onChange={(e) =>
                    onChangeRules({ ...rules, [item.key]: e.target.checked })
                  }
                  className="mt-1"
                />
                <div>
                  <div className="font-display text-[12.5px] font-semibold text-[var(--ink-primary)]">
                    {item.label}
                  </div>
                  <div className="text-[11.5px] text-[var(--ink-secondary)]">{item.desc}</div>
                </div>
              </label>
            ))}
          </div>

          <div>
            <div className="flex items-center gap-1.5 font-mono-tech text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-2">
              <Filter size={12} />
              <span>
                Transparently Ignored Differences in Current Comparison ({ignoredDifferences.length})
              </span>
            </div>
            {ignoredDifferences.length === 0 ? (
              <div className="p-4 border border-[var(--border-hairline)] text-[12px] text-[var(--ink-muted)]">
                No differences are currently being filtered by normalization rules.
              </div>
            ) : (
              <div className="border border-[var(--border-hairline)] divide-y divide-[var(--border-subtle)] max-h-56 overflow-y-auto">
                {ignoredDifferences.map((ig) => (
                  <div key={ig.id} className="p-3 text-[11.5px] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tech font-semibold text-[var(--ink-primary)]">
                        {ig.ruleLabel} ({ig.occurrences}×)
                      </span>
                      <span className="font-mono-tech text-[10px] text-[var(--ink-muted)] truncate">
                        {ig.filePath}
                      </span>
                    </div>
                    <div className="text-[var(--ink-secondary)]">{ig.explanation}</div>
                    {(ig.sampleBefore || ig.sampleAfter) && (
                      <div className="font-mono-tech text-[10px] text-[var(--ink-muted)]">
                        Sample: <code>{ig.sampleBefore || '-'}</code> →{' '}
                        <code>{ig.sampleAfter || '-'}</code>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
