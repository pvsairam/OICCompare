import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { parseOicArchive } from '../src/engine/parsers/archiveIngestor';
import { compareParsedArchives } from '../src/engine/diff/semanticDiffEngine';
import { DEFAULT_COMPARISON_RULES } from '../src/engine/model/canonical';
import { DEMO_SCENARIOS, buildLargeScaleArchive } from '../src/engine/demo/sampleArchives';
import {
  buildSingleIntegrationGraph,
  buildUnifiedComparisonGraph,
} from '../src/engine/graph/workflowGraph';
import { layoutWorkflowGraph } from '../src/engine/graph/elkLayout';
import { buildDependencyGraph } from '../src/engine/dependencies/dependencyAnalyzer';

function makeZip(files: Record<string, string | Uint8Array>): Uint8Array {
  const input: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) {
    input[k] = typeof v === 'string' ? strToU8(v) : v;
  }
  return zipSync(input);
}

describe('OIC Compare Core Parser & Semantic Comparison Engine', () => {
  it('parses complex Gen3 IAR archive preserving exact XML execution order', async () => {
    const scenario = DEMO_SCENARIOS[0];
    const parsed = await parseOicArchive(scenario.buildBefore(), scenario.beforeFilename);

    expect(parsed.format).toBe('IAR');
    expect(parsed.integrations).toHaveLength(1);
    const integ = parsed.integrations[0];
    expect(integ.code).toBe('ERP_ORDER_SYNC');
    expect(integ.version).toBe('01.00.0000');

    // Verify exact sibling order is preserved (not scrambled by XML tag name!)
    const topNames = integ.activities.map((a) => a.name);
    expect(topNames.slice(0, 6)).toEqual([
      'ReceiveSalesOrder',
      'InitOrderVariables',
      'LogInboundOrder',
      'ComputeOrderChecksum',
      'EnrichCustomer',
      'LegacyCreditCheck',
    ]);

    // Verify nested structures extracted
    expect(integ.businessIdentifiers).toHaveLength(2);
    expect(integ.variables.length).toBeGreaterThanOrEqual(3);
    expect(integ.mappings).toHaveLength(1);
    expect(integ.mappings[0].lookupsReferenced.some((l) => l.lookupName === 'ORG_UNIT_MAP')).toBe(true);
    expect(parsed.lookups).toHaveLength(1);
    expect(parsed.libraries[0].functions.map((f) => f.name)).toContain('computeOrderChecksum');
  });

  it('detects added, removed, modified, renamed, moved activities, mapping diffs, and filters export noise transparently', async () => {
    const scenario = DEMO_SCENARIOS[0];
    const before = await parseOicArchive(scenario.buildBefore(), scenario.beforeFilename);
    const after = await parseOicArchive(scenario.buildAfter(), scenario.afterFilename);

    const cmp = compareParsedArchives(before, after, DEFAULT_COMPARISON_RULES);
    expect(cmp.verdict).toBe('changed');
    expect(cmp.integrationComparisons).toHaveLength(1);

    const ic = cmp.integrationComparisons[0];
    // Removed activity: LegacyCreditCheck
    expect(ic.activityDiffs.some((d) => d.status === 'removed' && d.before?.name === 'LegacyCreditCheck')).toBe(true);
    // Added activities: ParallelRiskAndTaxChecks + CalculateOrderTax + MidMarketFastTrack + AlertIntegrationOps
    expect(ic.activityDiffs.some((d) => d.status === 'added' && d.after?.name === 'ParallelRiskAndTaxChecks')).toBe(true);
    expect(ic.activityDiffs.some((d) => d.status === 'added' && d.after?.name === 'MidMarketFastTrack')).toBe(true);
    // Renamed activity: EnrichCustomer -> EnrichCustomerProfile
    expect(
      ic.activityDiffs.some(
        (d) =>
          d.status === 'renamed' &&
          d.before?.name === 'EnrichCustomer' &&
          d.after?.name === 'EnrichCustomerProfile'
      )
    ).toBe(true);
    // Modified switch condition: HighValueOrder ($vOrderTotal >= 10000 -> >= 25000)
    expect(
      ic.activityDiffs.some(
        (d) =>
          d.status === 'modified' &&
          d.after?.name === 'HighValueOrder' &&
          d.propertyChanges.some((p) => p.key === 'conditionExpression')
      )
    ).toBe(true);
    // Mapping intelligence: NetPrice calculation modified, EstimatedTaxTotal added, LegacyRoutingFlag removed
    const mapDiff = ic.mappingDiffs[0];
    expect(mapDiff.addedCount).toBeGreaterThanOrEqual(1);
    expect(mapDiff.removedCount).toBeGreaterThanOrEqual(1);
    expect(mapDiff.modifiedCount).toBeGreaterThanOrEqual(1);

    // Transparently logged export noise (xml:id, timestamps, processor_42 -> processor_89, orajs0 -> orajs2)
    expect(cmp.allIgnoredDifferences.length).toBeGreaterThan(0);
    // Every finding has traceable source evidence and explainable risk rules
    for (const f of cmp.allFindings) {
      expect(f.evidence.filePath).toBeTruthy();
      expect(f.triggeredRules.length).toBeGreaterThan(0);
      expect(f.recommendedTests.length).toBeGreaterThan(0);
    }
  });

  it('supports OIC Gen3 CAR project archives with nested .iar integrations and shared JSON connections', async () => {
    const scenario = DEMO_SCENARIOS[1];
    const dev = await parseOicArchive(scenario.buildBefore(), scenario.beforeFilename);
    const prod = await parseOicArchive(scenario.buildAfter(), scenario.afterFilename);

    expect(dev.format).toBe('CAR');
    expect(dev.projectMetadata?.code).toBe('FIN_CORE_PROJECT');
    expect(dev.integrations).toHaveLength(2);
    expect(dev.connections.length).toBeGreaterThanOrEqual(2);

    const cmp = compareParsedArchives(dev, prod, DEFAULT_COMPARISON_RULES);
    expect(cmp.verdict).toBe('changed');
    expect(cmp.connectionDiffs.some((c) => c.id === 'CONN_ERP_PAYABLES' && c.status === 'modified')).toBe(true);
    expect(cmp.lookupDiffs.some((l) => l.name === 'GL_ACCOUNT_MAP' && l.status === 'modified')).toBe(true);

    // Dependency graph confirms shared connection & child integration relationships
    const depGraph = buildDependencyGraph(prod, cmp);
    expect(depGraph.edges.some((e) => e.confidence === 'confirmed')).toBe(true);
    expect(depGraph.blastRadiusByNodeId['conn:CONN_ERP_PAYABLES']?.length).toBeGreaterThanOrEqual(2);
  });

  it('supports legacy Gen2 BPEL <process> archives', async () => {
    const bpel = `<?xml version="1.0" encoding="UTF-8"?>
<process name="LegacyBpelFlow" targetNamespace="http://example.com/bpel">
  <variables><variable name="inputVar" type="xsd:string"/></variables>
  <sequence>
    <receive name="StartReceive" partnerLink="InboundPL" operation="start"/>
    <assign name="SetPayload"><copy><from>'OK'</from><to variable="inputVar"/></copy></assign>
    <invoke name="CallTarget" partnerLink="TargetPL" operation="submit"/>
    <reply name="SendReply" partnerLink="InboundPL" operation="start"/>
  </sequence>
</process>`;
    const zip = makeZip({ 'icspackage/orchestration/LegacyBpelFlow.bpel': bpel });
    const parsed = await parseOicArchive(zip, 'LEGACY_BPEL.iar');
    expect(parsed.integrations).toHaveLength(1);
    expect(parsed.integrations[0].flatActivities.map((a) => a.name)).toEqual([
      'StartReceive',
      'SetPayload',
      'CallTarget',
      'SendReply',
    ]);
  });

  it('reports identical archives truthfully and distinguishes noise-only exports', async () => {
    const scenario = DEMO_SCENARIOS[0];
    const bytes = scenario.buildBefore();
    const a1 = await parseOicArchive(bytes, 'same_v1.iar');
    const a2 = await parseOicArchive(bytes, 'same_v1_copy.iar');

    const identicalCmp = compareParsedArchives(a1, a2, DEFAULT_COMPARISON_RULES);
    expect(identicalCmp.verdict).toBe('identical');
    expect(identicalCmp.allFindings).toHaveLength(0);

    // Noise-only archive: only xml:id and timestamp differ
    const xmlA = `<icsproject timestamp="2026-01-01T00:00:00Z"><projectCode>NOISE_TEST</projectCode><icsflow><orchestration><globalTry><receive id="r1" xml:id="id_1" name="Start"/></globalTry></orchestration></icsflow></icsproject>`;
    const xmlB = `<icsproject timestamp="2026-12-12T12:00:00Z"><projectCode>NOISE_TEST</projectCode><icsflow><orchestration><globalTry><receive id="r1" xml:id="id_999" name="Start"/></globalTry></orchestration></icsflow></icsproject>`;
    const nA = await parseOicArchive(makeZip({ 'PROJECT-INF/project.xml': xmlA }), 'noiseA.iar');
    const nB = await parseOicArchive(makeZip({ 'PROJECT-INF/project.xml': xmlB }), 'noiseB.iar');

    const noiseCmp = compareParsedArchives(nA, nB, DEFAULT_COMPARISON_RULES);
    expect(noiseCmp.verdict).toBe('noise-only');
    expect(noiseCmp.allFindings).toHaveLength(0);
    expect(noiseCmp.allIgnoredDifferences.length).toBeGreaterThan(0);
  });

  it('NEVER reports identical when unsupported binary artifacts are present', async () => {
    const xml = `<icsproject><projectCode>BIN_TEST</projectCode><icsflow><orchestration><globalTry><receive id="r1" name="Start"/></globalTry></orchestration></icsflow></icsproject>`;
    const binaryBlob = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xde, 0xad, 0xbe, 0xef]);
    const zip = makeZip({
      'PROJECT-INF/project.xml': xml,
      'icspackage/libraries/custom_plugin.jar': binaryBlob,
    });
    const a = await parseOicArchive(zip, 'binA.iar');
    const b = await parseOicArchive(zip, 'binB.iar');

    expect(a.unsupportedEntries).toHaveLength(1);
    const cmp = compareParsedArchives(a, b, DEFAULT_COMPARISON_RULES);
    expect(cmp.verdict).toBe('analyzed-with-limitations');
    expect(cmp.verdict).not.toBe('identical');
    expect(cmp.unsupportedLimitations.length).toBeGreaterThan(0);
  });

  it('handles 125+ activity enterprise orchestration and computes ELK layout smoothly', async () => {
    const t0 = performance.now();
    const v1 = await parseOicArchive(buildLargeScaleArchive('v1'), 'SCM_V1.iar');
    const v2 = await parseOicArchive(buildLargeScaleArchive('v2'), 'SCM_V2.iar');

    expect(v2.integrations[0].flatActivities.length).toBeGreaterThan(120);

    const cmp = compareParsedArchives(v1, v2, DEFAULT_COMPARISON_RULES);
    const unified = buildUnifiedComparisonGraph(cmp.integrationComparisons[0]);
    const laidOut = await layoutWorkflowGraph(unified, 'DOWN');
    const elapsed = performance.now() - t0;

    expect(laidOut.nodes.length).toBeGreaterThan(120);
    // Verify ELK produced non-trivial distinct coordinates
    const distinctYs = new Set(laidOut.nodes.map((n) => n.y));
    expect(distinctYs.size).toBeGreaterThan(20);
    expect(elapsed).toBeLessThan(8000);

    // Also verify scope collapse shrinks rendered graph cleanly
    const collapsed = buildSingleIntegrationGraph(
      v2.integrations[0],
      'explore',
      undefined,
      new Set(unified.collapsibleIds)
    );
    expect(collapsed.nodes.length).toBeLessThan(laidOut.nodes.length);
  });
});
