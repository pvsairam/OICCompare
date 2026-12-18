/**
 * Optional, Strictly Opt-In AI Enhancement Layer
 * - Zero requirement for an AI API key: 100% of OIC Compare works deterministically offline.
 * - NEVER sends raw customer archive files or unredacted XML.
 * - Consumes ONLY verified, redacted deterministic comparison evidence JSON.
 * - Requires explicit user consent after inspecting the exact outgoing payload.
 */

import type { ArchiveComparisonResult } from '../model/canonical';
import { redactText, type RedactionMode } from '../security/archiveGuard';

export interface AiAdvisorConfig {
  endpointUrl: string; // e.g. https://api.openai.com/v1/chat/completions
  apiKey: string;
  model: string;
}

export interface SanitizedEvidencePayload {
  verdict: string;
  beforeArchive: string;
  afterArchive: string;
  findings: {
    risk: string;
    category: string;
    title: string;
    whatChanged: string;
    impact: string;
  }[];
  unsupportedCount: number;
}

/**
 * Builds the exact redacted summary payload that a user inspects before consenting to AI enhancement.
 */
export function buildSanitizedAiPayload(
  comparison: ArchiveComparisonResult,
  redactionMode: RedactionMode = 'strict-enterprise'
): SanitizedEvidencePayload {
  const effectiveRedaction: RedactionMode =
    redactionMode === 'none' ? 'secrets-only' : redactionMode;
  return {
    verdict: comparison.verdict,
    beforeArchive: comparison.beforeArchive.filename,
    afterArchive: comparison.afterArchive.filename,
    findings: comparison.allFindings.slice(0, 40).map((f) => ({
      risk: f.risk,
      category: f.category,
      title: redactText(f.title, effectiveRedaction),
      whatChanged: redactText(f.whatChanged, effectiveRedaction),
      impact: f.functionalImpact,
    })),
    unsupportedCount: comparison.unsupportedLimitations.length,
  };
}

export async function requestAiReleaseNarrative(
  config: AiAdvisorConfig,
  payload: SanitizedEvidencePayload,
  promptFocus: 'executive-brief' | 'release-notes' | 'regression-plan'
): Promise<string> {
  const systemPrompt =
    'You are a Principal Oracle Integration Cloud Architect. Summarize ONLY the verified deterministic comparison findings supplied in JSON. Never invent changes not present in the evidence. Clearly state assumptions.';
  const userPrompt = `Task: Produce a concise ${promptFocus} based strictly on these verified OIC Compare findings:\n\n${JSON.stringify(payload, null, 2)}`;

  const res = await fetch(config.endpointUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`AI provider returned HTTP ${res.status}.`);
  }

  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return json.choices?.[0]?.message?.content?.trim() || 'No narrative returned by provider.';
}
