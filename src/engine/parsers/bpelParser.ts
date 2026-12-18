/**
 * Order-Preserving Legacy BPEL (.bpel) Fallback Parser
 * Used when an OIC Gen2 archive contains WS-BPEL 2.0 <process> definitions
 * rather than Gen3 <icsproject><icsflow> project.xml.
 */

import type {
  ActivityKind,
  AssignmentEntry,
  CanonicalActivity,
  DiagnosticMessage,
  IntegrationVariable,
} from '../model/canonical';
import {
  findAllDescendants,
  findFirstChild,
  getChildText,
  locateXmlEvidence,
  parseOrderedXml,
  type XmlNode,
} from './xmlOrdered';

export interface BpelParseOutput {
  name: string;
  targetNamespace?: string;
  activities: CanonicalActivity[];
  flatActivities: CanonicalActivity[];
  variables: IntegrationVariable[];
  connectionsUsed: string[];
  diagnostics: DiagnosticMessage[];
}

const BPEL_KIND_MAP: Record<string, ActivityKind> = {
  receive: 'trigger',
  invoke: 'invoke',
  reply: 'return',
  assign: 'assign',
  switch: 'switch',
  if: 'switch',
  elseif: 'case',
  case: 'case',
  else: 'otherwise',
  otherwise: 'otherwise',
  while: 'while',
  repeatUntil: 'while',
  forEach: 'forEach',
  flow: 'parallel',
  scope: 'scope',
  catch: 'catch',
  catchAll: 'catchAll',
  throw: 'throw',
  rethrow: 'rethrow',
  wait: 'wait',
  exit: 'stop',
};

const BPEL_META_TAGS = new Set([
  'partnerLinks',
  'variables',
  'correlationSets',
  'import',
  'documentation',
  'condition',
  'copy',
  'from',
  'to',
  'sources',
  'targets',
]);

export function parseBpelXml(xmlContent: string, filePath: string): BpelParseOutput | null {
  const diagnostics: DiagnosticMessage[] = [];
  let roots: XmlNode[];
  try {
    roots = parseOrderedXml(xmlContent, filePath);
  } catch (err) {
    diagnostics.push({
      severity: 'error',
      code: 'BPEL_PARSE_ERROR',
      message: `Failed to parse BPEL file ${filePath}: ${err instanceof Error ? err.message : String(err)}`,
      filePath,
    });
    return null;
  }

  const processNode = roots.find((r) => r.tag === 'process');
  if (!processNode) return null;

  const processName = processNode.attrs.name || 'BPEL_Process';
  const targetNamespace = processNode.attrs.targetNamespace;
  const xmlLines = xmlContent.split(/\r?\n/);

  const variables: IntegrationVariable[] = [];
  for (const v of findAllDescendants(processNode, 'variable')) {
    if (v.attrs.name) {
      variables.push({
        name: v.attrs.name,
        dataType: v.attrs.messageType || v.attrs.type || v.attrs.element || 'any',
        scope: 'global',
        sourceFile: filePath,
      });
    }
  }

  const connectionsUsed = new Set<string>();
  const flatActivities: CanonicalActivity[] = [];
  let counter = 0;
  let lineCursor = 0;

  const walk = (
    node: XmlNode,
    parentId: string | null,
    parentPath: string,
    orderIndex: number,
    depth: number
  ): CanonicalActivity[] => {
    if (BPEL_META_TAGS.has(node.tag)) return [];

    // Flatten <sequence> transparently so steps appear in clean chronological sequence
    if (node.tag === 'sequence') {
      const seqResult: CanonicalActivity[] = [];
      let idx = orderIndex;
      for (const ch of node.children) {
        const sub = walk(ch, parentId, parentPath, idx, depth);
        seqResult.push(...sub);
        idx += sub.length;
      }
      return seqResult;
    }

    const kind = BPEL_KIND_MAP[node.tag];
    if (!kind) return [];

    counter++;
    const id = `bpel_${counter}`;
    const name = node.attrs.name || node.attrs.partnerLink || node.tag;
    const structuralKey = `${parentPath}/${kind}:${name}`;
    const partnerLink = node.attrs.partnerLink;
    if (partnerLink) connectionsUsed.add(partnerLink);

    const assignments: AssignmentEntry[] = [];
    if (kind === 'assign') {
      for (const cp of node.children.filter((c) => c.tag === 'copy')) {
        const fromNode = findFirstChild(cp, 'from');
        const toNode = findFirstChild(cp, 'to');
        assignments.push({
          variable: toNode?.attrs.variable || toNode?.text || 'target',
          expression: fromNode?.text || fromNode?.attrs.variable || 'expression',
          operation: 'assign',
        });
      }
    }

    const ev = locateXmlEvidence(xmlLines, node.rawTag, node.attrs.name, lineCursor);
    lineCursor = ev.nextSearchLine;

    const activity: CanonicalActivity = {
      id,
      structuralKey,
      rawId: node.attrs.name,
      name,
      kind,
      rawTag: node.rawTag,
      adapterName: partnerLink,
      connectionId: partnerLink,
      operation: node.attrs.operation,
      conditionExpression: getChildText(node, 'condition') || node.attrs.condition,
      loopVariable: node.attrs.counterName,
      faultName: node.attrs.faultName,
      assignments: assignments.length > 0 ? assignments : undefined,
      properties: { ...node.attrs },
      parentId,
      orderIndex,
      depth,
      children: [],
      faultHandlers: [],
      evidence: {
        filePath,
        startLine: ev.startLine,
        endLine: ev.endLine,
        rawSnippet: ev.rawSnippet,
      },
    };

    flatActivities.push(activity);

    let childOrder = 0;
    for (const ch of node.children) {
      if (ch.tag === 'faultHandlers') {
        for (const fh of ch.children) {
          const fActs = walk(fh, activity.id, structuralKey, activity.faultHandlers.length, depth + 1);
          activity.faultHandlers.push(...fActs);
        }
      } else if (ch.tag === 'catch' || ch.tag === 'catchAll') {
        const fActs = walk(ch, activity.id, structuralKey, activity.faultHandlers.length, depth + 1);
        activity.faultHandlers.push(...fActs);
      } else {
        const subs = walk(ch, activity.id, structuralKey, childOrder, depth + 1);
        activity.children.push(...subs);
        childOrder += subs.length;
      }
    }

    return [activity];
  };

  const rootActivities: CanonicalActivity[] = [];
  let idx = 0;
  for (const ch of processNode.children) {
    const acts = walk(ch, null, '', idx, 0);
    rootActivities.push(...acts);
    idx += acts.length;
  }

  return {
    name: processName,
    targetNamespace,
    activities: rootActivities,
    flatActivities,
    variables,
    connectionsUsed: Array.from(connectionsUsed),
    diagnostics,
  };
}
