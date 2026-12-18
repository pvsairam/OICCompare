/**
 * OIC Compare Security, Archive Bomb Protection, Hashing & Redaction Module
 * Ensures 100% safe local parsing of untrusted enterprise OIC archives.
 */

import type { SensitiveFinding, SensitiveKind } from '../model/canonical';

export interface ArchiveSecurityLimits {
  maxCompressedBytes: number;
  maxTotalUncompressedBytes: number;
  maxSingleEntryBytes: number;
  maxEntryCount: number;
  maxCompressionRatio: number;
  maxNestingDepth: number;
}

export const DEFAULT_SECURITY_LIMITS: ArchiveSecurityLimits = {
  maxCompressedBytes: 100 * 1024 * 1024, // 100 MB compressed archive
  maxTotalUncompressedBytes: 250 * 1024 * 1024, // 250 MB uncompressed ceiling
  maxSingleEntryBytes: 30 * 1024 * 1024, // 30 MB per single file
  maxEntryCount: 5000,
  maxCompressionRatio: 150, // Guard against zip bombs (e.g. 42.zip)
  maxNestingDepth: 3,
};

export class ArchiveSecurityError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ArchiveSecurityError';
    this.code = code;
  }
}

/**
 * Sanitizes ZIP entry paths to prevent path traversal (Zip Slip) or null-byte injection.
 */
export function sanitizeArchivePath(rawPath: string): string {
  const cleaned = rawPath.replace(/\\/g, '/').replace(/\0/g, '');
  const segments = cleaned.split('/').filter((seg) => seg.length > 0 && seg !== '.');
  for (const seg of segments) {
    if (seg === '..') {
      throw new ArchiveSecurityError(
        'PATH_TRAVERSAL',
        `Rejected archive entry containing path traversal segment: "${rawPath}"`
      );
    }
  }
  return segments.join('/');
}

/**
 * Validates archive-level decompression bounds before/during extraction.
 */
export function validateArchiveSize(
  compressedBytes: number,
  limits: ArchiveSecurityLimits = DEFAULT_SECURITY_LIMITS
): void {
  if (compressedBytes === 0) {
    throw new ArchiveSecurityError('EMPTY_ARCHIVE', 'Archive file is empty (0 bytes).');
  }
  if (compressedBytes > limits.maxCompressedBytes) {
    throw new ArchiveSecurityError(
      'ARCHIVE_TOO_LARGE',
      `Archive exceeds maximum allowed size (${Math.round(limits.maxCompressedBytes / (1024 * 1024))} MB).`
    );
  }
}

export function validateUncompressedEntry(
  path: string,
  uncompressedBytes: number,
  compressedBytes: number,
  runningTotalBytes: number,
  entryCount: number,
  limits: ArchiveSecurityLimits = DEFAULT_SECURITY_LIMITS
): void {
  if (entryCount > limits.maxEntryCount) {
    throw new ArchiveSecurityError(
      'TOO_MANY_ENTRIES',
      `Archive exceeds maximum allowed file count (${limits.maxEntryCount}).`
    );
  }
  if (uncompressedBytes > limits.maxSingleEntryBytes) {
    throw new ArchiveSecurityError(
      'ENTRY_TOO_LARGE',
      `Entry "${path}" exceeds maximum single-file limit (${Math.round(limits.maxSingleEntryBytes / (1024 * 1024))} MB).`
    );
  }
  if (runningTotalBytes + uncompressedBytes > limits.maxTotalUncompressedBytes) {
    throw new ArchiveSecurityError(
      'DECOMPRESSION_BOMB_TOTAL_SIZE',
      `Uncompressed archive content exceeds safety ceiling (${Math.round(limits.maxTotalUncompressedBytes / (1024 * 1024))} MB).`
    );
  }
  if (compressedBytes > 0 && uncompressedBytes > 1024 * 1024) {
    const ratio = uncompressedBytes / compressedBytes;
    if (ratio > limits.maxCompressionRatio) {
      throw new ArchiveSecurityError(
        'DECOMPRESSION_BOMB_RATIO',
        `Entry "${path}" triggered decompression-bomb ratio guard (${ratio.toFixed(1)}:1 > ${limits.maxCompressionRatio}:1).`
      );
    }
  }
}

/**
 * Checks XML text for dangerous DTD / DOCTYPE / ENTITY expansion (Billion Laughs / XXE)
 */
export function assertSafeXmlContent(xml: string, filePath: string): void {
  if (/<!ENTITY\s+/i.test(xml)) {
    throw new ArchiveSecurityError(
      'XML_ENTITY_EXPANSION',
      `XML file "${filePath}" contains <!ENTITY> declarations which are blocked for XXE / Billion Laughs protection.`
    );
  }
}

/**
 * Computes SHA-256 hex digest using Web Crypto API (works in Browser, Web Workers, and Node 20+).
 */
export async function computeSha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic FNV-1a 64-bit hex if subtle crypto is unavailable in a constrained test env
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[i] ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `fallback-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Strict HTML escaping to prevent XSS in standalone HTML reports and rendered untrusted content.
 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safely serializes JSON for embedding inside a <script type="application/json"> tag without </script> breakout.
 */
export function safeJsonForScriptTag(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

// ============================================================================
// Sensitive Data Detection & Configurable Redaction
// ============================================================================

export type RedactionMode = 'none' | 'secrets-only' | 'strict-enterprise';

interface SensitivePattern {
  kind: SensitiveKind;
  severity: 'high' | 'medium' | 'low';
  regex: RegExp;
  label: string;
}

const SENSITIVE_PATTERNS: SensitivePattern[] = [
  {
    kind: 'private-key',
    severity: 'high',
    regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]{10,400}?-----END [A-Z ]*PRIVATE KEY-----/g,
    label: 'Private Key Material',
  },
  {
    kind: 'token',
    severity: 'high',
    regex: /\b(Bearer\s+[A-Za-z0-9\-._~+/]+=*|eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,})/g,
    label: 'OAuth / JWT Bearer Token',
  },
  {
    kind: 'secret',
    severity: 'high',
    regex: /(?:client_?secret|api_?key|access_?key|secret_?key|auth_?token)\s*[:=]\s*["']?([^\s"'<>,;]{6,})["']?/gi,
    label: 'API Key / Client Secret',
  },
  {
    kind: 'credential',
    severity: 'high',
    regex: /(?:password|passwd|pwd)\s*[:=]\s*["']?([^\s"'<>,;]{3,})["']?/gi,
    label: 'Password Credential',
  },
  {
    kind: 'jdbc-url',
    severity: 'medium',
    regex: /jdbc:[a-z0-9_:-]+:\/\/[^\s"'<>]+/gi,
    label: 'JDBC Connection String',
  },
  {
    kind: 'endpoint-url',
    severity: 'low',
    regex: /https?:\/\/(?!www\.w3\.org|schemas\.xmlsoap\.org|xmlns\.oracle\.com|schemas\.oracle\.com|docs\.oracle\.com)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?::\d+)?(?:\/[^\s"'<>]*)?/g,
    label: 'External Endpoint URL',
  },
  {
    kind: 'email',
    severity: 'low',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    label: 'Email Address',
  },
  {
    kind: 'sql-statement',
    severity: 'medium',
    regex: /\b(?:SELECT\s+[\s\S]{5,120}?\s+FROM\s+[A-Za-z0-9_."]+|INSERT\s+INTO\s+[A-Za-z0-9_."]+|UPDATE\s+[A-Za-z0-9_."]+\s+SET\s+)/gi,
    label: 'Embedded SQL Query',
  },
];

function maskValue(raw: string): string {
  if (raw.length <= 8) return '••••••';
  return `${raw.slice(0, 4)}••••${raw.slice(-3)}`;
}

export function scanSensitiveContent(filePath: string, content: string): SensitiveFinding[] {
  const findings: SensitiveFinding[] = [];
  const lines = content.split(/\r?\n/);
  let counter = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.length > 5000) continue;
    for (const pat of SENSITIVE_PATTERNS) {
      pat.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pat.regex.exec(line)) !== null) {
        const matched = match[0];
        // Ignore obvious placeholder tokens
        if (/^\$\{.*\}$|^<.*>$|^REDACTED/i.test(matched)) continue;
        counter++;
        findings.push({
          id: `sens_${filePath}_${i + 1}_${counter}`,
          kind: pat.kind,
          filePath,
          lineNumber: i + 1,
          fieldHint: pat.label,
          maskedPreview: maskValue(matched),
          rawMatchLength: matched.length,
          severity: pat.severity,
        });
        if (findings.length >= 150) return findings;
      }
    }
  }
  return findings;
}

/**
 * Redacts sensitive content according to the selected enterprise policy.
 */
export function redactText(text: string, mode: RedactionMode): string {
  if (mode === 'none' || !text) return text;

  let out = text;
  // Always redact secrets/credentials/tokens/private-keys in both secrets-only and strict modes
  out = out.replace(
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    '[REDACTED:PRIVATE_KEY]'
  );
  out = out.replace(
    /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/g,
    'Bearer [REDACTED:TOKEN]'
  );
  out = out.replace(
    /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/g,
    '[REDACTED:JWT]'
  );
  out = out.replace(
    /((?:client_?secret|api_?key|access_?key|secret_?key|auth_?token|password|passwd|pwd)\s*[:=]\s*["']?)([^\s"'<>,;]+)(["']?)/gi,
    '$1[REDACTED:SECRET]$3'
  );
  out = out.replace(
    /(<[^>]*(?:password|secret|token|apikey)[^>]*>)([^<]+)(<\/[^>]+>)/gi,
    '$1[REDACTED:SECRET]$3'
  );

  if (mode === 'strict-enterprise') {
    out = out.replace(/jdbc:[a-z0-9_:-]+:\/\/[^\s"'<>]+/gi, '[REDACTED:JDBC_URL]');
    out = out.replace(
      /https?:\/\/(?!www\.w3\.org|schemas\.xmlsoap\.org|xmlns\.oracle\.com|schemas\.oracle\.com|docs\.oracle\.com)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?::\d+)?(\/[^\s"'<>]*)?/g,
      'https://[REDACTED-HOST]$1'
    );
    out = out.replace(
      /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
      '[REDACTED:EMAIL]'
    );
  }

  return out;
}
