import React, { useState } from 'react';
import { Cloud, Download, Lock, RefreshCw, ShieldAlert, X } from 'lucide-react';
import {
  exportOicIntegrationArchive,
  exportOicProjectArchive,
  listOicIntegrations,
  listOicProjects,
  type OicEnvironmentConfig,
  type OicRemoteIntegrationSummary,
  type OicRemoteProjectSummary,
} from '../../engine/oracle/oicClient';

interface Props {
  open: boolean;
  onClose: () => void;
  onLoadedArchive: (slot: 'before' | 'after', bytes: Uint8Array, filename: string) => void;
}

export const OracleConnectModal: React.FC<Props> = ({
  open,
  onClose,
  onLoadedArchive,
}) => {
  const [label, setLabel] = useState('DEV');
  const [baseUrl, setBaseUrl] = useState('https://design.integration.region.ocp.oraclecloud.com');
  const [integrationInstance, setIntegrationInstance] = useState('');
  const [bearerToken, setBearerToken] = useState('');
  const [corsProxyPrefix, setCorsProxyPrefix] = useState('');
  const [targetSlot, setTargetSlot] = useState<'before' | 'after'>('after');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [integrations, setIntegrations] = useState<OicRemoteIntegrationSummary[]>([]);
  const [projects, setProjects] = useState<OicRemoteProjectSummary[]>([]);

  if (!open) return null;

  const cfg: OicEnvironmentConfig = {
    label,
    baseUrl,
    integrationInstance,
    bearerToken,
    corsProxyPrefix: corsProxyPrefix || undefined,
  };

  const handleFetchCatalog = async () => {
    setError(null);
    setLoading(true);
    try {
      const [ints, projs] = await Promise.all([
        listOicIntegrations(cfg),
        listOicProjects(cfg).catch(() => []),
      ]);
      setIntegrations(ints);
      setProjects(projs);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleExportInt = async (id: string) => {
    setError(null);
    setLoading(true);
    try {
      const { bytes, filename } = await exportOicIntegrationArchive(cfg, id);
      onLoadedArchive(targetSlot, bytes, filename);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleExportProject = async (id: string) => {
    setError(null);
    setLoading(true);
    try {
      const { bytes, filename } = await exportOicProjectArchive(cfg, id);
      onLoadedArchive(targetSlot, bytes, filename);
      onClose();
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
      aria-label="Oracle Integration Cloud Gen3 Read-Only Connector"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
    >
      <div
        style={{ boxShadow: 'var(--shadow-instrument)' }}
        className="w-full max-w-2xl rounded-[20px] bg-[var(--bg-panel)] border border-[var(--border-strong)] flex flex-col max-h-[90vh] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5 font-mono-tech text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--diff-added)]">
              <Lock size={11} />
              <span>STRICTLY READ-ONLY · MEMORY-ONLY OAUTH TOKEN</span>
            </div>
            <h2 className="font-display text-[17px] font-bold text-[var(--ink-primary)] mt-0.5">
              Oracle Integration Cloud Gen3 Connector
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Oracle connector"
            className="p-1.5 hover:bg-[var(--bg-hover)] text-[var(--ink-muted)]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-[12px]">
          <div className="p-3 border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[11.5px] text-[var(--ink-secondary)]">
            Uses official Oracle Integration 3 REST APIs (<code>/ic/api/integration/v1/integrations</code> &amp;{' '}
            <code>/projects</code>) strictly for read-only metadata listing and archive export. No
            write, deploy, activate, or delete calls exist in OIC Compare. Tokens remain in memory only.
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-mono-tech text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Environment Label
              </label>
              <select
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-tech text-[11.5px]"
              >
                <option value="DEV">DEV</option>
                <option value="TEST">TEST</option>
                <option value="UAT">UAT</option>
                <option value="PROD">PROD</option>
              </select>
            </div>
            <div>
              <label className="block font-mono-tech text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Load Into Slot
              </label>
              <select
                value={targetSlot}
                onChange={(e) => setTargetSlot(e.target.value as 'before' | 'after')}
                className="w-full px-2.5 py-1.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-tech text-[11.5px]"
              >
                <option value="before">Original (Left / Baseline)</option>
                <option value="after">Updated (Right / Target)</option>
              </select>
            </div>
            <div>
              <label className="block font-mono-tech text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Service Instance
              </label>
              <input
                type="text"
                value={integrationInstance}
                onChange={(e) => setIntegrationInstance(e.target.value)}
                placeholder="my-oic-inst"
                className="w-full px-2.5 py-1.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-tech text-[11.5px]"
              />
            </div>
          </div>

          <div>
            <label className="block font-mono-tech text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              OIC Design-Time Base URL
            </label>
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-tech text-[11.5px]"
            />
          </div>

          <div>
            <label className="block font-mono-tech text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              OAuth 2.0 Bearer Token (Memory-Only, Never Stored)
            </label>
            <input
              type="password"
              value={bearerToken}
              onChange={(e) => setBearerToken(e.target.value)}
              placeholder="Paste OCI IAM / IDCS OAuth 2.0 access token…"
              className="w-full px-2.5 py-1.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-tech text-[11.5px]"
            />
          </div>

          <div>
            <label className="block font-mono-tech text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Optional Internal CORS Proxy Prefix
            </label>
            <input
              type="text"
              value={corsProxyPrefix}
              onChange={(e) => setCorsProxyPrefix(e.target.value)}
              placeholder="Leave blank for direct fetch, or enter internal corporate proxy URL"
              className="w-full px-2.5 py-1.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-tech text-[11.5px]"
            />
          </div>

          {error && (
            <div className="p-3 border border-[var(--diff-removed-border)] bg-[var(--diff-removed-bg)] text-[var(--diff-removed)] flex items-start gap-2 text-[11.5px]">
              <ShieldAlert size={14} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            disabled={loading || !baseUrl || !bearerToken}
            onClick={handleFetchCatalog}
            className="flex items-center gap-1.5 px-4 py-2 font-mono-tech text-[11.5px] font-semibold bg-[var(--ink-primary)] text-[var(--ink-inverse)] hover:opacity-90 disabled:opacity-40"
          >
            {loading ? <RefreshCw size={13} className="animate-spin" /> : <Cloud size={13} />}
            <span>{loading ? 'Connecting…' : 'List Integrations & Gen3 Projects'}</span>
          </button>

          {projects.length > 0 && (
            <div className="space-y-1.5 pt-2">
              <div className="font-mono-tech text-[10px] font-semibold uppercase text-[var(--ink-muted)]">
                Gen3 Projects ({projects.length})
              </div>
              <div className="border border-[var(--border-hairline)] divide-y divide-[var(--border-subtle)] max-h-40 overflow-y-auto">
                {projects.map((p) => (
                  <div key={p.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono-tech text-[11.5px] font-semibold truncate">{p.name}</div>
                      <div className="font-mono-tech text-[10px] text-[var(--ink-muted)]">{p.code}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleExportProject(p.id)}
                      className="flex items-center gap-1 px-2 py-1 font-mono-tech text-[10.5px] border border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                    >
                      <Download size={11} /> Export .car
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {integrations.length > 0 && (
            <div className="space-y-1.5 pt-2">
              <div className="font-mono-tech text-[10px] font-semibold uppercase text-[var(--ink-muted)]">
                Integrations ({integrations.length})
              </div>
              <div className="border border-[var(--border-hairline)] divide-y divide-[var(--border-subtle)] max-h-48 overflow-y-auto">
                {integrations.map((it) => (
                  <div key={it.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono-tech text-[11.5px] font-semibold truncate">{it.name}</div>
                      <div className="font-mono-tech text-[10px] text-[var(--ink-muted)]">
                        {it.code} · v{it.version} · {it.status}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleExportInt(it.id)}
                      className="flex items-center gap-1 px-2 py-1 font-mono-tech text-[10.5px] border border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                    >
                      <Download size={11} /> Export .iar
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
