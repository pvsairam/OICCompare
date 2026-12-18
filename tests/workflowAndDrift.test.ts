import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { parseOicArchive } from '../src/engine/parsers/archiveIngestor';
import { compareParsedArchives } from '../src/engine/diff/semanticDiffEngine';
import { DEFAULT_COMPARISON_RULES } from '../src/engine/model/canonical';
import { DEMO_SCENARIOS } from '../src/engine/demo/sampleArchives';
import { buildUnifiedComparisonGraph } from '../src/engine/graph/workflowGraph';
import { layoutWorkflowGraph } from '../src/engine/graph/elkLayout';

describe('Workflow Graph Splicing, Environment Drift & PAR Package Support', () => {
  it('splices removed activities into the Unified Comparison Graph and computes replay order', async () => {
    const sc = DEMO_SCENARIOS[0];
    const before = await parseOicArchive(sc.buildBefore(), sc.beforeFilename);
    const after = await parseOicArchive(sc.buildAfter(), sc.afterFilename);
    const cmp = compareParsedArchives(before, after, DEFAULT_COMPARISON_RULES);

    const unified = buildUnifiedComparisonGraph(cmp.integrationComparisons[0]);
    const removedNode = unified.nodes.find(
      (n) => n.diffStatus === 'removed' && n.label === 'LegacyCreditCheck'
    );
    expect(removedNode).toBeDefined();
    expect(
      unified.edges.some((e) => e.target === removedNode!.id && e.edgeKind === 'removed')
    ).toBe(true);
    expect(unified.replayOrder).toContain(removedNode!.id);

    // Verify both Vertical (DOWN) and Horizontal (RIGHT) ELK layouts preserve nested compound containers & zero sibling overlap!
    const vertical = await layoutWorkflowGraph(unified, 'DOWN');
    const horizontal = await layoutWorkflowGraph(unified, 'RIGHT');
    const maxVerticalY = Math.max(...vertical.nodes.map((n) => n.absY ?? n.y));
    const maxHorizX = Math.max(...horizontal.nodes.map((n) => n.absX ?? n.x));
    expect(maxVerticalY).toBeGreaterThan(500);
    expect(maxHorizX).toBeGreaterThan(500);

    // Ensure ELK compound layout actually ran (multiple columns for Switch branches + preserved GroupBoxes)
    const distinctVerticalXs = new Set(vertical.nodes.map((n) => n.absX ?? n.x));
    expect(distinctVerticalXs.size).toBeGreaterThan(2);
    expect(vertical.nodes.filter((n) => n.isGroupBox).length).toBeGreaterThanOrEqual(3);

    // Assert ZERO overlapping sibling nodes!
    const byParent = new Map<string | null, typeof vertical.nodes>();
    for (const n of vertical.nodes) {
      const list = byParent.get(n.parentId) ?? [];
      list.push(n);
      byParent.set(n.parentId, list);
    }
    for (const siblings of byParent.values()) {
      for (let i = 0; i < siblings.length; i++) {
        for (let j = i + 1; j < siblings.length; j++) {
          const a = siblings[i];
          const b = siblings[j];
          const overlapX = a.x < b.x + b.width && a.x + a.width > b.x;
          const overlapY = a.y < b.y + b.height && a.y + a.height > b.y;
          expect(overlapX && overlapY).toBe(false);
        }
      }
    }
  });

  it('tracks archive-level shared files (connections, DVMs, JS libs, project.json) and supports environment endpoint normalization', async () => {
    const sc = DEMO_SCENARIOS[1]; // Gen3 CAR DEV vs PROD
    const dev = await parseOicArchive(sc.buildBefore(), sc.beforeFilename);
    const prod = await parseOicArchive(sc.buildAfter(), sc.afterFilename);

    const strictEnvCmp = compareParsedArchives(dev, prod, {
      ...DEFAULT_COMPARISON_RULES,
      ignoreEnvironmentEndpoints: false,
    });
    expect(strictEnvCmp.archiveFileDiffs.length).toBeGreaterThanOrEqual(4);
    expect(
      strictEnvCmp.archiveFileDiffs.some(
        (f) => f.normalizedPath.includes('CONN_ERP_PAYABLES.json') && f.status === 'modified'
      )
    ).toBe(true);

    const normalizedEnvCmp = compareParsedArchives(dev, prod, {
      ...DEFAULT_COMPARISON_RULES,
      ignoreEnvironmentEndpoints: true,
    });
    // Endpoint host diff on CONN_ERP_PAYABLES should be suppressed while securityPolicy & batchSize remain detected
    const erpConnStrict = strictEnvCmp.connectionDiffs.find((c) => c.id === 'CONN_ERP_PAYABLES');
    const erpConnNorm = normalizedEnvCmp.connectionDiffs.find((c) => c.id === 'CONN_ERP_PAYABLES');
    expect(erpConnStrict?.changes.some((c) => c.key === 'endpointUrl')).toBe(true);
    expect(erpConnNorm?.changes.some((c) => c.key === 'endpointUrl')).toBe(false);
    expect(erpConnNorm?.changes.some((c) => c.key === 'securityPolicy')).toBe(true);
  });

  it('parses multi-integration PAR package archives accurately', async () => {
    const intA = `<icsproject><projectCode>PKG_INT_A</projectCode><projectName>Package Flow A</projectName><icsflow><orchestration><globalTry><receive id="r1" name="TriggerA"/><invoke id="i1" name="InvokeA"/></globalTry></orchestration></icsflow></icsproject>`;
    const intB = `<icsproject><projectCode>PKG_INT_B</projectCode><projectName>Package Flow B</projectName><icsflow><orchestration><globalTry><receive id="r2" name="TriggerB"/><callIntegration id="c1" name="CallA" targetIntegration="PKG_INT_A"/></globalTry></orchestration></icsflow></icsproject>`;

    const parBytes = zipSync({
      'icspackage/project/PKG_INT_A_01.00.0000/PROJECT-INF/project.xml': strToU8(intA),
      'icspackage/project/PKG_INT_B_01.00.0000/PROJECT-INF/project.xml': strToU8(intB),
    });

    const parsed = await parseOicArchive(parBytes, 'ENTERPRISE_BUNDLE.par');
    expect(parsed.format).toBe('PAR');
    expect(parsed.integrations).toHaveLength(2);
    expect(parsed.integrations.map((i) => i.code).sort()).toEqual(['PKG_INT_A', 'PKG_INT_B']);
    const flowB = parsed.integrations.find((i) => i.code === 'PKG_INT_B');
    expect(flowB?.childIntegrations).toContain('PKG_INT_A');
  });

  it('assigns unique diff IDs so sequential Diff 1..N stepping never collides on shifted before/after activity IDs', async () => {
    const sc = DEMO_SCENARIOS[0];
    const before = await parseOicArchive(sc.buildBefore(), sc.beforeFilename);
    const after = await parseOicArchive(sc.buildAfter(), sc.afterFilename);
    const cmp = compareParsedArchives(before, after, DEFAULT_COMPARISON_RULES);

    const changed = cmp.integrationComparisons[0].activityDiffs.filter(
      (d) => d.status !== 'unchanged'
    );
    expect(changed.length).toBeGreaterThan(10);

    // Every changed ActivityDiffItem must have a globally unique id so Next/Prev Diff never skips or bounces
    const uniqueIds = new Set(changed.map((d) => d.id));
    expect(uniqueIds.size).toBe(changed.length);
    for (let i = 0; i < changed.length; i++) {
      expect(changed.findIndex((d) => d.id === changed[i].id)).toBe(i);
    }
  });
});
