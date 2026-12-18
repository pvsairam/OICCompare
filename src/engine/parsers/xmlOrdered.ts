/**
 * Safe, order-preserving XML parser wrapper using fast-xml-parser.
 * Preserves exact child element execution order (critical for OIC orchestrations!)
 * and blocks XXE / entity expansion attacks.
 */

import { XMLParser } from 'fast-xml-parser';
import { assertSafeXmlContent } from '../security/archiveGuard';

export interface XmlNode {
  tag: string; // local name without namespace prefix
  rawTag: string; // original tag name with prefix if present
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const orderedParser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true,
  processEntities: false,
  allowBooleanAttributes: true,
  removeNSPrefix: false,
});

export function stripNs(name: string): string {
  const idx = name.indexOf(':');
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function convertOrderedNode(entry: Record<string, unknown>): XmlNode | null {
  const keys = Object.keys(entry).filter((k) => k !== ':@');
  if (keys.length === 0) return null;
  const rawTag = keys[0];
  if (rawTag === '#text' || rawTag === '?xml' || rawTag === '#comment') {
    return null;
  }

  const rawAttrs = (entry[':@'] as Record<string, unknown> | undefined) ?? {};
  const attrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawAttrs)) {
    const cleanKey = k.startsWith('@_') ? k.slice(2) : k;
    attrs[cleanKey] = String(v ?? '');
    const localKey = stripNs(cleanKey);
    if (localKey !== cleanKey && !(localKey in attrs)) {
      attrs[localKey] = String(v ?? '');
    }
  }

  const rawChildren = entry[rawTag];
  const children: XmlNode[] = [];
  const textParts: string[] = [];

  if (Array.isArray(rawChildren)) {
    for (const item of rawChildren) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        if ('#text' in rec) {
          textParts.push(String(rec['#text'] ?? ''));
        } else {
          const child = convertOrderedNode(rec);
          if (child) children.push(child);
        }
      }
    }
  }

  return {
    tag: stripNs(rawTag),
    rawTag,
    attrs,
    children,
    text: textParts.join('').trim(),
  };
}

export function parseOrderedXml(xml: string, filePath = 'inline.xml'): XmlNode[] {
  assertSafeXmlContent(xml, filePath);
  const raw = orderedParser.parse(xml) as Record<string, unknown>[];
  const roots: XmlNode[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === 'object') {
        const node = convertOrderedNode(item);
        if (node) roots.push(node);
      }
    }
  }
  return roots;
}

export function findFirstChild(node: XmlNode, localTag: string): XmlNode | undefined {
  return node.children.find((c) => c.tag === localTag);
}

export function findChildren(node: XmlNode, localTag: string): XmlNode[] {
  return node.children.filter((c) => c.tag === localTag);
}

export function findAllDescendants(node: XmlNode, localTag: string): XmlNode[] {
  const result: XmlNode[] = [];
  const walk = (curr: XmlNode) => {
    for (const child of curr.children) {
      if (child.tag === localTag) result.push(child);
      walk(child);
    }
  };
  walk(node);
  return result;
}

export function getChildText(node: XmlNode, localTag: string): string | undefined {
  const child = findFirstChild(node, localTag);
  return child?.text || undefined;
}

/**
 * Locates approximate start/end line numbers and raw XML snippet for a given tag + identifier
 * so every canonical activity carries verifiable source code evidence.
 */
export function locateXmlEvidence(
  xmlLines: string[],
  rawTag: string,
  nameOrId?: string,
  searchFromLine = 0
): { startLine?: number; endLine?: number; rawSnippet?: string; nextSearchLine: number } {
  const localTag = stripNs(rawTag);
  const escapedId = nameOrId ? nameOrId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';

  let matchIndex = -1;
  // Pass 1: Match both tag and name/id attribute from searchFromLine onward
  if (escapedId) {
    const tagAndIdRe = new RegExp(
      `<([a-zA-Z0-9_-]+:)?${localTag}\\b[^>]*(?:name|id|refUri)=["'][^"']*${escapedId}[^"']*["']`,
      'i'
    );
    for (let i = searchFromLine; i < xmlLines.length; i++) {
      if (tagAndIdRe.test(xmlLines[i])) {
        matchIndex = i;
        break;
      }
    }
    // Pass 1b: Search full file if not found after cursor
    if (matchIndex < 0) {
      for (let i = 0; i < searchFromLine; i++) {
        if (tagAndIdRe.test(xmlLines[i])) {
          matchIndex = i;
          break;
        }
      }
    }
  }

  // Pass 2: Match tag alone from searchFromLine
  if (matchIndex < 0) {
    const tagRe = new RegExp(`<([a-zA-Z0-9_-]+:)?${localTag}\\b`, 'i');
    for (let i = searchFromLine; i < xmlLines.length; i++) {
      if (tagRe.test(xmlLines[i])) {
        matchIndex = i;
        break;
      }
    }
  }

  if (matchIndex < 0) {
    return { nextSearchLine: searchFromLine };
  }

  // Find closing line (bounded to 25 lines for snippet readability)
  let endIndex = matchIndex;
  const line = xmlLines[matchIndex];
  const isSelfClosing = /\/>\s*$/.test(line) || new RegExp(`</([a-zA-Z0-9_-]+:)?${localTag}>`).test(line);
  if (!isSelfClosing) {
    const closeRe = new RegExp(`</([a-zA-Z0-9_-]+:)?${localTag}>`, 'i');
    const maxScan = Math.min(xmlLines.length - 1, matchIndex + 40);
    for (let i = matchIndex + 1; i <= maxScan; i++) {
      if (closeRe.test(xmlLines[i])) {
        endIndex = i;
        break;
      }
    }
    if (endIndex === matchIndex) {
      endIndex = Math.min(xmlLines.length - 1, matchIndex + 8);
    }
  }

  const snippetEnd = Math.min(endIndex, matchIndex + 16);
  const rawSnippet = xmlLines.slice(matchIndex, snippetEnd + 1).join('\n');

  return {
    startLine: matchIndex + 1,
    endLine: endIndex + 1,
    rawSnippet,
    nextSearchLine: matchIndex + 1,
  };
}
