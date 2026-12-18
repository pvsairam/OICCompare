/**
 * Oracle Integration Cloud Gen3 Read-Only REST API Connector
 * Architecturally isolated from local archive parsing & diffing.
 * Strictly READ-ONLY: zero PUT, PATCH, DELETE, activate, deactivate, or deploy operations.
 *
 * Official Oracle Gen3 REST API Reference:
 * https://docs.oracle.com/en/cloud/paas/integration-cloud/rest-api/
 */

export interface OicEnvironmentConfig {
  label: string; // e.g. DEV, TEST, PROD
  baseUrl: string; // e.g. https://design.integration.us-ashburn-1.ocp.oraclecloud.com
  integrationInstance: string; // OIC Gen3 service instance name
  bearerToken: string; // OAuth 2.0 access token (kept in memory only, never persisted)
  corsProxyPrefix?: string; // Optional user-controlled internal corporate proxy URL
}

export interface OicRemoteIntegrationSummary {
  id: string; // CODE|VERSION
  code: string;
  name: string;
  version: string;
  status: string;
  pattern?: string;
  lastUpdated?: string;
}

export interface OicRemoteProjectSummary {
  id: string;
  code: string;
  name: string;
  description?: string;
  lastUpdated?: string;
}

function buildUrl(cfg: OicEnvironmentConfig, path: string, extraParams: Record<string, string> = {}): string {
  const cleanBase = cfg.baseUrl.replace(/\/+$/, '');
  const params = new URLSearchParams({
    ...(cfg.integrationInstance ? { integrationInstance: cfg.integrationInstance } : {}),
    ...extraParams,
  });
  const qs = params.toString();
  const target = `${cleanBase}${path}${qs ? `?${qs}` : ''}`;
  if (cfg.corsProxyPrefix) {
    return `${cfg.corsProxyPrefix.replace(/\/+$/, '')}/${encodeURIComponent(target)}`;
  }
  return target;
}

function authHeaders(cfg: OicEnvironmentConfig, accept = 'application/json'): HeadersInit {
  return {
    Authorization: `Bearer ${cfg.bearerToken.trim()}`,
    Accept: accept,
  };
}

async function fetchOic(url: string, init: RequestInit): Promise<Response> {
  try {
    const res = await fetch(url, init);
    if (!res.ok) {
      throw new Error(`Oracle OIC API returned HTTP ${res.status} (${res.statusText}).`);
    }
    return res;
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error(
        `Network or browser CORS block contacting Oracle OIC endpoint. Configure an authorized internal CORS proxy or export the .iar/.car archive from OIC and drop it locally.`
      );
    }
    throw err;
  }
}

/**
 * Lists integrations in an OIC Gen3 environment (Read-Only GET).
 */
export async function listOicIntegrations(
  cfg: OicEnvironmentConfig,
  limit = 50
): Promise<OicRemoteIntegrationSummary[]> {
  const url = buildUrl(cfg, '/ic/api/integration/v1/integrations', { limit: String(limit) });
  const res = await fetchOic(url, { method: 'GET', headers: authHeaders(cfg) });
  const data = (await res.json()) as { items?: Record<string, unknown>[] };
  return (data.items ?? []).map((it) => ({
    id: String(it.id || `${it.code}|${it.version}`),
    code: String(it.code || ''),
    name: String(it.name || it.code || ''),
    version: String(it.version || '01.00.0000'),
    status: String(it.status || 'UNKNOWN'),
    pattern: it.pattern ? String(it.pattern) : undefined,
    lastUpdated: it.lastUpdated ? String(it.lastUpdated) : undefined,
  }));
}

/**
 * Exports a single Integration Archive (.iar) as raw bytes (Read-Only GET).
 */
export async function exportOicIntegrationArchive(
  cfg: OicEnvironmentConfig,
  integrationId: string
): Promise<{ filename: string; bytes: Uint8Array }> {
  const encodedId = encodeURIComponent(integrationId);
  const url = buildUrl(cfg, `/ic/api/integration/v1/integrations/${encodedId}/archive`);
  const res = await fetchOic(url, {
    method: 'GET',
    headers: authHeaders(cfg, 'application/octet-stream'),
  });
  const buf = await res.arrayBuffer();
  const safeName = integrationId.replace(/\|/g, '_').replace(/[^a-zA-Z0-9._-]/g, '_');
  return {
    filename: `${safeName}_${cfg.label || 'LIVE'}.iar`,
    bytes: new Uint8Array(buf),
  };
}

/**
 * Lists OIC Gen3 Projects (Read-Only GET).
 */
export async function listOicProjects(cfg: OicEnvironmentConfig): Promise<OicRemoteProjectSummary[]> {
  const url = buildUrl(cfg, '/ic/api/integration/v1/projects');
  const res = await fetchOic(url, { method: 'GET', headers: authHeaders(cfg) });
  const data = (await res.json()) as { items?: Record<string, unknown>[] };
  return (data.items ?? []).map((it) => ({
    id: String(it.id || it.code || ''),
    code: String(it.code || it.id || ''),
    name: String(it.name || it.code || ''),
    description: it.description ? String(it.description) : undefined,
    lastUpdated: it.lastUpdated ? String(it.lastUpdated) : undefined,
  }));
}

/**
 * Exports an OIC Gen3 Project Archive (.car) as raw bytes.
 * Note: Oracle's documented Gen3 project export endpoint uses POST solely to stream the read-only export artifact.
 */
export async function exportOicProjectArchive(
  cfg: OicEnvironmentConfig,
  projectId: string
): Promise<{ filename: string; bytes: Uint8Array }> {
  const encodedId = encodeURIComponent(projectId);
  const url = buildUrl(cfg, `/ic/api/integration/v1/projects/${encodedId}/archive`);
  const res = await fetchOic(url, {
    method: 'POST',
    headers: authHeaders(cfg, 'application/octet-stream'),
  });
  const buf = await res.arrayBuffer();
  const safeName = projectId.replace(/[^a-zA-Z0-9._-]/g, '_');
  return {
    filename: `${safeName}_${cfg.label || 'LIVE'}.car`,
    bytes: new Uint8Array(buf),
  };
}
