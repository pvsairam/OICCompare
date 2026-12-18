/**
 * Configurable OIC Export Noise Normalizer with Full Transparency
 * Strips or normalizes non-functional Oracle export noise (xml:id, timestamps,
 * processor_N / resourcegroup_N numbering, namespace prefixes, whitespace)
 * while recording EVERY ignored difference so nothing is ever silently hidden.
 */

import type {
  ComparisonRulesConfig,
  IgnoredDifferenceRecord,
} from '../model/canonical';

export interface NormalizationResult {
  normalizedText: string;
  appliedRules: {
    ruleKey: keyof ComparisonRulesConfig;
    ruleLabel: string;
    occurrences: number;
    explanation: string;
    sample?: string;
  }[];
}

interface RuleSpec {
  ruleKey: keyof ComparisonRulesConfig;
  ruleLabel: string;
  explanation: string;
  apply: (text: string) => { text: string; count: number; sample?: string };
}

function replaceAndCount(
  text: string,
  regex: RegExp,
  replacement: string
): { text: string; count: number; sample?: string } {
  let count = 0;
  let sample: string | undefined;
  const out = text.replace(regex, (match) => {
    count++;
    if (!sample) sample = match.slice(0, 80);
    return replacement;
  });
  return { text: out, count, sample };
}

const NORMALIZATION_RULES: RuleSpec[] = [
  {
    ruleKey: 'ignoreGeneratedXmlIds',
    ruleLabel: 'Generated XML IDs',
    explanation:
      'OIC regenerates xml:id and generatedId attributes on export without altering runtime orchestration semantics.',
    apply: (text) => {
      const r1 = replaceAndCount(text, /\s+xml:id=["'][^"']*["']/g, '');
      const r2 = replaceAndCount(r1.text, /\s+generatedId=["'][^"']*["']/g, '');
      return {
        text: r2.text,
        count: r1.count + r2.count,
        sample: r1.sample || r2.sample,
      };
    },
  },
  {
    ruleKey: 'ignoreTimestamps',
    ruleLabel: 'Export & Audit Timestamps',
    explanation:
      'Export timestamps (createdTime, modifiedTime, lastUpdatedTime, timestamp) vary per export run.',
    apply: (text) => {
      const r1 = replaceAndCount(
        text,
        /(timestamp|createdTime|modifiedTime|lastUpdatedTime|exportTime)\s*=\s*["'][^"']*["']/gi,
        '$1="[NORMALIZED_TIMESTAMP]"'
      );
      const r2 = replaceAndCount(
        r1.text,
        /(lastUpdatedTime|creationDate|modifiedDate)\s*=\s*[^\r\n]+/gi,
        '$1=[NORMALIZED_TIMESTAMP]'
      );
      return {
        text: r2.text,
        count: r1.count + r2.count,
        sample: r1.sample || r2.sample,
      };
    },
  },
  {
    ruleKey: 'ignoreAuditMetadata',
    ruleLabel: 'Author / Audit Metadata',
    explanation:
      'lastUpdatedBy / createdBy properties reflect the exporting user rather than integration logic.',
    apply: (text) => {
      const r1 = replaceAndCount(
        text,
        /(lastUpdatedBy|createdBy)\s*=\s*["'][^"']*["']/gi,
        '$1="[NORMALIZED_USER]"'
      );
      const r2 = replaceAndCount(
        r1.text,
        /^(lastUpdatedBy|createdBy)\s*=\s*.+$/gim,
        '$1=[NORMALIZED_USER]'
      );
      return {
        text: r2.text,
        count: r1.count + r2.count,
        sample: r1.sample || r2.sample,
      };
    },
  },
  {
    ruleKey: 'ignoreProcessorNumbers',
    ruleLabel: 'Auto-Generated Processor / Application IDs',
    explanation:
      'OIC assigns incrementing numeric suffixes (processor_123, resourcegroup_456, application_78, inbound_12) across exports.',
    apply: (text) => {
      let total = 0;
      let sample: string | undefined;
      let curr = text;
      const tokens: [RegExp, string][] = [
        [/\bprocessor_\d+\b/g, 'processor_N'],
        [/\bresourcegroup_\d+\b/g, 'resourcegroup_N'],
        [/\bapplication_\d+\b/g, 'application_N'],
        [/\binbound_\d+\b/g, 'inbound_N'],
        [/\boutbound_\d+\b/g, 'outbound_N'],
      ];
      for (const [re, rep] of tokens) {
        const res = replaceAndCount(curr, re, rep);
        curr = res.text;
        total += res.count;
        if (!sample && res.sample) sample = res.sample;
      }
      return { text: curr, count: total, sample };
    },
  },
  {
    ruleKey: 'ignoreNamespacePrefixes',
    ruleLabel: 'Generated Namespace Prefixes',
    explanation:
      'OIC Mapper generates sequential namespace prefixes (orajs0, nsmpr1, nssrcmpr2) that can renumber between exports while pointing to the same XML namespace URI.',
    apply: (text) => {
      let total = 0;
      let sample: string | undefined;
      let curr = text;
      const patterns: [RegExp, string][] = [
        [/xmlns:(orajs|nsmpr|nssrcmpr|nstrgmpr)\d+=/g, 'xmlns:$1N='],
        [/\b(orajs|nsmpr|nssrcmpr|nstrgmpr)\d+:/g, '$1N:'],
      ];
      for (const [re, rep] of patterns) {
        const res = replaceAndCount(curr, re, rep);
        curr = res.text;
        total += res.count;
        if (!sample && res.sample) sample = res.sample;
      }
      return { text: curr, count: total, sample };
    },
  },
  {
    ruleKey: 'ignoreEnvironmentEndpoints',
    ruleLabel: 'Environment Hostnames / URLs',
    explanation:
      'Normalizes environment-specific hostnames (e.g. dev vs test vs prod URLs) when comparing across lifecycle tiers.',
    apply: (text) =>
      replaceAndCount(
        text,
        /https?:\/\/(?!www\.w3\.org|schemas\.xmlsoap\.org|xmlns\.oracle\.com|schemas\.oracle\.com)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?::\d+)?/g,
        'https://[ENV_HOST]'
      ),
  },
  {
    ruleKey: 'ignoreFormattingWhitespace',
    ruleLabel: 'Formatting & Line-Ending Whitespace',
    explanation:
      'Normalizes CRLF vs LF line endings and trailing indentation differences.',
    apply: (text) => {
      const original = text;
      const normalized = text
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => line.trimEnd())
        .join('\n')
        .trim();
      return {
        text: normalized,
        count: original === normalized ? 0 : 1,
        sample: original === normalized ? undefined : 'Line ending / trailing whitespace',
      };
    },
  },
];

export function normalizeSourceText(
  content: string,
  rules: ComparisonRulesConfig
): NormalizationResult {
  let curr = content;
  const appliedRules: NormalizationResult['appliedRules'] = [];

  for (const spec of NORMALIZATION_RULES) {
    if (!rules[spec.ruleKey]) continue;
    const res = spec.apply(curr);
    curr = res.text;
    if (res.count > 0) {
      appliedRules.push({
        ruleKey: spec.ruleKey,
        ruleLabel: spec.ruleLabel,
        occurrences: res.count,
        explanation: spec.explanation,
        sample: res.sample,
      });
    }
  }

  return { normalizedText: curr, appliedRules };
}

/**
 * Computes which normalization rules actually suppressed differences between before & after content.
 */
export function buildIgnoredRecordsForFile(
  filePath: string,
  beforeRaw: string,
  afterRaw: string,
  beforeNorm: NormalizationResult,
  afterNorm: NormalizationResult
): IgnoredDifferenceRecord[] {
  if (beforeRaw === afterRaw) return [];

  const records: IgnoredDifferenceRecord[] = [];
  const seenKeys = new Set<string>();

  const beforeMap = new Map(beforeNorm.appliedRules.map((r) => [r.ruleKey, r]));
  const afterMap = new Map(afterNorm.appliedRules.map((r) => [r.ruleKey, r]));

  for (const spec of NORMALIZATION_RULES) {
    const b = beforeMap.get(spec.ruleKey);
    const a = afterMap.get(spec.ruleKey);
    if (!b && !a) continue;
    // Only record as an ignored difference if the raw values actually differed (or occurred)
    if (b?.sample !== a?.sample || (b?.occurrences ?? 0) !== (a?.occurrences ?? 0) || beforeRaw !== afterRaw) {
      if (seenKeys.has(spec.ruleKey)) continue;
      seenKeys.add(spec.ruleKey);
      records.push({
        id: `ign_${filePath}_${spec.ruleKey}`,
        ruleKey: spec.ruleKey,
        ruleLabel: spec.ruleLabel,
        filePath,
        occurrences: Math.max(b?.occurrences ?? 0, a?.occurrences ?? 0),
        explanation: spec.explanation,
        sampleBefore: b?.sample,
        sampleAfter: a?.sample,
      });
    }
  }

  return records;
}
