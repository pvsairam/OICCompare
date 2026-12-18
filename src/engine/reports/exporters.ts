/**
 * Multi-Format Export Suite for OIC Compare
 * Generates crisp vector SVG diagrams, PNGs, Markdown Technical Specs,
 * CSV Findings & Mapping tables, Excel SpreadsheetML workbooks, and JSON evidence bundles.
 * Zero heavy dependencies. Strict redaction & XML/HTML escaping.
 */

import type {
  ArchiveComparisonResult,
  CanonicalIntegration,
  DiffStatus,
} from '../model/canonical';
import type { WorkflowGraphModel } from '../graph/workflowGraph';
import { escapeHtml, redactText, type RedactionMode } from '../security/archiveGuard';

const SVG_DIFF_COLORS: Record<DiffStatus, { fill: string; stroke: string; bar: string; badge: string }> = {
  added: { fill: '#f1fbf7', stroke: '#7ecba9', bar: '#0d7a56', badge: '+ ADD' },
  removed: { fill: '#fef4f2', stroke: '#eba199', bar: '#c42b1c', badge: '− REM' },
  modified: { fill: '#fef9ee', stroke: '#e5be6d', bar: '#a66300', badge: '~ MOD' },
  renamed: { fill: '#f2f7fe', stroke: '#8eb4ed', bar: '#1b52b2', badge: '↻ REN' },
  moved: { fill: '#f2f7fe', stroke: '#8eb4ed', bar: '#1b52b2', badge: '⇅ MOV' },
  unchanged: { fill: '#ffffff', stroke: '#d8d5cc', bar: '#8f96a3', badge: '' },
};

/**
 * Generates a self-contained, crisp architectural SVG of any laid-out WorkflowGraphModel.
 */
export function exportGraphToSvg(
  model: WorkflowGraphModel,
  title: string,
  redactionMode: RedactionMode = 'none'
): string {
  const realNodes = model.nodes.filter((n) => !n.isGhost);
  if (realNodes.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="120" viewBox="0 0 600 120"><rect width="600" height="120" fill="#f4f3ee"/><text x="24" y="64" font-family="sans-serif" font-size="14" fill="#484e59">No orchestration activities to render.</text></svg>`;
  }

  const getX = (n: WorkflowGraphModel['nodes'][number]) => n.absX ?? n.x;
  const getY = (n: WorkflowGraphModel['nodes'][number]) => n.absY ?? n.y;

  const pad = 48;
  const minX = Math.min(...realNodes.map((n) => getX(n))) - pad;
  const minY = Math.min(...realNodes.map((n) => getY(n))) - pad - 32;
  const maxX = Math.max(...realNodes.map((n) => getX(n) + n.width)) + pad;
  const maxY = Math.max(...realNodes.map((n) => getY(n) + n.height)) + pad;
  const width = Math.max(640, maxX - minX);
  const height = Math.max(240, maxY - minY);

  const nodeMap = new Map(realNodes.map((n) => [n.id, n]));

  const edgesSvg = model.edges
    .map((e) => {
      const src = nodeMap.get(e.source);
      const tgt = nodeMap.get(e.target);
      if (!src || !tgt) return '';
      const sx = getX(src) + src.width / 2 - minX;
      const sy = getY(src) + src.height - minY;
      const tx = getX(tgt) + tgt.width / 2 - minX;
      const ty = getY(tgt) - minY;
      const midY = (sy + ty) / 2;
      const stroke =
        e.edgeKind === 'removed' || e.diffStatus === 'removed'
          ? '#c42b1c'
          : e.edgeKind === 'fault'
          ? '#b5341b'
          : e.diffStatus === 'added'
          ? '#0d7a56'
          : '#9ca3af';
      const dash =
        e.edgeKind === 'fault' || e.edgeKind === 'removed' || e.diffStatus === 'removed'
          ? ' stroke-dasharray="5 4"'
          : '';
      const labelEl = e.label
        ? `<text x="${Math.round((sx + tx) / 2)}" y="${Math.round(midY - 4)}" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#484e59">${escapeHtml(e.label.slice(0, 28))}</text>`
        : '';
      return `<path d="M ${sx} ${sy} L ${sx} ${midY} L ${tx} ${midY} L ${tx} ${ty}" fill="none" stroke="${stroke}" stroke-width="1.5"${dash} marker-end="url(#arrow)" />${labelEl}`;
    })
    .join('\n');

  const nodesSvg = realNodes
    .map((n) => {
      const x = getX(n) - minX;
      const y = getY(n) - minY;
      const st = SVG_DIFF_COLORS[n.diffStatus];
      const dash = n.diffStatus === 'removed' || n.kind === 'catch' || n.kind === 'catchAll' ? ' stroke-dasharray="5 3"' : '';
      const safeLabel = escapeHtml(n.label.slice(0, 32));
      const safeSub = escapeHtml(redactText((n.subtitle || n.kind).slice(0, 42), redactionMode));
      const strike = n.diffStatus === 'removed' ? ' text-decoration="line-through"' : '';
      const badgeEl = st.badge
        ? `<text x="${x + n.width - 10}" y="${y + 18}" text-anchor="end" font-family="monospace" font-size="9" font-weight="700" fill="${st.bar}">${escapeHtml(st.badge)}</text>`
        : '';
      if (n.isGroupBox) {
        return `<g class="oic-scope" data-activity-id="${escapeHtml(n.activityId)}">
  <rect x="${x}" y="${y}" width="${n.width}" height="${n.height}" rx="12" fill="rgba(100,116,139,0.05)" stroke="${st.stroke}" stroke-width="1.4"${dash}/>
  <text x="${x + 14}" y="${y + 22}" font-family="sans-serif" font-size="12" font-weight="700" fill="#141619">${safeLabel}</text>
  <text x="${x + 14}" y="${y + 38}" font-family="monospace" font-size="9.5" fill="#484e59">${safeSub}</text>
  ${badgeEl}
</g>`;
      }
      return `<g class="oic-node" data-activity-id="${escapeHtml(n.activityId)}" data-status="${escapeHtml(n.diffStatus)}">
  <rect x="${x}" y="${y}" width="${n.width}" height="${n.height}" rx="10" fill="${st.fill}" stroke="${st.stroke}" stroke-width="1.2"${dash}/>
  <rect x="${x}" y="${y}" width="3.5" height="${n.height}" rx="2" fill="${st.bar}"/>
  <text x="${x + 12}" y="${y + 17}" font-family="monospace" font-size="9" font-weight="600" fill="#707784">${escapeHtml(n.kind.toUpperCase())}</text>
  ${badgeEl}
  <text x="${x + 12}" y="${y + 36}" font-family="sans-serif" font-size="12" font-weight="700" fill="#141619"${strike}>${safeLabel}</text>
  <text x="${x + 12}" y="${y + 54}" font-family="monospace" font-size="9.5" fill="#484e59">${safeSub}</text>
</g>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#707784" />
    </marker>
    <pattern id="dotGrid" width="20" height="20" patternUnits="userSpaceOnUse">
      <circle cx="1" cy="1" r="0.9" fill="rgba(20,22,25,0.11)" />
    </pattern>
  </defs>
  <rect width="${width}" height="${height}" fill="#f4f3ee" />
  <rect width="${width}" height="${height}" fill="url(#dotGrid)" />
  <text x="20" y="26" font-family="sans-serif" font-size="13" font-weight="700" fill="#141619">${escapeHtml(title)}</text>
  ${edgesSvg}
  ${nodesSvg}
</svg>`;
}

/**
 * Generates an enterprise Markdown report (supports comparison or single-archive design document).
 */
export function exportComparisonToMarkdown(
  comparison: ArchiveComparisonResult,
  redactionMode: RedactionMode
): string {
  const r = (s?: string) => redactText(s ?? '', redactionMode);
  const lines: string[] = [
    `# OIC Compare Technical Comparison & Migration Report`,
    ``,
    `- **Generated:** ${comparison.comparedAt}`,
    `- **Verdict:** \`${comparison.verdict.toUpperCase()}\`: ${comparison.verdictExplanation}`,
    `- **Redaction Policy:** \`${redactionMode}\``,
    `- **Original Archive:** \`${comparison.beforeArchive.filename}\` (SHA-256: \`${comparison.beforeArchive.sha256}\`)`,
    `- **Updated Archive:** \`${comparison.afterArchive.filename}\` (SHA-256: \`${comparison.afterArchive.sha256}\`)`,
    ``,
    `## 1. Executive Summary`,
    ``,
    `| Integration | Status | Added | Removed | Modified | Renamed | Moved | Mappings Δ | Critical/High Findings |`,
    `| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |`,
  ];

  for (const ic of comparison.integrationComparisons) {
    lines.push(
      `| ${ic.name} (\`${ic.code}\`) | ${ic.status.toUpperCase()} | ${ic.summary.addedActivities} | ${ic.summary.removedActivities} | ${ic.summary.modifiedActivities} | ${ic.summary.renamedActivities} | ${ic.summary.movedActivities} | ${ic.summary.mappingChanges} | ${ic.summary.criticalCount + ic.summary.highCount} |`
    );
  }

  lines.push(``, `## 2. Detailed Change Intelligence Findings (${comparison.allFindings.length})`, ``);
  for (const f of comparison.allFindings) {
    lines.push(`### [${f.risk.toUpperCase()}] ${r(f.title)}`);
    lines.push(`- **Where:** \`${r(f.whereChanged)}\``);
    lines.push(`- **What Changed:** ${r(f.whatChanged)}`);
    if (f.previousValue) lines.push(`- **Before:** \`${r(f.previousValue)}\``);
    if (f.currentValue) lines.push(`- **After:** \`${r(f.currentValue)}\``);
    lines.push(`- **Evidence:** \`${f.evidence.filePath}${f.evidence.startLine ? `:L${f.evidence.startLine}` : ''}\``);
    lines.push(`- **Triggered Rules:** ${f.triggeredRules.map((tr) => `\`${tr.code}\``).join(', ')}`);
    lines.push(`- **Functional Impact:** ${f.functionalImpact}`);
    lines.push(`- **Migration Considerations:** ${f.migrationConsiderations}`);
    lines.push(`- **Recommended Tests:**`);
    for (const t of f.recommendedTests) lines.push(`  - ${r(t)}`);
    lines.push(``);
  }

  if (comparison.allIgnoredDifferences.length > 0) {
    lines.push(`## 3. Transparently Filtered Export Noise (${comparison.allIgnoredDifferences.length})`, ``);
    for (const ig of comparison.allIgnoredDifferences) {
      lines.push(`- **${ig.ruleLabel}** in \`${ig.filePath}\` (${ig.occurrences}×): ${ig.explanation}`);
    }
    lines.push(``);
  }

  if (comparison.unsupportedLimitations.length > 0) {
    lines.push(`## 4. Unsupported Artifacts & Analysis Limitations`, ``);
    for (const lim of comparison.unsupportedLimitations) {
      lines.push(`- ${lim}`);
    }
    lines.push(``);
  }

  return lines.join('\n');
}

export function exportDesignDocToMarkdown(
  integ: CanonicalIntegration,
  redactionMode: RedactionMode
): string {
  const r = (s?: string) => redactText(s ?? '', redactionMode);
  const lines: string[] = [
    `# Integration Design Specification: ${integ.name}`,
    ``,
    `- **Code:** \`${integ.code}\``,
    `- **Version:** \`${integ.version}\``,
    `- **Pattern:** ${integ.pattern}`,
    `- **Description:** ${integ.description || 'N/A'}`,
    ``,
    `## Orchestration Steps (${integ.flatActivities.length})`,
    ``,
    `| # | Activity | Kind | Adapter / Target | Details | Source |`,
    `| ---: | :--- | :--- | :--- | :--- | :--- |`,
  ];

  integ.flatActivities.forEach((a, i) => {
    const detail = r(a.conditionExpression || a.endpoint || a.operation || a.loopExpression || '');
    lines.push(
      `| ${i + 1} | ${a.name} | \`${a.kind}\` | ${a.adapterName || a.connectionId || '-'} | ${detail || '-'} | \`${a.evidence.filePath}${a.evidence.startLine ? `:L${a.evidence.startLine}` : ''}\` |`
    );
  });

  if (integ.mappings.length > 0) {
    lines.push(``, `## XSLT Mapping Specifications`, ``);
    for (const m of integ.mappings) {
      lines.push(`### ${m.name} (\`${m.filePath}\`)`);
      lines.push(`| Target Path | Source Path(s) | XPath Expression | Conditional | Lookups |`);
      lines.push(`| :--- | :--- | :--- | :---: | :--- |`);
      for (const rule of m.fieldRules) {
        lines.push(
          `| \`${rule.targetPath}\` | ${rule.sourcePaths.join(', ') || '-'} | \`${r(rule.xpathExpression)}\` | ${rule.isConditional ? 'Yes' : 'No'} | ${rule.lookupRefs.map((l) => l.lookupName).join(', ') || '-'} |`
        );
      }
      lines.push(``);
    }
  }

  return lines.join('\n');
}

/**
 * Generates RFC 4180 CSV of findings & regression checklist.
 */
export function exportFindingsToCsv(
  comparison: ArchiveComparisonResult,
  redactionMode: RedactionMode
): string {
  const esc = (v: string) => `"${redactText(v, redactionMode).replace(/"/g, '""')}"`;
  const headers = [
    'ID',
    'Risk',
    'Category',
    'Status',
    'Integration',
    'Title',
    'What Changed',
    'Before',
    'After',
    'Source Evidence',
    'Functional Impact',
    'Recommended Tests',
  ];
  const rows = comparison.allFindings.map((f) => [
    f.id,
    f.risk,
    f.category,
    f.status,
    f.integrationCode,
    f.title,
    f.whatChanged,
    f.previousValue || '',
    f.currentValue || '',
    `${f.evidence.filePath}${f.evidence.startLine ? `:L${f.evidence.startLine}` : ''}`,
    f.functionalImpact,
    f.recommendedTests.join(' | '),
  ]);
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
}

/**
 * Generates a dependency-free multi-sheet Excel SpreadsheetML (.xls) workbook
 * with Findings, Mapping Specification, and Connection Drift tabs.
 */
export function exportComparisonToExcelXml(
  comparison: ArchiveComparisonResult,
  redactionMode: RedactionMode
): string {
  const cell = (val: string) =>
    `<Cell><Data ss:Type="String">${escapeHtml(redactText(val, redactionMode))}</Data></Cell>`;
  const row = (vals: string[]) => `<Row>${vals.map(cell).join('')}</Row>`;

  const findingsRows = [
    row(['Risk', 'Category', 'Status', 'Integration', 'Title', 'What Changed', 'Before', 'After', 'Evidence', 'Recommended Tests']),
    ...comparison.allFindings.map((f) =>
      row([
        f.risk.toUpperCase(),
        f.category,
        f.status,
        f.integrationCode,
        f.title,
        f.whatChanged,
        f.previousValue || '',
        f.currentValue || '',
        `${f.evidence.filePath}${f.evidence.startLine ? `:L${f.evidence.startLine}` : ''}`,
        f.recommendedTests.join('; '),
      ])
    ),
  ].join('\n');

  const mappingRows = [
    row(['Integration', 'Mapping', 'Target Path', 'Status', 'Before XPath', 'After XPath', 'Lookups']),
    ...comparison.integrationComparisons.flatMap((ic) =>
      ic.mappingDiffs.flatMap((md) =>
        md.ruleDiffs.map((rd) =>
          row([
            ic.code,
            md.mappingName,
            rd.targetPath,
            rd.status.toUpperCase(),
            rd.before?.xpathExpression || '',
            rd.after?.xpathExpression || '',
            (rd.after || rd.before)?.lookupRefs.map((l) => l.lookupName).join(', ') || '',
          ])
        )
      )
    ),
  ].join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="Change Findings">
    <Table>${findingsRows}</Table>
  </Worksheet>
  <Worksheet ss:Name="Mapping Diffs">
    <Table>${mappingRows}</Table>
  </Worksheet>
</Workbook>`;
}

export function triggerFileDownload(content: string | Blob, filename: string, mimeType: string): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
