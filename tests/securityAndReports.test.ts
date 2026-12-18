import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import {
  ArchiveSecurityError,
  assertSafeXmlContent,
  redactText,
  sanitizeArchivePath,
  scanSensitiveContent,
} from '../src/engine/security/archiveGuard';
import { parseOicArchive } from '../src/engine/parsers/archiveIngestor';
import { compareParsedArchives } from '../src/engine/diff/semanticDiffEngine';
import { DEFAULT_COMPARISON_RULES } from '../src/engine/model/canonical';
import { generateStandaloneHtmlReport } from '../src/engine/reports/htmlReportGenerator';
import {
  exportFindingsToCsv,
  exportComparisonToExcelXml,
  exportComparisonToMarkdown,
  exportGraphToSvg,
} from '../src/engine/reports/exporters';
import { buildUnifiedComparisonGraph } from '../src/engine/graph/workflowGraph';
import { layoutWorkflowGraph } from '../src/engine/graph/elkLayout';
import { DEMO_SCENARIOS } from '../src/engine/demo/sampleArchives';

describe('OIC Compare Security, Privacy & Offline Report Verification', () => {
  it('blocks Zip Slip path traversal entries', () => {
    expect(() => sanitizeArchivePath('../../etc/passwd')).toThrow(ArchiveSecurityError);
    expect(() => sanitizeArchivePath('icspackage/../../../evil.xml')).toThrow(ArchiveSecurityError);
    expect(sanitizeArchivePath('icspackage/project/valid.xml')).toBe('icspackage/project/valid.xml');
  });

  it('blocks XML XXE / Billion Laughs ENTITY declarations', () => {
    const maliciousXml = `<?xml version="1.0"?>
<!DOCTYPE lolz [
  <!ENTITY lol "lol">
  <!ENTITY lol2 "&lol;&lol;&lol;&lol;">
]>
<icsproject>&lol2;</icsproject>`;
    expect(() => assertSafeXmlContent(maliciousXml, 'evil.xml')).toThrow(ArchiveSecurityError);
  });

  it('rejects corrupted non-ZIP files and enforces decompression size ceilings', async () => {
    const garbage = strToU8('this is definitely not a valid zip archive');
    await expect(parseOicArchive(garbage, 'corrupted.iar')).rejects.toThrow(ArchiveSecurityError);

    // Enforce small custom limit to verify decompression bomb guard triggers cleanly
    const bigText = 'A'.repeat(200_000);
    const zipped = zipSync({ 'PROJECT-INF/project.xml': strToU8(bigText) });
    await expect(
      parseOicArchive(zipped, 'bomb.iar', {
        maxCompressedBytes: 1024 * 1024,
        maxTotalUncompressedBytes: 50_000, // 50 KB ceiling
        maxSingleEntryBytes: 50_000,
        maxEntryCount: 100,
        maxCompressionRatio: 150,
        maxNestingDepth: 2,
      })
    ).rejects.toThrow(ArchiveSecurityError);
  });

  it('detects sensitive credentials & applies configurable redaction policies', () => {
    const sample = `
      endpoint=https://erp-secret.corp.internal/api/v1
      password=SuperSecretPassword123!
      Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123
      owner=admin@corp.internal
    `;
    const findings = scanSensitiveContent('conn.properties', sample);
    expect(findings.some((f) => f.kind === 'credential')).toBe(true);
    expect(findings.some((f) => f.kind === 'token')).toBe(true);
    expect(findings.some((f) => f.kind === 'endpoint-url')).toBe(true);

    const secretsMasked = redactText(sample, 'secrets-only');
    expect(secretsMasked).not.toContain('SuperSecretPassword123!');
    expect(secretsMasked).toContain('[REDACTED:SECRET]');
    expect(secretsMasked).toContain('erp-secret.corp.internal'); // Host still visible in secrets-only

    const strictMasked = redactText(sample, 'strict-enterprise');
    expect(strictMasked).not.toContain('erp-secret.corp.internal');
    expect(strictMasked).not.toContain('admin@corp.internal');
    expect(strictMasked).toContain('[REDACTED-HOST]');
    expect(strictMasked).toContain('[REDACTED:EMAIL]');
  });

  it('generates XSS-safe, 100% offline standalone HTML reports and multi-format exports', async () => {
    const xssXmlBefore = `<icsproject><projectCode>XSS_TEST</projectCode><icsflow><orchestration><globalTry>
      <receive id="r1" name="SafeStart"/>
    </globalTry></orchestration></icsflow></icsproject>`;
    const xssXmlAfter = `<icsproject><projectCode>XSS_TEST</projectCode><icsflow><orchestration><globalTry>
      <receive id="r1" name="SafeStart"/>
      <invoke id="i1" name="&lt;img src=x onerror=alert(1)&gt;" endpoint="https://secret.corp.com/api?password=MySecret99"/>
    </globalTry></orchestration></icsflow></icsproject>`;

    const b = await parseOicArchive(zipSync({ 'PROJECT-INF/project.xml': strToU8(xssXmlBefore) }), 'xss_v1.iar');
    const a = await parseOicArchive(zipSync({ 'PROJECT-INF/project.xml': strToU8(xssXmlAfter) }), 'xss_v2.iar');
    const cmp = compareParsedArchives(b, a, DEFAULT_COMPARISON_RULES);

    const unified = await layoutWorkflowGraph(buildUnifiedComparisonGraph(cmp.integrationComparisons[0]), 'DOWN');
    const html = generateStandaloneHtmlReport(
      cmp,
      {
        template: 'technical-comparison',
        redactionMode: 'strict-enterprise',
        includeSourceDiffs: true,
        includeMappings: true,
        includeIgnoredNoise: true,
        includeDiagrams: true,
      },
      { unified }
    );

    // Verify XSS payload is safely escaped (never raw unescaped <img onerror=...>)
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    // Verify secret password & enterprise host were redacted
    expect(html).not.toContain('MySecret99');
    expect(html).not.toContain('secret.corp.com');
    // Verify 100% offline self-contained (no external CDN scripts or stylesheets!)
    expect(html).not.toMatch(/<script[^>]+src=["']https?:/i);
    expect(html).not.toMatch(/<link[^>]+href=["']https?:/i);
    // Verify archive SHA-256 hashes included for provenance
    expect(html).toContain(b.sha256);
    expect(html).toContain(a.sha256);

    // Also verify SVG, Markdown, CSV, Excel exports on realistic demo scenario
    const sc = DEMO_SCENARIOS[0];
    const demoCmp = compareParsedArchives(
      await parseOicArchive(sc.buildBefore(), sc.beforeFilename),
      await parseOicArchive(sc.buildAfter(), sc.afterFilename),
      DEFAULT_COMPARISON_RULES
    );
    const md = exportComparisonToMarkdown(demoCmp, 'secrets-only');
    const csv = exportFindingsToCsv(demoCmp, 'secrets-only');
    const xls = exportComparisonToExcelXml(demoCmp, 'secrets-only');
    const svg = exportGraphToSvg(unified, 'Test Diagram');

    expect(md).toContain('# OIC Compare Technical Comparison');
    expect(csv).toContain('Recommended Tests');
    expect(xls).toContain('<Workbook');
    expect(svg).toContain('<svg');
  });
});
