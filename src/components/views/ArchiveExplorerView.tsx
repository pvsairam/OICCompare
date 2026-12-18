import React, { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Code2,
  Database,
  FileArchive,
  FileCode2,
  KeyRound,
  Plug,
  ShieldAlert,
  Tag,
  Variable,
} from 'lucide-react';
import type { CanonicalIntegration, ParsedArchive } from '../../engine/model/canonical';
import { redactText, type RedactionMode } from '../../engine/security/archiveGuard';

interface Props {
  archive: ParsedArchive;
  integration?: CanonicalIntegration;
  redactionMode: RedactionMode;
}

type ExplorerTab =
  | 'overview'
  | 'connections'
  | 'lookups'
  | 'schemas'
  | 'libraries'
  | 'files'
  | 'security';

export const ArchiveExplorerView: React.FC<Props> = ({
  archive,
  integration,
  redactionMode,
}) => {
  const [tab, setTab] = useState<ExplorerTab>('overview');
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(
    archive.entries[0]?.path ?? null
  );

  const selectedEntry = archive.entries.find((e) => e.path === selectedFilePath);

  return (
    <div className="flex flex-col h-full w-full bg-[var(--bg-canvas)] overflow-hidden">
      {/* Sub-Navigation Bar */}
      <div className="px-4 bg-[var(--bg-panel)] border-b border-[var(--border-hairline)] flex items-center gap-1 overflow-x-auto">
        {(
          [
            { id: 'overview', label: 'Metadata & Tracking', icon: Tag },
            { id: 'connections', label: `Connections (${archive.connections.length})`, icon: Plug },
            { id: 'lookups', label: `Lookups / DVM (${archive.lookups.length})`, icon: Database },
            { id: 'schemas', label: `Schemas (${integration?.schemas.length ?? 0})`, icon: FileCode2 },
            { id: 'libraries', label: `JS Libraries (${archive.libraries.length})`, icon: Code2 },
            { id: 'files', label: `Archive Manifest (${archive.entries.length})`, icon: FileArchive },
            {
              id: 'security',
              label: `Sensitive Scan (${archive.sensitiveFindings.length})`,
              icon: ShieldAlert,
            },
          ] as { id: ExplorerTab; label: string; icon: React.FC<{ size?: number }> }[]
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-3 py-2.5 font-mono-tech text-[11px] font-medium border-b-2 whitespace-nowrap transition-colors ${
                active
                  ? 'border-[var(--accent-signal)] text-[var(--ink-primary)]'
                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Icon size={12} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Explorer Content */}
      <div className="flex-1 overflow-y-auto p-6">
        {tab === 'overview' && (
          <div className="max-w-5xl space-y-6">
            {/* Archive Identity Strip */}
            <section className="bg-[var(--bg-panel)] border border-[var(--border-hairline)] p-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
                <div>
                  <span className="font-mono-tech text-[10px] font-semibold uppercase tracking-[0.08em] px-2 py-0.5 bg-[var(--accent-blueprint-soft)] text-[var(--accent-blueprint)]">
                    {archive.format} ARCHIVE
                  </span>
                  <h2 className="font-display text-[20px] font-bold text-[var(--ink-primary)] mt-1.5">
                    {integration?.name || archive.projectMetadata?.name || archive.filename}
                  </h2>
                  {integration?.description && (
                    <p className="text-[13px] text-[var(--ink-secondary)] mt-1 max-w-3xl">
                      {integration.description}
                    </p>
                  )}
                </div>
                <div className="font-mono-tech text-[11px] text-right text-[var(--ink-muted)] space-y-0.5">
                  <div>Version: {integration?.version || archive.projectMetadata?.version || 'N/A'}</div>
                  <div>Pattern: {integration?.pattern || 'Project Bundle'}</div>
                  <div>Parsed in {archive.parseDurationMs} ms locally</div>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4 font-mono-tech">
                <div>
                  <div className="text-[10px] uppercase text-[var(--ink-muted)]">Archive SHA-256</div>
                  <div className="text-[11px] text-[var(--ink-primary)] truncate mt-0.5" title={archive.sha256}>
                    {archive.sha256.slice(0, 18)}…
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[var(--ink-muted)]">Activities</div>
                  <div className="text-[16px] font-bold text-[var(--ink-primary)]">
                    {integration?.flatActivities.length ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[var(--ink-muted)]">XSLT Mappings</div>
                  <div className="text-[16px] font-bold text-[var(--ink-primary)]">
                    {integration?.mappings.length ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[var(--ink-muted)]">Unsupported Files</div>
                  <div
                    className={`text-[16px] font-bold ${
                      archive.unsupportedEntries.length > 0
                        ? 'text-[var(--diff-fault)]'
                        : 'text-[var(--diff-added)]'
                    }`}
                  >
                    {archive.unsupportedEntries.length}
                  </div>
                </div>
              </div>
            </section>

            {/* Business Identifiers & Variables */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <section className="bg-[var(--bg-panel)] border border-[var(--border-hairline)]">
                <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center gap-1.5 font-mono-tech text-[11px] font-semibold uppercase tracking-wider">
                  <KeyRound size={12} className="text-[var(--accent-blueprint)]" />
                  <span>Business Identifiers ({integration?.businessIdentifiers.length ?? 0})</span>
                </div>
                <div className="divide-y divide-[var(--border-subtle)]">
                  {(integration?.businessIdentifiers ?? []).map((bi, i) => (
                    <div key={i} className="px-4 py-2.5 text-[12px]">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-tech font-semibold text-[var(--ink-primary)]">
                          {bi.name}
                        </span>
                        {bi.primary && (
                          <span className="font-mono-tech text-[9px] px-1.5 py-0.5 bg-[var(--accent-signal-soft)] text-[var(--accent-signal)] uppercase font-semibold">
                            PRIMARY
                          </span>
                        )}
                      </div>
                      {bi.expression && (
                        <div className="font-mono-tech text-[10.5px] text-[var(--ink-muted)] mt-0.5 break-all">
                          {bi.expression}
                        </div>
                      )}
                    </div>
                  ))}
                  {(integration?.businessIdentifiers.length ?? 0) === 0 && (
                    <div className="p-4 text-[12px] text-[var(--ink-muted)]">
                      No tracking business identifiers declared in this integration.
                    </div>
                  )}
                </div>
              </section>

              <section className="bg-[var(--bg-panel)] border border-[var(--border-hairline)]">
                <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center gap-1.5 font-mono-tech text-[11px] font-semibold uppercase tracking-wider">
                  <Variable size={12} className="text-[var(--accent-blueprint)]" />
                  <span>Integration Variables ({integration?.variables.length ?? 0})</span>
                </div>
                <div className="divide-y divide-[var(--border-subtle)]">
                  {(integration?.variables ?? []).map((v, i) => (
                    <div key={i} className="px-4 py-2.5 flex items-center justify-between gap-2 text-[12px]">
                      <div>
                        <span className="font-mono-tech font-semibold text-[var(--ink-primary)]">
                          ${v.name}
                        </span>
                        <span className="ml-2 font-mono-tech text-[10px] text-[var(--ink-muted)]">
                          {v.dataType} · {v.scope}
                        </span>
                      </div>
                      {v.initialValue && (
                        <span className="font-mono-tech text-[10.5px] text-[var(--ink-secondary)]">
                          init: {v.initialValue}
                        </span>
                      )}
                    </div>
                  ))}
                  {(integration?.variables.length ?? 0) === 0 && (
                    <div className="p-4 text-[12px] text-[var(--ink-muted)]">
                      No explicit global variables declared.
                    </div>
                  )}
                </div>
              </section>
            </div>

            {/* All Integration Project Attributes (ics_project_attributes.properties) */}
            {integration && Object.keys(integration.metadataProperties).length > 0 && (
              <section className="bg-[var(--bg-panel)] border border-[var(--border-hairline)] rounded-[14px] overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-mono-tech text-[11px] font-semibold uppercase tracking-wider">
                  Integration Project Attributes ({Object.keys(integration.metadataProperties).length})
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-x-6 p-4">
                  {Object.entries(integration.metadataProperties).map(([k, v]) => (
                    <div
                      key={k}
                      className="flex items-center justify-between gap-3 py-1.5 border-b border-[var(--border-subtle)] text-[11.5px]"
                    >
                      <span className="font-mono-tech text-[var(--ink-muted)]">{k}</span>
                      <span className="font-mono-tech text-[var(--ink-primary)] text-right break-all">
                        {redactText(v, redactionMode)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Schedule Definition (if scheduled orchestration) */}
            {integration?.schedule && (
              <section className="bg-[var(--bg-panel)] border border-[var(--border-hairline)] p-4">
                <div className="flex items-center gap-1.5 font-mono-tech text-[11px] font-semibold uppercase tracking-wider mb-2">
                  <Calendar size={12} className="text-[var(--accent-blueprint)]" />
                  <span>Schedule Definition</span>
                </div>
                <div className="font-mono-tech text-[11.5px] text-[var(--ink-secondary)] space-y-1">
                  <div>Frequency: {integration.schedule.frequency || 'Custom iCal'}</div>
                  {integration.schedule.icalExpression && (
                    <div>iCal: {integration.schedule.icalExpression}</div>
                  )}
                  {integration.schedule.timezone && (
                    <div>Timezone: {integration.schedule.timezone}</div>
                  )}
                </div>
              </section>
            )}
          </div>
        )}

        {tab === 'connections' && (
          <div className="max-w-5xl space-y-3">
            {archive.connections.map((c) => (
              <div
                key={c.id}
                className="bg-[var(--bg-panel)] border border-[var(--border-hairline)] p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-display font-bold text-[14px] text-[var(--ink-primary)]">
                      {c.name}{' '}
                      <span className="font-mono-tech text-[11px] font-normal text-[var(--ink-muted)]">
                        ({c.id})
                      </span>
                    </div>
                    <div className="font-mono-tech text-[11px] text-[var(--ink-secondary)]">
                      {c.adapterType} · Role: {c.role} · Security: {c.securityPolicy || 'Standard'}
                    </div>
                  </div>
                  <span className="font-mono-tech text-[10px] text-[var(--ink-muted)]">
                    {c.sourceFile}
                  </span>
                </div>
                {c.endpointUrl && (
                  <div className="font-mono-tech text-[11.5px] px-2.5 py-1.5 bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--accent-blueprint)] break-all">
                    {redactText(c.endpointUrl, redactionMode)}
                  </div>
                )}
                {Object.keys(c.properties).length > 0 && (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2 pt-1">
                    {Object.entries(c.properties).map(([k, v]) => (
                      <div key={k} className="font-mono-tech text-[10.5px]">
                        <span className="text-[var(--ink-muted)]">{k}: </span>
                        <span className="text-[var(--ink-primary)] break-all">
                          {redactText(v, redactionMode)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {archive.connections.length === 0 && (
              <div className="p-8 text-center text-[12px] text-[var(--ink-muted)] bg-[var(--bg-panel)] border border-[var(--border-hairline)]">
                No standalone connection definitions bundled in this archive.
              </div>
            )}
          </div>
        )}

        {tab === 'lookups' && (
          <div className="max-w-5xl space-y-5">
            {archive.lookups.map((dvm) => (
              <div
                key={dvm.name}
                className="bg-[var(--bg-panel)] border border-[var(--border-hairline)] overflow-hidden"
              >
                <div className="px-4 py-2.5 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] flex items-center justify-between">
                  <div>
                    <div className="font-display font-bold text-[13.5px]">{dvm.name}</div>
                    {dvm.description && (
                      <div className="text-[11.5px] text-[var(--ink-secondary)]">
                        {dvm.description}
                      </div>
                    )}
                  </div>
                  <span className="font-mono-tech text-[10.5px] text-[var(--ink-muted)]">
                    {dvm.rows.length} rows
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse font-mono-tech text-[11.5px]">
                    <thead>
                      <tr className="bg-[var(--bg-rail)] border-b border-[var(--border-hairline)]">
                        {dvm.columns.map((col) => (
                          <th key={col} className="px-3 py-2 font-semibold text-[var(--ink-secondary)]">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {dvm.rows.map((row, idx) => (
                        <tr key={idx}>
                          {dvm.columns.map((col) => (
                            <td key={col} className="px-3 py-1.5 text-[var(--ink-primary)]">
                              {row[col] ?? ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'schemas' && (
          <div className="max-w-5xl space-y-3">
            {(integration?.schemas ?? []).map((sc) => (
              <div
                key={sc.filePath}
                className="bg-[var(--bg-panel)] border border-[var(--border-hairline)] p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tech text-[10px] font-bold px-1.5 py-0.5 bg-[var(--bg-rail)] text-[var(--ink-primary)]">
                      {sc.kind}
                    </span>
                    <span className="font-mono-tech text-[12.5px] font-semibold">{sc.name}</span>
                  </div>
                  <span className="font-mono-tech text-[10px] text-[var(--ink-muted)]">
                    {sc.targetNamespace || sc.filePath}
                  </span>
                </div>
                {sc.operations.length > 0 && (
                  <div className="font-mono-tech text-[11px]">
                    <span className="text-[var(--ink-muted)]">Operations: </span>
                    {sc.operations.join(', ')}
                  </div>
                )}
                {sc.elements.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {sc.elements.map((el) => (
                      <span
                        key={el}
                        className="font-mono-tech text-[10.5px] px-2 py-0.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
                      >
                        {el}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'libraries' && (
          <div className="max-w-5xl space-y-3">
            <div className="p-3 border border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-mono-tech text-[11px] text-[var(--ink-secondary)]">
              Security notice: JavaScript libraries are parsed statically for exported function
              signatures and are NEVER executed in the browser.
            </div>
            {archive.libraries.map((lib) => (
              <div
                key={lib.filePath}
                className="bg-[var(--bg-panel)] border border-[var(--border-hairline)] p-4 space-y-2"
              >
                <div className="font-mono-tech text-[13px] font-semibold">{lib.name}</div>
                <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)]">
                  {lib.functions.map((fn, i) => (
                    <div key={i} className="px-3 py-1.5 font-mono-tech text-[11.5px] flex justify-between">
                      <span>
                        <span className="text-[var(--accent-blueprint)] font-semibold">
                          {fn.name}
                        </span>
                        ({fn.params.join(', ')})
                      </span>
                      {fn.lineNumber && (
                        <span className="text-[var(--ink-muted)]">L{fn.lineNumber}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'files' && (
          <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-4 h-[68vh]">
            <div className="bg-[var(--bg-panel)] border border-[var(--border-hairline)] overflow-y-auto divide-y divide-[var(--border-subtle)]">
              {archive.entries.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  onClick={() => setSelectedFilePath(entry.path)}
                  className={`w-full text-left px-3 py-2 font-mono-tech text-[11px] ${
                    selectedFilePath === entry.path
                      ? 'bg-[var(--accent-blueprint-soft)] text-[var(--accent-blueprint)]'
                      : 'hover:bg-[var(--bg-hover)] text-[var(--ink-primary)]'
                  }`}
                >
                  <div className="truncate font-medium">{entry.path}</div>
                  <div className="text-[9.5px] text-[var(--ink-muted)] flex justify-between mt-0.5">
                    <span>
                      {entry.category} · {entry.parseStatus}
                    </span>
                    <span>{(entry.byteSize / 1024).toFixed(1)} KB</span>
                  </div>
                </button>
              ))}
            </div>
            <div className="bg-[var(--bg-panel)] border border-[var(--border-hairline)] flex flex-col overflow-hidden">
              {selectedEntry ? (
                <>
                  <div className="px-3 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] font-mono-tech text-[11px] flex justify-between gap-2">
                    <span className="truncate font-semibold">{selectedEntry.path}</span>
                    <span className="text-[var(--ink-muted)] shrink-0">
                      SHA-256: {selectedEntry.sha256.slice(0, 14)}…
                    </span>
                  </div>
                  <pre className="flex-1 overflow-auto p-3 font-mono-tech text-[11px] leading-relaxed whitespace-pre text-[var(--ink-primary)]">
                    {selectedEntry.isText && selectedEntry.textContent
                      ? redactText(selectedEntry.textContent, redactionMode)
                      : selectedEntry.notes || 'Binary artifact (not displayed as text).'}
                  </pre>
                </>
              ) : null}
            </div>
          </div>
        )}

        {tab === 'security' && (
          <div className="max-w-5xl space-y-3">
            <div className="p-3 bg-[var(--bg-panel)] border border-[var(--border-hairline)] text-[12px] text-[var(--ink-secondary)]">
              Local static scanner inspects archive text for credentials, OAuth tokens, private keys,
              JDBC URLs, external endpoints, email addresses, and embedded SQL statements. Enable
              <strong> Report Redaction</strong> in the header or Report Builder to mask these
              values automatically.
            </div>
            <div className="bg-[var(--bg-panel)] border border-[var(--border-hairline)] divide-y divide-[var(--border-subtle)]">
              {archive.sensitiveFindings.map((sf) => (
                <div key={sf.id} className="px-4 py-2.5 flex items-center justify-between gap-4 text-[12px]">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <AlertTriangle
                        size={12}
                        className={
                          sf.severity === 'high'
                            ? 'text-[var(--diff-removed)]'
                            : 'text-[var(--diff-modified)]'
                        }
                      />
                      <span className="font-mono-tech font-semibold text-[var(--ink-primary)]">
                        {sf.fieldHint}
                      </span>
                      <span className="font-mono-tech text-[10px] uppercase text-[var(--ink-muted)]">
                        ({sf.kind})
                      </span>
                    </div>
                    <div className="font-mono-tech text-[10.5px] text-[var(--ink-muted)] truncate mt-0.5">
                      {sf.filePath}
                      {sf.lineNumber ? `:L${sf.lineNumber}` : ''}
                    </div>
                  </div>
                  <code className="font-mono-tech text-[11px] px-2 py-0.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] shrink-0">
                    {sf.maskedPreview}
                  </code>
                </div>
              ))}
              {archive.sensitiveFindings.length === 0 && (
                <div className="p-6 text-center text-[12px] text-[var(--ink-muted)]">
                  No sensitive credentials or endpoints detected in archive text entries.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
