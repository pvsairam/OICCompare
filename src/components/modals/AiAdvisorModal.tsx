import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckSquare, Cpu, ShieldCheck, X } from 'lucide-react';
import type { ArchiveComparisonResult } from '../../engine/model/canonical';
import {
  buildSanitizedAiPayload,
  requestAiReleaseNarrative,
} from '../../engine/ai/aiAdvisor';
import type { RedactionMode } from '../../engine/security/archiveGuard';

interface Props {
  open: boolean;
  onClose: () => void;
  comparison: ArchiveComparisonResult | null;
  redactionMode: RedactionMode;
}

export const AiAdvisorModal: React.FC<Props> = ({
  open,
  onClose,
  comparison,
  redactionMode,
}) => {
  const [endpointUrl, setEndpointUrl] = useState('https://api.openai.com/v1/chat/completions');
  const [model, setModel] = useState('gpt-4o-mini');
  const [apiKey, setApiKey] = useState('');
  const [focus, setFocus] = useState<'executive-brief' | 'release-notes' | 'regression-plan'>(
    'executive-brief'
  );
  const [consented, setConsented] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [narrative, setNarrative] = useState<string | null>(null);

  const sanitizedPayload = useMemo(
    () => (comparison ? buildSanitizedAiPayload(comparison, redactionMode) : null),
    [comparison, redactionMode]
  );

  if (!open || !comparison || !sanitizedPayload) return null;

  const handleGenerate = async () => {
    setError(null);
    setLoading(true);
    try {
      const text = await requestAiReleaseNarrative(
        { endpointUrl, apiKey, model },
        sanitizedPayload,
        focus
      );
      setNarrative(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Optional AI Evidence Summarizer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
    >
      <div
        style={{ boxShadow: 'var(--shadow-instrument)' }}
        className="w-full max-w-2xl rounded-[20px] bg-[var(--bg-panel)] border border-[var(--border-strong)] flex flex-col max-h-[90vh] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5 font-mono-tech text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--accent-blueprint)]">
              <Cpu size={11} />
              <span>OPTIONAL · EXPLICIT CONSENT · SANITIZED EVIDENCE ONLY</span>
            </div>
            <h2 className="font-display text-[17px] font-bold text-[var(--ink-primary)] mt-0.5">
              AI Release &amp; Impact Narrative Enhancer
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI modal"
            className="p-1.5 hover:bg-[var(--bg-hover)] text-[var(--ink-muted)]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-[12px]">
          <div className="p-3 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-start gap-2 text-[11.5px] text-[var(--ink-secondary)]">
            <ShieldCheck size={15} className="text-[var(--diff-added)] shrink-0 mt-0.5" />
            <span>
              OIC Compare operates 100% without AI. This optional tool sends{' '}
              <strong>only the redacted deterministic findings JSON shown below</strong>: never
              your raw `.iar`/`.car` archive or XML source files.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-mono-tech text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                OpenAI-Compatible Endpoint URL
              </label>
              <input
                type="url"
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-tech text-[11px]"
              />
            </div>
            <div>
              <label className="block font-mono-tech text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Model Identifier
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-tech text-[11px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-mono-tech text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                User API Key (Memory-Only)
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-…"
                className="w-full px-2.5 py-1.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-tech text-[11px]"
              />
            </div>
            <div>
              <label className="block font-mono-tech text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Deliverable Focus
              </label>
              <select
                value={focus}
                onChange={(e) => setFocus(e.target.value as typeof focus)}
                className="w-full px-2.5 py-1.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-tech text-[11px]"
              >
                <option value="executive-brief">Executive Risk &amp; Impact Brief</option>
                <option value="release-notes">Technical Release Notes</option>
                <option value="regression-plan">Regression QA Test Plan</option>
              </select>
            </div>
          </div>

          <div>
            <div className="font-mono-tech text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Exact Outgoing Payload Preview (Redacted)
            </div>
            <pre className="p-2.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-tech text-[10.5px] max-h-36 overflow-auto whitespace-pre-wrap">
              {JSON.stringify(sanitizedPayload, null, 2)}
            </pre>
          </div>

          <label className="flex items-start gap-2 cursor-pointer text-[11.5px]">
            <input
              type="checkbox"
              checked={consented}
              onChange={(e) => setConsented(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I have reviewed the redacted payload above and explicitly consent to transmitting this
              summary to the configured external endpoint.
            </span>
          </label>

          {error && (
            <div className="p-2.5 bg-[var(--diff-removed-bg)] border border-[var(--diff-removed-border)] text-[var(--diff-removed)] flex items-center gap-2 text-[11.5px]">
              <AlertCircle size={13} />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            disabled={!consented || !apiKey.trim() || loading}
            onClick={handleGenerate}
            className="flex items-center gap-1.5 px-4 py-2 font-mono-tech text-[11.5px] font-semibold bg-[var(--ink-primary)] text-[var(--ink-inverse)] disabled:opacity-40"
          >
            <CheckSquare size={13} />
            <span>{loading ? 'Generating AI Interpretation…' : 'Generate AI Interpretation'}</span>
          </button>

          {narrative && (
            <div className="border border-[var(--accent-blueprint)] bg-[var(--accent-blueprint-soft)] p-4 space-y-2">
              <div className="font-mono-tech text-[10px] font-bold uppercase tracking-wider text-[var(--accent-blueprint)]">
                AI-GENERATED INTERPRETATION (DERIVED FROM VERIFIED DETERMINISTIC EVIDENCE)
              </div>
              <div className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--ink-primary)]">
                {narrative}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
