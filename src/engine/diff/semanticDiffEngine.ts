/**
 * Deterministic Semantic Comparison & Explainable Change Intelligence Engine
 * Compares Oracle Integration Cloud archives across activities, mappings,
 * connections, schemas, lookups, libraries, and raw/normalized source files.
 *
 * Framework-independent: runs cleanly in Browser, Web Worker, or Node/Vitest.
 */

import { diffLines, diffWords } from 'diff';
import type {
  ActivityDiffItem,
  ArchiveComparisonResult,
  ArchiveEntryRecord,
  CanonicalActivity,
  CanonicalIntegration,
  CanonicalMapping,
  ChangeIntelligenceFinding,
  ComparisonRulesConfig,
  FileDiffResult,
  IgnoredDifferenceRecord,
  IntegrationComparisonResult,
  MappingDiffResult,
  MappingRuleDiff,
  ParsedArchive,
  PropertyChange,
  RiskLevel,
  SourceLineDiffHunk,
} from '../model/canonical';
import { DEFAULT_COMPARISON_RULES } from '../model/canonical';
import { buildIgnoredRecordsForFile, normalizeSourceText } from './normalizer';

// ============================================================================
// Source Line & Word-Level Diff Builder (Myers Diff)
// ============================================================================

export function computeLineDiffHunks(
  beforeText: string,
  afterText: string,
  contextLines = 3
): { hunks: SourceLineDiffHunk[]; addedLines: number; removedLines: number } {
  if (beforeText === afterText) {
    return { hunks: [], addedLines: 0, removedLines: 0 };
  }

  const changes = diffLines(beforeText, afterText);
  type FlatLine = {
    type: 'context' | 'added' | 'removed';
    oldLineNumber?: number;
    newLineNumber?: number;
    content: string;
    wordChanges?: { value: string; added?: boolean; removed?: boolean }[];
  };

  const flat: FlatLine[] = [];
  let oldLine = 1;
  let newLine = 1;
  let addedLines = 0;
  let removedLines = 0;

  for (const part of changes) {
    const rawLines = part.value.replace(/\r\n/g, '\n').split('\n');
    // Remove trailing empty element created by trailing newline
    if (rawLines.length > 1 && rawLines[rawLines.length - 1] === '') {
      rawLines.pop();
    }
    for (const line of rawLines) {
      if (part.added) {
        addedLines++;
        flat.push({ type: 'added', newLineNumber: newLine++, content: line });
      } else if (part.removed) {
        removedLines++;
        flat.push({ type: 'removed', oldLineNumber: oldLine++, content: line });
      } else {
        flat.push({
          type: 'context',
          oldLineNumber: oldLine++,
          newLineNumber: newLine++,
          content: line,
        });
      }
    }
  }

  // Compute inline word diffs when a removed line is immediately followed by an added line
  for (let i = 0; i < flat.length - 1; i++) {
    if (flat[i].type === 'removed' && flat[i + 1].type === 'added') {
      const words = diffWords(flat[i].content, flat[i + 1].content);
      flat[i].wordChanges = words
        .filter((w) => !w.added)
        .map((w) => ({ value: w.value, removed: w.removed }));
      flat[i + 1].wordChanges = words
        .filter((w) => !w.removed)
        .map((w) => ({ value: w.value, added: w.added }));
      i++;
    }
  }

  // Group changed lines with surrounding context lines into hunks
  const changeIndices: number[] = [];
  flat.forEach((l, idx) => {
    if (l.type !== 'context') changeIndices.push(idx);
  });

  if (changeIndices.length === 0) {
    return { hunks: [], addedLines, removedLines };
  }

  const ranges: [number, number][] = [];
  for (const idx of changeIndices) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(flat.length - 1, idx + contextLines);
    if (ranges.length === 0 || start > ranges[ranges.length - 1][1] + 1) {
      ranges.push([start, end]);
    } else {
      ranges[ranges.length - 1][1] = end;
    }
  }

  const hunks: SourceLineDiffHunk[] = ranges.map(([start, end]) => {
    const slice = flat.slice(start, end + 1);
    const firstOld = slice.find((l) => l.oldLineNumber !== undefined)?.oldLineNumber ?? 1;
    const firstNew = slice.find((l) => l.newLineNumber !== undefined)?.newLineNumber ?? 1;
    const oldCount = slice.filter((l) => l.type !== 'added').length;
    const newCount = slice.filter((l) => l.type !== 'removed').length;
    return {
      oldStart: firstOld,
      oldLines: oldCount,
      newStart: firstNew,
      newLines: newCount,
      lines: slice,
    };
  });

  return { hunks, addedLines, removedLines };
}

// ============================================================================
// Activity Matching & Semantic Diffing
// ============================================================================

function compareActivityProperties(
  before: CanonicalActivity,
  after: CanonicalActivity,
  rules: ComparisonRulesConfig
): PropertyChange[] {
  const changes: PropertyChange[] = [];

  const checkField = (key: string, bVal?: string, aVal?: string) => {
    let bNorm = bVal ?? '';
    let aNorm = aVal ?? '';
    if (key === 'endpoint' && rules.ignoreEnvironmentEndpoints) {
      bNorm = normalizeSourceText(bNorm, rules).normalizedText;
      aNorm = normalizeSourceText(aNorm, rules).normalizedText;
    }
    if (bNorm !== aNorm) {
      changes.push({ key, before: bVal, after: aVal });
    }
  };

  checkField('adapterType', before.adapterType, after.adapterType);
  checkField('connectionId', before.connectionId, after.connectionId);
  checkField('operation', before.operation, after.operation);
  checkField('httpMethod', before.httpMethod, after.httpMethod);
  checkField('endpoint', before.endpoint, after.endpoint);
  checkField('conditionExpression', before.conditionExpression, after.conditionExpression);
  checkField('loopExpression', before.loopExpression, after.loopExpression);
  checkField('loopVariable', before.loopVariable, after.loopVariable);
  checkField('targetIntegrationCode', before.targetIntegrationCode, after.targetIntegrationCode);
  checkField('jsLibraryRef', before.jsLibraryRef, after.jsLibraryRef);
  checkField('jsFunctionName', before.jsFunctionName, after.jsFunctionName);
  checkField('logMessage', before.logMessage, after.logMessage);
  checkField('waitDuration', before.waitDuration, after.waitDuration);
  checkField('faultName', before.faultName, after.faultName);

  // Stage File config comparison
  if (before.stageFileConfig || after.stageFileConfig) {
    checkField('stageFile.operation', before.stageFileConfig?.operation, after.stageFileConfig?.operation);
    checkField('stageFile.fileName', before.stageFileConfig?.fileName, after.stageFileConfig?.fileName);
    checkField('stageFile.directory', before.stageFileConfig?.directory, after.stageFileConfig?.directory);
  }

  // Assignments comparison
  const bAssign = JSON.stringify(before.assignments ?? []);
  const aAssign = JSON.stringify(after.assignments ?? []);
  if (bAssign !== aAssign) {
    const bSummary = (before.assignments ?? []).map((a) => `${a.variable} = ${a.expression}`).join('; ');
    const aSummary = (after.assignments ?? []).map((a) => `${a.variable} = ${a.expression}`).join('; ');
    changes.push({ key: 'assignments', before: bSummary || '(none)', after: aSummary || '(none)' });
  }

  // Check custom attributes (excluding noisy xml:id / processor numbers when rules enabled)
  const ignoredPropKeys = new Set([
    'id',
    'name',
    'displayName',
    'refUri',
    'trackingRefUri',
    'xRestrict',
    'mappingRef',
    'condition',
    'test',
    'operation',
    'endpoint',
    'httpMethod',
    'repeatingElement',
    'currentElementName',
    'connectionId',
    'targetIntegration',
    'library',
    'function',
    'message',
    'duration',
    'faultName',
    'fileName',
    'directory',
    'schemaRef',
  ]);
  const allKeys = new Set([
    ...Object.keys(before.properties),
    ...Object.keys(after.properties),
  ]);
  for (const k of allKeys) {
    if (ignoredPropKeys.has(k)) continue;
    if (rules.ignoreTimestamps && /time|date|stamp/i.test(k)) continue;
    if (rules.ignoreGeneratedXmlIds && /id$/i.test(k)) continue;
    const bv = (before.properties[k] ?? '').trim();
    const av = (after.properties[k] ?? '').trim();
    if (bv !== av) {
      changes.push({ key: `property.${k}`, before: bv || '(empty)', after: av || '(empty)' });
    }
  }

  return changes;
}

function assessActivityRisk(
  status: ActivityDiffItem['status'],
  before: CanonicalActivity | undefined,
  after: CanonicalActivity | undefined,
  propChanges: PropertyChange[],
  sequenceChanged: boolean,
  parentChanged: boolean
): { risk: RiskLevel; rules: string[] } {
  const act = after || before;
  const rules: string[] = [];
  let risk: RiskLevel = 'low';

  const bump = (level: RiskLevel, ruleCode: string) => {
    rules.push(ruleCode);
    const order: RiskLevel[] = ['noise', 'low', 'medium', 'high', 'critical'];
    if (order.indexOf(level) > order.indexOf(risk)) {
      risk = level;
    }
  };

  if (status === 'unchanged') return { risk: 'noise', rules: [] };

  if (act?.kind === 'trigger' && (status === 'removed' || propChanges.some((p) => ['endpoint', 'httpMethod', 'operation'].includes(p.key)))) {
    bump('critical', 'API_CONTRACT_BREAKING');
  }
  if ((act?.kind === 'catch' || act?.kind === 'catchAll') && status === 'removed') {
    bump('critical', 'FAULT_HANDLER_REMOVED');
  }
  if (act?.kind === 'invoke' && status === 'removed') {
    bump('high', 'EXTERNAL_INVOKE_REMOVED');
  }
  if (propChanges.some((p) => p.key === 'conditionExpression')) {
    bump('high', 'CONDITIONAL_BRANCH_ALTERED');
  }
  if (propChanges.some((p) => p.key === 'loopExpression' || p.key === 'loopVariable')) {
    bump('high', 'LOOP_ITERATION_CHANGED');
  }
  if (propChanges.some((p) => ['endpoint', 'connectionId', 'operation', 'httpMethod'].includes(p.key))) {
    bump('high', 'CONNECTION_OR_ENDPOINT_CHANGED');
  }
  if (act?.kind === 'callIntegration' && (status === 'added' || status === 'removed' || propChanges.length > 0)) {
    bump('high', 'CHILD_INTEGRATION_DEPENDENCY_CHANGED');
  }
  if (status === 'added' && (act?.kind === 'invoke' || act?.kind === 'parallel' || act?.kind === 'switch')) {
    bump('medium', 'CONTROL_FLOW_OR_INVOKE_ADDED');
  }
  if (status === 'removed') {
    bump('medium', 'ACTIVITY_REMOVED');
  }
  if (status === 'moved' || sequenceChanged || parentChanged) {
    bump('medium', 'EXECUTION_SEQUENCE_CHANGED');
  }
  if (status === 'renamed') {
    bump('low', 'ACTIVITY_RENAMED');
  }
  if (propChanges.some((p) => p.key === 'assignments')) {
    bump('medium', 'VARIABLE_ASSIGNMENT_MODIFIED');
  }
  if (act?.kind === 'logger' && rules.length === 0) {
    bump('low', 'LOGGING_TELEMETRY_CHANGED');
  }
  if (rules.length === 0) {
    bump('medium', 'ACTIVITY_CONFIGURATION_MODIFIED');
  }

  return { risk, rules };
}

function compareActivities(
  beforeActs: CanonicalActivity[],
  afterActs: CanonicalActivity[],
  rules: ComparisonRulesConfig,
  beforeModifiedMapIds: Set<string>,
  afterModifiedMapIds: Set<string>
): ActivityDiffItem[] {
  const matchedBefore = new Set<string>();
  const matchedAfter = new Set<string>();
  const diffs: ActivityDiffItem[] = [];

  const afterByStructuralKey = new Map<string, CanonicalActivity[]>();
  for (const a of afterActs) {
    const list = afterByStructuralKey.get(a.structuralKey) ?? [];
    list.push(a);
    afterByStructuralKey.set(a.structuralKey, list);
  }

  const registerPair = (
    b: CanonicalActivity,
    a: CanonicalActivity,
    baseStatus: ActivityDiffItem['status'],
    confidence: number,
    reason: string
  ) => {
    matchedBefore.add(b.id);
    matchedAfter.add(a.id);

    const propChanges = compareActivityProperties(b, a, rules);
    const hasMapChange =
      (b.kind === 'map' && beforeModifiedMapIds.has(b.id)) ||
      (a.kind === 'map' && afterModifiedMapIds.has(a.id));
    if (hasMapChange) {
      propChanges.push({
        key: 'xsltMapping',
        before: b.mappingFilePath?.split('/').pop() || 'Previous XSLT',
        after: a.mappingFilePath?.split('/').pop() || 'Updated XSLT (rules modified)',
      });
    }

    // Only treat orderIndex shift as a real move if it wasn't just pushed down by an inserted/deleted sibling!
    const parentPathB = b.structuralKey.slice(0, b.structuralKey.lastIndexOf('/'));
    const parentPathA = a.structuralKey.slice(0, a.structuralKey.lastIndexOf('/'));
    const parentChanged = parentPathB !== parentPathA;
    const sequenceChanged = parentChanged;

    let finalStatus = baseStatus;
    if (baseStatus === 'unchanged') {
      if (propChanges.length > 0) finalStatus = 'modified';
      else if ((sequenceChanged || parentChanged) && rules.detectMoves) finalStatus = 'moved';
    }

    const { risk, rules: riskRules } = assessActivityRisk(
      finalStatus,
      b,
      a,
      propChanges,
      sequenceChanged,
      parentChanged
    );

    let summary = `${a.name} (${a.kind})`;
    if (finalStatus === 'renamed') {
      summary = `Renamed from "${b.name}" to "${a.name}"${propChanges.length > 0 ? ` with ${propChanges.length} config change(s)` : ''}`;
    } else if (finalStatus === 'moved') {
      summary = `Reordered / moved "${a.name}" (position ${b.orderIndex + 1} → ${a.orderIndex + 1})`;
    } else if (finalStatus === 'modified') {
      summary = `Modified ${propChanges.map((p) => p.key).join(', ')}`;
    } else {
      summary = 'No functional changes detected';
    }

    diffs.push({
      id: `adiff_${b.id}_${a.id}`,
      status: finalStatus,
      before: b,
      after: a,
      matchConfidence: confidence,
      matchReason: reason,
      propertyChanges: propChanges,
      sequenceChanged,
      parentChanged,
      risk,
      riskRules,
      summary,
    });
  };

  // Pass 1: Exact structural key match (same parent scope, kind, and name)
  for (const b of beforeActs) {
    const candidates = afterByStructuralKey.get(b.structuralKey);
    if (candidates && candidates.length > 0) {
      const match = candidates.find((c) => !matchedAfter.has(c.id));
      if (match) {
        registerPair(b, match, 'unchanged', 1.0, 'Exact structural path, type, and name match');
      }
    }
  }

  // Pass 2: Move / Reorder detection (same kind + exact name, different parent or sequence position)
  if (rules.detectMoves) {
    for (const b of beforeActs) {
      if (matchedBefore.has(b.id)) continue;
      const match = afterActs.find(
        (a) => !matchedAfter.has(a.id) && a.kind === b.kind && a.name === b.name
      );
      if (match) {
        registerPair(b, match, 'moved', 0.92, 'Matched by activity type and name at new structural location');
      }
    }
  }

  // Pass 3: Rename detection (same parent path + kind + adapter/operation/connection OR unique kind at same slot)
  if (rules.detectRenames) {
    for (const b of beforeActs) {
      if (matchedBefore.has(b.id)) continue;
      const parentB = b.structuralKey.slice(0, b.structuralKey.lastIndexOf('/'));
      const match = afterActs.find((a) => {
        if (matchedAfter.has(a.id) || a.kind !== b.kind) return false;
        const parentA = a.structuralKey.slice(0, a.structuralKey.lastIndexOf('/'));
        if (parentA !== parentB) return false;
        // Strong match on connection + operation or adapter + operation
        if (b.connectionId && a.connectionId && b.connectionId === a.connectionId && b.operation === a.operation) {
          return true;
        }
        if (b.targetIntegrationCode && b.targetIntegrationCode === a.targetIntegrationCode) {
          return true;
        }
        if (b.jsFunctionName && b.jsFunctionName === a.jsFunctionName) {
          return true;
        }
        // Same sibling index & kind with similar adapter/type
        if (b.orderIndex === a.orderIndex && b.adapterType === a.adapterType) {
          return true;
        }
        return false;
      });
      if (match) {
        registerPair(
          b,
          match,
          'renamed',
          0.84,
          `Matched by identical scope, activity kind (${b.kind}), and operational signature`
        );
      }
    }
  }

  // Pass 4: Remaining unmatched before -> Removed
  for (const b of beforeActs) {
    if (matchedBefore.has(b.id)) continue;
    const { risk, rules: riskRules } = assessActivityRisk('removed', b, undefined, [], false, false);
    diffs.push({
      id: `adiff_rem_${b.id}`,
      status: 'removed',
      before: b,
      matchConfidence: 1.0,
      matchReason: 'Present only in original archive',
      propertyChanges: [],
      sequenceChanged: false,
      parentChanged: false,
      risk,
      riskRules,
      summary: `Removed ${b.kind} activity "${b.name}"`,
    });
  }

  // Pass 5: Remaining unmatched after -> Added
  for (const a of afterActs) {
    if (matchedAfter.has(a.id)) continue;
    const { risk, rules: riskRules } = assessActivityRisk('added', undefined, a, [], false, false);
    diffs.push({
      id: `adiff_add_${a.id}`,
      status: 'added',
      after: a,
      matchConfidence: 1.0,
      matchReason: 'Present only in updated archive',
      propertyChanges: [],
      sequenceChanged: false,
      parentChanged: false,
      risk,
      riskRules,
      summary: `Added ${a.kind} activity "${a.name}"`,
    });
  }

  return diffs;
}

// ============================================================================
// Mapping Intelligence Diff Engine
// ============================================================================

function compareMappings(
  beforeMaps: CanonicalMapping[],
  afterMaps: CanonicalMapping[],
  rules: ComparisonRulesConfig
): {
  mappingDiffs: MappingDiffResult[];
  beforeModifiedMapIds: Set<string>;
  afterModifiedMapIds: Set<string>;
} {
  const beforeModifiedMapIds = new Set<string>();
  const afterModifiedMapIds = new Set<string>();
  const results: MappingDiffResult[] = [];
  const matchedAfter = new Set<string>();

  const normalizeExpr = (expr: string): string => {
    if (!rules.ignoreNamespacePrefixes) return expr.trim();
    return expr
      .replace(/\b(orajs|nsmpr|nssrcmpr|nstrgmpr)\d+:/g, '$1N:')
      .replace(/\s+/g, ' ')
      .trim();
  };

  for (const bm of beforeMaps) {
    const am = afterMaps.find(
      (cand) =>
        !matchedAfter.has(cand.filePath) &&
        ((bm.linkedActivityName && cand.linkedActivityName === bm.linkedActivityName) ||
          cand.normalizedPath === bm.normalizedPath ||
          cand.name === bm.name)
    );

    if (!am) {
      if (bm.linkedActivityId) beforeModifiedMapIds.add(bm.linkedActivityId);
      results.push({
        id: `mdiff_rem_${bm.id}`,
        mappingName: bm.name,
        beforePath: bm.filePath,
        linkedActivityId: bm.linkedActivityId,
        linkedActivityName: bm.linkedActivityName,
        status: 'removed',
        ruleDiffs: bm.fieldRules.map((r) => ({
          id: `mr_rem_${r.id}`,
          targetPath: r.targetPath,
          status: 'removed',
          before: r,
          changes: ['Mapping file removed'],
          risk: 'high',
          semanticEquivalenceNote: 'Target field mapping removed along with XSLT stylesheet.',
        })),
        addedCount: 0,
        removedCount: bm.fieldRules.length,
        modifiedCount: 0,
        unchangedCount: 0,
        lookupChanges: bm.lookupsReferenced.map((l) => `Removed lookup reference: ${l.lookupName}`),
        staticAnalysisDisclaimer:
          'Static XSLT structural extraction. Runtime behavior depends on source payloads and OIC engine context.',
      });
      continue;
    }

    matchedAfter.add(am.filePath);
    const ruleDiffs: MappingRuleDiff[] = [];
    const matchedAfterRules = new Set<string>();
    let addedCount = 0;
    let removedCount = 0;
    let modifiedCount = 0;
    let unchangedCount = 0;

    for (const br of bm.fieldRules) {
      const ar = am.fieldRules.find(
        (c) => !matchedAfterRules.has(c.id) && c.targetPath === br.targetPath
      );
      if (!ar) {
        removedCount++;
        ruleDiffs.push({
          id: `mr_rem_${br.id}`,
          targetPath: br.targetPath,
          status: 'removed',
          before: br,
          changes: [`Removed mapping for target field "${br.targetPath}"`],
          risk: 'high',
          semanticEquivalenceNote: 'Field is no longer populated by this XSLT template.',
        });
        continue;
      }

      matchedAfterRules.add(ar.id);
      const changes: string[] = [];
      const bExpr = normalizeExpr(br.xpathExpression);
      const aExpr = normalizeExpr(ar.xpathExpression);

      if (bExpr !== aExpr) {
        changes.push(`XPath changed: "${br.xpathExpression}" → "${ar.xpathExpression}"`);
      }
      if ((br.conditionExpression ?? '') !== (ar.conditionExpression ?? '')) {
        changes.push(
          `Condition changed: "${br.conditionExpression ?? 'unconditional'}" → "${ar.conditionExpression ?? 'unconditional'}"`
        );
      }
      if ((br.defaultValue ?? '') !== (ar.defaultValue ?? '')) {
        changes.push(
          `Default value changed: "${br.defaultValue ?? '(none)'}" → "${ar.defaultValue ?? '(none)'}"`
        );
      }
      if ((br.forEachContext ?? '') !== (ar.forEachContext ?? '')) {
        changes.push(
          `Loop context changed: "${br.forEachContext ?? '(root)'}" → "${ar.forEachContext ?? '(root)'}"`
        );
      }

      if (changes.length > 0) {
        modifiedCount++;
        const hasLookupDelta =
          JSON.stringify(br.lookupRefs.map((l) => l.rawExpression)) !==
          JSON.stringify(ar.lookupRefs.map((l) => l.rawExpression));
        ruleDiffs.push({
          id: `mr_mod_${br.id}_${ar.id}`,
          targetPath: ar.targetPath,
          status: 'modified',
          before: br,
          after: ar,
          changes,
          risk: hasLookupDelta || br.isConditional !== ar.isConditional || ar.isCalculation ? 'high' : 'medium',
          semanticEquivalenceNote:
            'XPath expressions differ textually; static analysis cannot prove semantic equivalence: verify with representative payloads.',
        });
      } else {
        unchangedCount++;
        ruleDiffs.push({
          id: `mr_eq_${br.id}_${ar.id}`,
          targetPath: ar.targetPath,
          status: 'unchanged',
          before: br,
          after: ar,
          changes: [],
          risk: 'noise',
          semanticEquivalenceNote: 'Normalized XPath and conditional guard match.',
        });
      }
    }

    for (const ar of am.fieldRules) {
      if (matchedAfterRules.has(ar.id)) continue;
      addedCount++;
      ruleDiffs.push({
        id: `mr_add_${ar.id}`,
        targetPath: ar.targetPath,
        status: 'added',
        after: ar,
        changes: [`Added mapping for target field "${ar.targetPath}" = ${ar.xpathExpression}`],
        risk: 'medium',
        semanticEquivalenceNote: 'New target field transformation added.',
      });
    }

    const beforeLookupNames = new Set(bm.lookupsReferenced.map((l) => l.lookupName));
    const afterLookupNames = new Set(am.lookupsReferenced.map((l) => l.lookupName));
    const lookupChanges: string[] = [];
    for (const l of afterLookupNames) {
      if (!beforeLookupNames.has(l)) lookupChanges.push(`Added lookup reference: ${l}`);
    }
    for (const l of beforeLookupNames) {
      if (!afterLookupNames.has(l)) lookupChanges.push(`Removed lookup reference: ${l}`);
    }

    const hasChanges = addedCount + removedCount + modifiedCount > 0 || lookupChanges.length > 0;
    if (hasChanges) {
      if (bm.linkedActivityId) beforeModifiedMapIds.add(bm.linkedActivityId);
      if (am.linkedActivityId) afterModifiedMapIds.add(am.linkedActivityId);
    }

    results.push({
      id: `mdiff_${bm.id}_${am.id}`,
      mappingName: am.name,
      beforePath: bm.filePath,
      afterPath: am.filePath,
      linkedActivityId: am.linkedActivityId || bm.linkedActivityId,
      linkedActivityName: am.linkedActivityName || bm.linkedActivityName,
      status: hasChanges ? 'modified' : 'unchanged',
      ruleDiffs,
      addedCount,
      removedCount,
      modifiedCount,
      unchangedCount,
      lookupChanges,
      staticAnalysisDisclaimer:
        'Static XSLT/XPath extraction compares normalized expressions, lookup bindings, and conditional wrappers. Full semantic equivalence requires payload-driven XSLT execution testing.',
    });
  }

  // Newly added mapping files
  for (const am of afterMaps) {
    if (matchedAfter.has(am.filePath)) continue;
    if (am.linkedActivityId) afterModifiedMapIds.add(am.linkedActivityId);
    results.push({
      id: `mdiff_add_${am.id}`,
      mappingName: am.name,
      afterPath: am.filePath,
      linkedActivityId: am.linkedActivityId,
      linkedActivityName: am.linkedActivityName,
      status: 'added',
      ruleDiffs: am.fieldRules.map((r) => ({
        id: `mr_add_${r.id}`,
        targetPath: r.targetPath,
        status: 'added',
        after: r,
        changes: [`New mapping file adds target "${r.targetPath}"`],
        risk: 'medium',
        semanticEquivalenceNote: 'New XSLT transformation stylesheet.',
      })),
      addedCount: am.fieldRules.length,
      removedCount: 0,
      modifiedCount: 0,
      unchangedCount: 0,
      lookupChanges: am.lookupsReferenced.map((l) => `New lookup reference: ${l.lookupName}`),
      staticAnalysisDisclaimer:
        'Static XSLT structural extraction. Verify transformation output against target XSD/JSON contract.',
    });
  }

  return { mappingDiffs: results, beforeModifiedMapIds, afterModifiedMapIds };
}

// ============================================================================
// Source File Diff Engine (Raw + Normalized + Activity Linkage)
// ============================================================================

function compareSourceFiles(
  beforeFiles: ArchiveEntryRecord[],
  afterFiles: ArchiveEntryRecord[],
  beforeInt: CanonicalIntegration | undefined,
  afterInt: CanonicalIntegration | undefined,
  rules: ComparisonRulesConfig
): { fileDiffs: FileDiffResult[]; ignored: IgnoredDifferenceRecord[] } {
  const fileDiffs: FileDiffResult[] = [];
  const ignored: IgnoredDifferenceRecord[] = [];
  const matchedAfter = new Set<string>();

  const findLinkedActivities = (filePath?: string): string[] => {
    if (!filePath) return [];
    const ids = new Set<string>();
    for (const act of [...(beforeInt?.flatActivities ?? []), ...(afterInt?.flatActivities ?? [])]) {
      if (act.evidence.filePath === filePath || act.mappingFilePath === filePath) {
        ids.add(act.id);
      }
    }
    return Array.from(ids);
  };

  for (const bf of beforeFiles) {
    const af = afterFiles.find(
      (c) => !matchedAfter.has(c.path) && c.normalizedPath === bf.normalizedPath
    );

    if (!af) {
      const hunksRes = bf.textContent ? computeLineDiffHunks(bf.textContent, '') : { hunks: [], addedLines: 0, removedLines: 0 };
      fileDiffs.push({
        id: `fdiff_rem_${bf.normalizedPath}`,
        normalizedPath: bf.normalizedPath,
        beforePath: bf.path,
        category: bf.category,
        status: bf.parseStatus === 'unsupported' ? 'unsupported' : 'removed',
        beforeHash: bf.sha256,
        beforeContent: bf.textContent,
        hunks: hunksRes.hunks,
        normalizedHunks: hunksRes.hunks,
        addedLines: 0,
        removedLines: hunksRes.removedLines,
        linkedActivityIds: findLinkedActivities(bf.path),
        ignoredNoise: [],
        notes: bf.notes,
      });
      continue;
    }

    matchedAfter.add(af.path);

    if (!bf.isText || !af.isText || bf.parseStatus === 'unsupported' || af.parseStatus === 'unsupported') {
      const sameHash = bf.sha256 === af.sha256;
      fileDiffs.push({
        id: `fdiff_bin_${bf.normalizedPath}`,
        normalizedPath: bf.normalizedPath,
        beforePath: bf.path,
        afterPath: af.path,
        category: bf.category,
        status: 'unsupported',
        beforeHash: bf.sha256,
        afterHash: af.sha256,
        hunks: [],
        normalizedHunks: [],
        addedLines: 0,
        removedLines: 0,
        linkedActivityIds: [],
        ignoredNoise: [],
        notes: sameHash
          ? 'Unsupported binary artifact (identical SHA-256 hash, contents not semantically inspected).'
          : 'Unsupported binary artifact with DIFFERENT SHA-256 hash: manual inspection required!',
      });
      continue;
    }

    const bText = bf.textContent ?? '';
    const aText = af.textContent ?? '';
    const bNorm = normalizeSourceText(bText, rules);
    const aNorm = normalizeSourceText(aText, rules);

    const fileIgnored = buildIgnoredRecordsForFile(af.path, bText, aText, bNorm, aNorm);
    const rawDiff = computeLineDiffHunks(bText, aText);
    const normDiff = computeLineDiffHunks(bNorm.normalizedText, aNorm.normalizedText);

    let status: FileDiffResult['status'] = 'unchanged';
    if (bText === aText) {
      status = 'unchanged';
    } else if (bNorm.normalizedText === aNorm.normalizedText) {
      status = 'noise-only';
      ignored.push(...fileIgnored);
    } else {
      status = 'modified';
      if (fileIgnored.length > 0) ignored.push(...fileIgnored);
    }

    fileDiffs.push({
      id: `fdiff_${bf.normalizedPath}`,
      normalizedPath: bf.normalizedPath,
      beforePath: bf.path,
      afterPath: af.path,
      category: af.category,
      status,
      beforeHash: bf.sha256,
      afterHash: af.sha256,
      beforeContent: bText,
      afterContent: aText,
      normalizedBeforeContent: bNorm.normalizedText,
      normalizedAfterContent: aNorm.normalizedText,
      hunks: rawDiff.hunks,
      normalizedHunks: normDiff.hunks,
      addedLines: normDiff.addedLines || rawDiff.addedLines,
      removedLines: normDiff.removedLines || rawDiff.removedLines,
      linkedActivityIds: Array.from(
        new Set([...findLinkedActivities(bf.path), ...findLinkedActivities(af.path)])
      ),
      ignoredNoise: fileIgnored,
    });
  }

  for (const af of afterFiles) {
    if (matchedAfter.has(af.path)) continue;
    const hunksRes = af.textContent ? computeLineDiffHunks('', af.textContent) : { hunks: [], addedLines: 0, removedLines: 0 };
    fileDiffs.push({
      id: `fdiff_add_${af.normalizedPath}`,
      normalizedPath: af.normalizedPath,
      afterPath: af.path,
      category: af.category,
      status: af.parseStatus === 'unsupported' ? 'unsupported' : 'added',
      afterHash: af.sha256,
      afterContent: af.textContent,
      hunks: hunksRes.hunks,
      normalizedHunks: hunksRes.hunks,
      addedLines: hunksRes.addedLines,
      removedLines: 0,
      linkedActivityIds: findLinkedActivities(af.path),
      ignoredNoise: [],
      notes: af.notes,
    });
  }

  return { fileDiffs, ignored };
}

// ============================================================================
// Change Intelligence Synthesis (Deterministic Explanations + Test Guidance)
// ============================================================================

const RULE_DESCRIPTIONS: Record<string, string> = {
  API_CONTRACT_BREAKING: 'Inbound trigger endpoint, verb, or operation changed: may break upstream callers.',
  FAULT_HANDLER_REMOVED: 'Fault/exception handler removed: unhandled runtime faults may propagate to callers.',
  EXTERNAL_INVOKE_REMOVED: 'Outbound adapter invocation removed: downstream system will no longer receive calls.',
  CONDITIONAL_BRANCH_ALTERED: 'Routing condition expression modified: execution path selection will change for boundary inputs.',
  LOOP_ITERATION_CHANGED: 'Loop collection or iterator modified: batch cardinality and downstream load may shift.',
  CONNECTION_OR_ENDPOINT_CHANGED: 'Adapter connection, endpoint URL, or operation modified.',
  CHILD_INTEGRATION_DEPENDENCY_CHANGED: 'Child integration call added, removed, or re-targeted.',
  CONTROL_FLOW_OR_INVOKE_ADDED: 'New control flow or external invoke introduced into orchestration.',
  ACTIVITY_REMOVED: 'Orchestration step removed from execution graph.',
  EXECUTION_SEQUENCE_CHANGED: 'Activity reordered or relocated across orchestration scopes.',
  ACTIVITY_RENAMED: 'Activity display identifier renamed while retaining operational signature.',
  VARIABLE_ASSIGNMENT_MODIFIED: 'Data stitch or variable assignment expression altered.',
  LOGGING_TELEMETRY_CHANGED: 'Activity stream log statement changed.',
  ACTIVITY_CONFIGURATION_MODIFIED: 'Activity configuration property modified.',
  MAPPING_FIELD_REMOVED: 'Target XSLT field mapping removed: downstream consumers may receive null/missing elements.',
  MAPPING_XPATH_MODIFIED: 'XSLT transformation expression, condition, or lookup call changed.',
  MAPPING_FIELD_ADDED: 'New target XSLT field populated in payload.',
  SCHEMA_CONTRACT_CHANGED: 'WSDL/XSD/JSON schema elements or operations changed.',
  CONNECTION_SECURITY_CHANGED: 'Connection security policy or credential configuration modified.',
  CONNECTION_ENDPOINT_DRIFT: 'Connection endpoint URL differs across archives/environments.',
};

function buildFindingsForIntegration(
  integrationCode: string,
  activityDiffs: ActivityDiffItem[],
  mappingDiffs: MappingDiffResult[],
  fileDiffs: FileDiffResult[]
): ChangeIntelligenceFinding[] {
  const findings: ChangeIntelligenceFinding[] = [];
  let fIdx = 0;

  // 1. Activity-level findings
  for (const ad of activityDiffs) {
    if (ad.status === 'unchanged') continue;
    const act = ad.after || ad.before!;
    fIdx++;

    const category: ChangeIntelligenceFinding['category'] =
      act.kind === 'catch' || act.kind === 'catchAll' || act.kind === 'throw'
        ? 'fault-handling'
        : act.kind === 'map'
        ? 'mapping'
        : act.kind === 'callIntegration'
        ? 'dependency'
        : 'orchestration';

    const prevVals =
      ad.status === 'renamed'
        ? ad.before?.name
        : ad.propertyChanges.length > 0
        ? ad.propertyChanges.map((p) => `${p.key}: ${p.before ?? '(none)'}`).join(' | ')
        : ad.before
        ? `${ad.before.kind} "${ad.before.name}" (pos ${ad.before.orderIndex + 1})`
        : undefined;

    const currVals =
      ad.status === 'renamed'
        ? ad.after?.name
        : ad.propertyChanges.length > 0
        ? ad.propertyChanges.map((p) => `${p.key}: ${p.after ?? '(none)'}`).join(' | ')
        : ad.after
        ? `${ad.after.kind} "${ad.after.name}" (pos ${ad.after.orderIndex + 1})`
        : undefined;

    const tests: string[] = [];
    if (ad.riskRules.includes('CONDITIONAL_BRANCH_ALTERED')) {
      tests.push(`Execute boundary test payloads immediately below, at, and above the new condition: ${act.conditionExpression || 'switch branch'}.`);
    }
    if (ad.riskRules.includes('FAULT_HANDLER_REMOVED')) {
      tests.push(`Simulate downstream fault/timeout inside scope to verify error propagation and alert behavior.`);
    }
    if (ad.riskRules.includes('API_CONTRACT_BREAKING')) {
      tests.push(`Validate all upstream API consumers against updated trigger contract (${act.httpMethod || ''} ${act.endpoint || act.operation || ''}).`);
    }
    if (ad.riskRules.includes('CONNECTION_OR_ENDPOINT_CHANGED')) {
      tests.push(`Verify target connection connectivity, OAuth/credentials, and firewall allow-listing in target OIC environment.`);
    }
    if (ad.riskRules.includes('EXECUTION_SEQUENCE_CHANGED')) {
      tests.push(`Verify state dependencies between preceding and succeeding steps after reordering "${act.name}".`);
    }
    if (tests.length === 0) {
      tests.push(`Run end-to-end integration test covering activity "${act.name}" and inspect OIC Activity Stream trace.`);
    }

    findings.push({
      id: `find_${integrationCode}_${fIdx}`,
      category,
      status: ad.status,
      risk: ad.risk,
      triggeredRules: ad.riskRules.map((code) => ({
        code,
        description: RULE_DESCRIPTIONS[code] || code,
      })),
      title: `${ad.status.toUpperCase()}: ${act.name} (${act.kind})`,
      whatChanged: ad.summary,
      whereChanged: `${integrationCode} → ${act.structuralKey}`,
      previousValue: prevVals,
      currentValue: currVals,
      activityId: act.id,
      activityName: act.name,
      integrationCode,
      evidence: act.evidence,
      functionalImpact:
        ad.risk === 'critical'
          ? 'Potential breaking behavioral or contract change affecting callers or fault recovery.'
          : ad.risk === 'high'
          ? 'Direct change to routing, external invocations, iteration, or payload transformation logic.'
          : ad.risk === 'medium'
          ? 'Structural orchestration or configuration change affecting runtime execution path.'
          : 'Low-risk operational, naming, or telemetry update.',
      migrationConsiderations:
        act.connectionId
          ? `Ensure connection "${act.connectionId}" is configured and tested in target environment before activating.`
          : 'Confirm no active in-flight instances depend on prior orchestration step semantics.',
      recommendedTests: tests,
    });
  }

  // 2. Mapping rule findings
  for (const md of mappingDiffs) {
    if (md.status === 'unchanged') continue;
    for (const rd of md.ruleDiffs) {
      if (rd.status === 'unchanged') continue;
      fIdx++;
      const ruleCode =
        rd.status === 'removed'
          ? 'MAPPING_FIELD_REMOVED'
          : rd.status === 'added'
          ? 'MAPPING_FIELD_ADDED'
          : 'MAPPING_XPATH_MODIFIED';
      findings.push({
        id: `find_${integrationCode}_map_${fIdx}`,
        category: 'mapping',
        status: rd.status,
        risk: rd.risk,
        triggeredRules: [{ code: ruleCode, description: RULE_DESCRIPTIONS[ruleCode] }],
        title: `MAPPING ${rd.status.toUpperCase()}: ${rd.targetPath}`,
        whatChanged: rd.changes.join('; '),
        whereChanged: `${md.mappingName} (${md.linkedActivityName || 'XSLT'}) → ${rd.targetPath}`,
        previousValue: rd.before?.xpathExpression,
        currentValue: rd.after?.xpathExpression,
        activityId: md.linkedActivityId,
        activityName: md.linkedActivityName,
        integrationCode,
        evidence: {
          filePath: md.afterPath || md.beforePath || md.mappingName,
          startLine: rd.after?.lineNumber || rd.before?.lineNumber,
          endLine: rd.after?.lineNumber || rd.before?.lineNumber,
        },
        functionalImpact:
          rd.status === 'removed'
            ? `Target field "${rd.targetPath}" is no longer mapped; downstream schema validation may fail if field is mandatory.`
            : `Transformation logic for "${rd.targetPath}" changed; verify output payload formatting and null/edge handling.`,
        migrationConsiderations:
          rd.after?.lookupRefs.length
            ? `Verify DVM lookup(s) ${rd.after.lookupRefs.map((l) => l.lookupName).join(', ')} contain target-environment rows.`
            : 'Validate transformed payload against target adapter schema.',
        recommendedTests: [
          `Compare transformed output for "${rd.targetPath}" with representative sample payloads (including null/empty and boundary values).`,
          rd.semanticEquivalenceNote,
        ],
      });
    }
  }

  // 3. Schema / WSDL / XSD findings
  for (const fd of fileDiffs) {
    if (
      (fd.category === 'wsdl' || fd.category === 'xsd' || fd.category === 'json-schema') &&
      (fd.status === 'modified' || fd.status === 'added' || fd.status === 'removed')
    ) {
      fIdx++;
      findings.push({
        id: `find_${integrationCode}_schema_${fIdx}`,
        category: 'schema',
        status: fd.status === 'modified' ? 'modified' : fd.status === 'added' ? 'added' : 'removed',
        risk: fd.status === 'removed' ? 'critical' : 'high',
        triggeredRules: [
          { code: 'SCHEMA_CONTRACT_CHANGED', description: RULE_DESCRIPTIONS.SCHEMA_CONTRACT_CHANGED },
        ],
        title: `SCHEMA ${fd.status.toUpperCase()}: ${fd.normalizedPath.split('/').pop()}`,
        whatChanged: `Contract file ${fd.status} (+${fd.addedLines} / -${fd.removedLines} lines).`,
        whereChanged: fd.afterPath || fd.beforePath || fd.normalizedPath,
        integrationCode,
        evidence: { filePath: fd.afterPath || fd.beforePath || fd.normalizedPath },
        functionalImpact: 'Schema or API contract changed; dependent XSLT mappings and API consumers may be affected.',
        migrationConsiderations: 'Coordinate schema version rollout with upstream producers and downstream consumers.',
        recommendedTests: ['Run contract validation tests against updated WSDL/XSD/JSON payload samples.'],
      });
    }
  }

  // Sort findings by risk severity (critical -> high -> medium -> low)
  const riskRank: Record<RiskLevel, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
    noise: 4,
  };
  findings.sort((a, b) => riskRank[a.risk] - riskRank[b.risk]);

  return findings;
}

// ============================================================================
// Master Archive Comparison Entry Point
// ============================================================================

export function compareParsedArchives(
  beforeArchive: ParsedArchive,
  afterArchive: ParsedArchive,
  rules: ComparisonRulesConfig = DEFAULT_COMPARISON_RULES
): ArchiveComparisonResult {
  const startedAt = performance.now();

  const integrationComparisons: IntegrationComparisonResult[] = [];
  const matchedAfterInts = new Set<string>();
  const allFindings: ChangeIntelligenceFinding[] = [];
  const allIgnored: IgnoredDifferenceRecord[] = [];
  const unsupportedLimitations: string[] = [];

  // Record any unsupported or corrupted entries across BOTH archives so we never falsely claim identical
  for (const u of beforeArchive.unsupportedEntries) {
    unsupportedLimitations.push(`[Original] Unsupported artifact not semantically parsed: ${u.path} (${u.notes || 'binary'})`);
  }
  for (const u of afterArchive.unsupportedEntries) {
    unsupportedLimitations.push(`[Updated] Unsupported artifact not semantically parsed: ${u.path} (${u.notes || 'binary'})`);
  }
  for (const c of beforeArchive.corruptedEntries) {
    unsupportedLimitations.push(`[Original] Corrupted/unparseable entry: ${c.path} (${c.notes || 'parse error'})`);
  }
  for (const c of afterArchive.corruptedEntries) {
    unsupportedLimitations.push(`[Updated] Corrupted/unparseable entry: ${c.path} (${c.notes || 'parse error'})`);
  }

  // Match integrations by code (or single-to-single fallback for IAR vs IAR renames)
  const compareIntegrationPair = (
    bInt: CanonicalIntegration | undefined,
    aInt: CanonicalIntegration | undefined
  ) => {
    const code = aInt?.code || bInt?.code || 'UNKNOWN';
    const name = aInt?.name || bInt?.name || code;

    const { mappingDiffs, beforeModifiedMapIds, afterModifiedMapIds } = compareMappings(
      bInt?.mappings ?? [],
      aInt?.mappings ?? [],
      rules
    );
    const activityDiffs = compareActivities(
      bInt?.flatActivities ?? [],
      aInt?.flatActivities ?? [],
      rules,
      beforeModifiedMapIds,
      afterModifiedMapIds
    );
    const { fileDiffs, ignored } = compareSourceFiles(
      bInt?.sourceFiles ?? [],
      aInt?.sourceFiles ?? [],
      bInt,
      aInt,
      rules
    );
    const findings = buildFindingsForIntegration(code, activityDiffs, mappingDiffs, fileDiffs);

    const addedActivities = activityDiffs.filter((d) => d.status === 'added').length;
    const removedActivities = activityDiffs.filter((d) => d.status === 'removed').length;
    const modifiedActivities = activityDiffs.filter((d) => d.status === 'modified').length;
    const renamedActivities = activityDiffs.filter((d) => d.status === 'renamed').length;
    const movedActivities = activityDiffs.filter((d) => d.status === 'moved').length;
    const unchangedActivities = activityDiffs.filter((d) => d.status === 'unchanged').length;
    const mappingChanges = mappingDiffs.reduce(
      (sum, m) => sum + m.addedCount + m.removedCount + m.modifiedCount,
      0
    );
    const schemaChanges = fileDiffs.filter(
      (f) => (f.category === 'wsdl' || f.category === 'xsd' || f.category === 'json-schema') && f.status !== 'unchanged' && f.status !== 'noise-only'
    ).length;

    const hasFunctionalDelta =
      !bInt ||
      !aInt ||
      addedActivities + removedActivities + modifiedActivities + renamedActivities + movedActivities + mappingChanges + schemaChanges > 0 ||
      fileDiffs.some((f) => f.status === 'added' || f.status === 'removed' || f.status === 'modified');

    const status = !bInt ? 'added' : !aInt ? 'removed' : hasFunctionalDelta ? 'modified' : 'unchanged';

    allFindings.push(...findings);
    allIgnored.push(...ignored);

    integrationComparisons.push({
      integrationKey: code,
      code,
      name,
      status,
      before: bInt,
      after: aInt,
      activityDiffs,
      mappingDiffs,
      fileDiffs,
      findings,
      ignoredDifferences: ignored,
      summary: {
        addedActivities,
        removedActivities,
        modifiedActivities,
        renamedActivities,
        movedActivities,
        unchangedActivities,
        mappingChanges,
        schemaChanges,
        connectionChanges: 0,
        criticalCount: findings.filter((f) => f.risk === 'critical').length,
        highCount: findings.filter((f) => f.risk === 'high').length,
        mediumCount: findings.filter((f) => f.risk === 'medium').length,
        lowCount: findings.filter((f) => f.risk === 'low').length,
        noiseFilteredCount: ignored.reduce((acc, r) => acc + r.occurrences, 0),
      },
    });
  };

  for (const bInt of beforeArchive.integrations) {
    let match = afterArchive.integrations.find(
      (a) => !matchedAfterInts.has(a.id) && a.code === bInt.code
    );
    // For single IAR vs single IAR comparisons where the integration code itself changed
    if (!match && beforeArchive.integrations.length === 1 && afterArchive.integrations.length === 1) {
      match = afterArchive.integrations[0];
    }
    if (match) {
      matchedAfterInts.add(match.id);
      compareIntegrationPair(bInt, match);
    } else {
      compareIntegrationPair(bInt, undefined);
    }
  }

  for (const aInt of afterArchive.integrations) {
    if (matchedAfterInts.has(aInt.id)) continue;
    compareIntegrationPair(undefined, aInt);
  }

  // Compare archive-level shared files (connections, DVMs, JS libraries, project.json)
  const sharedBefore = beforeArchive.entries.filter((e) => !e.integrationCode);
  const sharedAfter = afterArchive.entries.filter((e) => !e.integrationCode);
  const { fileDiffs: archiveFileDiffs, ignored: sharedIgnored } = compareSourceFiles(
    sharedBefore,
    sharedAfter,
    undefined,
    undefined,
    rules
  );
  allIgnored.push(...sharedIgnored);

  // Compare Archive-Level Connections
  const connectionDiffs: ArchiveComparisonResult['connectionDiffs'] = [];
  const matchedConns = new Set<string>();
  for (const bc of beforeArchive.connections) {
    const ac = afterArchive.connections.find((c) => c.id === bc.id || c.name === bc.name);
    if (!ac) {
      connectionDiffs.push({
        id: bc.id,
        name: bc.name,
        status: 'removed',
        before: bc,
        changes: [],
        risk: 'high',
      });
      allFindings.push({
        id: `find_conn_rem_${bc.id}`,
        category: 'connection',
        status: 'removed',
        risk: 'high',
        triggeredRules: [{ code: 'CONNECTION_OR_ENDPOINT_CHANGED', description: RULE_DESCRIPTIONS.CONNECTION_OR_ENDPOINT_CHANGED }],
        title: `CONNECTION REMOVED: ${bc.name}`,
        whatChanged: `Connection "${bc.name}" (${bc.adapterType}) was removed from the archive.`,
        whereChanged: bc.sourceFile,
        previousValue: bc.endpointUrl || bc.adapterType,
        integrationCode: bc.usedByIntegrations[0] || 'PROJECT',
        evidence: { filePath: bc.sourceFile },
        functionalImpact: 'Integrations referencing this connection will fail to activate or invoke.',
        migrationConsiderations: 'Verify whether connection was replaced by another shared connection in target environment.',
        recommendedTests: ['Verify all dependent integrations activate cleanly after deployment.'],
      });
      continue;
    }

    matchedConns.add(ac.id);
    const changes: PropertyChange[] = [];
    const bUrl = rules.ignoreEnvironmentEndpoints
      ? normalizeSourceText(bc.endpointUrl ?? '', rules).normalizedText
      : bc.endpointUrl ?? '';
    const aUrl = rules.ignoreEnvironmentEndpoints
      ? normalizeSourceText(ac.endpointUrl ?? '', rules).normalizedText
      : ac.endpointUrl ?? '';

    if (bUrl !== aUrl) changes.push({ key: 'endpointUrl', before: bc.endpointUrl, after: ac.endpointUrl });
    if ((bc.securityPolicy ?? '') !== (ac.securityPolicy ?? '')) {
      changes.push({ key: 'securityPolicy', before: bc.securityPolicy, after: ac.securityPolicy });
    }
    if (bc.role !== ac.role) changes.push({ key: 'role', before: bc.role, after: ac.role });

    const allPropKeys = new Set([...Object.keys(bc.properties), ...Object.keys(ac.properties)]);
    for (const k of allPropKeys) {
      if (k === 'connectionUrl' || k === 'baseUrl' || k === 'endpointUrl') continue;
      if (bc.properties[k] !== ac.properties[k]) {
        changes.push({ key: k, before: bc.properties[k], after: ac.properties[k] });
      }
    }

    const secChanged = changes.some((c) => c.key === 'securityPolicy' || c.key.startsWith('security.'));
    const risk: RiskLevel =
      changes.length === 0 ? 'noise' : secChanged ? 'critical' : 'high';

    connectionDiffs.push({
      id: ac.id,
      name: ac.name,
      status: changes.length > 0 ? 'modified' : 'unchanged',
      before: bc,
      after: ac,
      changes,
      risk,
    });

    if (changes.length > 0) {
      const ruleCode = secChanged ? 'CONNECTION_SECURITY_CHANGED' : 'CONNECTION_ENDPOINT_DRIFT';
      allFindings.push({
        id: `find_conn_mod_${ac.id}`,
        category: secChanged ? 'security' : 'connection',
        status: 'modified',
        risk,
        triggeredRules: [{ code: ruleCode, description: RULE_DESCRIPTIONS[ruleCode] }],
        title: `CONNECTION MODIFIED: ${ac.name}`,
        whatChanged: changes.map((c) => `${c.key}: "${c.before ?? ''}" → "${c.after ?? ''}"`).join('; '),
        whereChanged: ac.sourceFile,
        previousValue: bc.endpointUrl || bc.securityPolicy,
        currentValue: ac.endpointUrl || ac.securityPolicy,
        integrationCode: ac.usedByIntegrations[0] || 'PROJECT',
        evidence: { filePath: ac.sourceFile },
        functionalImpact: secChanged
          ? 'Authentication or security policy modified: requests may fail with HTTP 401/403 if credentials are not updated.'
          : 'Adapter configuration or endpoint drifted between archives.',
        migrationConsiderations: 'Re-enter secrets/certificates and run Test Connection in target OIC instance before activation.',
        recommendedTests: [`Test connection "${ac.name}" connectivity and run smoke call against target endpoint.`],
      });
    }
  }
  for (const ac of afterArchive.connections) {
    if (matchedConns.has(ac.id)) continue;
    connectionDiffs.push({
      id: ac.id,
      name: ac.name,
      status: 'added',
      after: ac,
      changes: [],
      risk: 'medium',
    });
  }

  // Compare Archive-Level DVM Lookups
  const lookupDiffs: ArchiveComparisonResult['lookupDiffs'] = [];
  const matchedLookups = new Set<string>();
  for (const bl of beforeArchive.lookups) {
    const al = afterArchive.lookups.find((l) => l.name === bl.name);
    if (!al) {
      lookupDiffs.push({
        name: bl.name,
        status: 'removed',
        addedRows: 0,
        removedRows: bl.rows.length,
        modifiedRows: 0,
        before: bl,
      });
      continue;
    }
    matchedLookups.add(al.name);
    const keyCol = bl.columns[0] || al.columns[0];
    const bMap = new Map(bl.rows.map((r) => [r[keyCol] || JSON.stringify(r), r]));
    const aMap = new Map(al.rows.map((r) => [r[keyCol] || JSON.stringify(r), r]));
    let addedRows = 0;
    let removedRows = 0;
    let modifiedRows = 0;
    for (const [k, row] of bMap.entries()) {
      const aRow = aMap.get(k);
      if (!aRow) removedRows++;
      else if (JSON.stringify(row) !== JSON.stringify(aRow)) modifiedRows++;
    }
    for (const k of aMap.keys()) {
      if (!bMap.has(k)) addedRows++;
    }
    const changed = addedRows + removedRows + modifiedRows > 0;
    lookupDiffs.push({
      name: al.name,
      status: changed ? 'modified' : 'unchanged',
      addedRows,
      removedRows,
      modifiedRows,
      before: bl,
      after: al,
    });
    if (changed) {
      allFindings.push({
        id: `find_dvm_${al.name}`,
        category: 'lookup',
        status: 'modified',
        risk: removedRows > 0 ? 'high' : 'medium',
        triggeredRules: [{ code: 'LOOKUP_DATA_CHANGED', description: RULE_DESCRIPTIONS.LOOKUP_DATA_CHANGED }],
        title: `LOOKUP MODIFIED: ${al.name}`,
        whatChanged: `DVM rows changed (+${addedRows} added, -${removedRows} removed, ~${modifiedRows} updated).`,
        whereChanged: al.sourceFile,
        integrationCode: 'SHARED_LOOKUP',
        evidence: { filePath: al.sourceFile },
        functionalImpact: 'XSLT dvm:lookupValue() calls referencing this lookup will resolve different values at runtime.',
        migrationConsiderations: 'Verify environment-specific lookup rows are not overwritten unintentionally during promotion.',
        recommendedTests: [`Test mappings referencing "${al.name}" for added/modified/removed keys.`],
      });
    }
  }
  for (const al of afterArchive.lookups) {
    if (matchedLookups.has(al.name)) continue;
    lookupDiffs.push({
      name: al.name,
      status: 'added',
      addedRows: al.rows.length,
      removedRows: 0,
      modifiedRows: 0,
      after: al,
    });
  }

  // Compare Archive-Level JS Libraries
  const libraryDiffs: ArchiveComparisonResult['libraryDiffs'] = [];
  const matchedLibs = new Set<string>();
  for (const bl of beforeArchive.libraries) {
    const al = afterArchive.libraries.find((l) => l.name === bl.name);
    if (!al) {
      libraryDiffs.push({
        name: bl.name,
        status: 'removed',
        addedFunctions: [],
        removedFunctions: bl.functions.map((f) => f.name),
      });
      continue;
    }
    matchedLibs.add(al.name);
    const bFns = new Set(bl.functions.map((f) => f.name));
    const aFns = new Set(al.functions.map((f) => f.name));
    const addedFunctions = Array.from(aFns).filter((f) => !bFns.has(f));
    const removedFunctions = Array.from(bFns).filter((f) => !aFns.has(f));
    const changed = bl.sha256 !== al.sha256;
    libraryDiffs.push({
      name: al.name,
      status: changed ? 'modified' : 'unchanged',
      addedFunctions,
      removedFunctions,
    });
  }
  for (const al of afterArchive.libraries) {
    if (matchedLibs.has(al.name)) continue;
    libraryDiffs.push({
      name: al.name,
      status: 'added',
      addedFunctions: al.functions.map((f) => f.name),
      removedFunctions: [],
    });
  }

  // Determine truthful comparison verdict (NEVER claim identical if unsupported/corrupted artifacts exist!)
  const hasRealChanges =
    allFindings.length > 0 ||
    integrationComparisons.some((ic) => ic.status !== 'unchanged') ||
    connectionDiffs.some((c) => c.status !== 'unchanged') ||
    lookupDiffs.some((l) => l.status !== 'unchanged') ||
    libraryDiffs.some((l) => l.status !== 'unchanged');

  let verdict: ArchiveComparisonResult['verdict'];
  let verdictExplanation: string;

  if (unsupportedLimitations.length > 0 && !hasRealChanges) {
    verdict = 'analyzed-with-limitations';
    verdictExplanation = `No semantic differences found in parsed artifacts, however ${unsupportedLimitations.length} archive entry/entries could not be semantically analyzed (binary/unsupported/corrupted). Archives cannot be certified identical.`;
  } else if (hasRealChanges) {
    verdict = unsupportedLimitations.length > 0 ? 'analyzed-with-limitations' : 'changed';
    verdictExplanation =
      unsupportedLimitations.length > 0
        ? `Detected ${allFindings.length} functional finding(s) across ${integrationComparisons.length} integration(s), with ${unsupportedLimitations.length} unanalyzed binary/unsupported artifact(s) noted.`
        : `Detected ${allFindings.length} meaningful finding(s) across ${integrationComparisons.length} integration(s). Filtered ${allIgnored.length} non-functional export noise rule match(es) transparently.`;
  } else if (allIgnored.length > 0 || beforeArchive.sha256 !== afterArchive.sha256) {
    verdict = 'noise-only';
    verdictExplanation = `Archives are functionally equivalent under current comparison rules. ${allIgnored.length} export-noise difference(s) were transparently filtered.`;
  } else {
    verdict = 'identical';
    verdictExplanation = 'Archives are byte-for-byte identical (matching SHA-256) with all entries accounted for and parsed.';
  }

  return {
    id: `cmp_${beforeArchive.sha256.slice(0, 8)}_${afterArchive.sha256.slice(0, 8)}`,
    comparedAt: new Date().toISOString(),
    compareDurationMs: Math.round(performance.now() - startedAt),
    beforeArchive,
    afterArchive,
    rules,
    verdict,
    verdictExplanation,
    integrationComparisons,
    archiveFileDiffs,
    connectionDiffs,
    lookupDiffs,
    libraryDiffs,
    allFindings,
    allIgnoredDifferences: allIgnored,
    unsupportedLimitations,
  };
}
