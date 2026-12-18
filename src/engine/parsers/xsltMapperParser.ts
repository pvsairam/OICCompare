/**
 * OIC XSLT & XPath Static Mapping Intelligence Parser
 * Extracts target elements, source XPaths, functions, DVM lookup calls,
 * conditional mappings, loops, constants, default values, and calculations.
 * Never executes XSLT: strictly static XML/XPath analysis.
 */

import type {
  CanonicalMapping,
  LookupReference,
  MappingFieldRule,
} from '../model/canonical';
import { parseOrderedXml, stripNs, type XmlNode } from './xmlOrdered';

const XPATH_FUNCTION_RE = /\b([a-zA-Z_][\w-]*(?::[a-zA-Z_][\w-]*)?)\s*\(/g;
const DVM_LOOKUP_RE =
  /dvm:lookupValue\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*([^,]+?)\s*,\s*['"]([^'"]+)['"]\s*(?:,\s*['"]([^'"]*)['"])?\s*\)/g;
const ARITHMETIC_RE = /(?:^|[\s)])[+*]|(?:\s-\s)|\bdiv\b|\bmod\b/;

function extractFunctions(expr: string): string[] {
  const fns = new Set<string>();
  XPATH_FUNCTION_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = XPATH_FUNCTION_RE.exec(expr)) !== null) {
    const fn = m[1];
    if (!['if', 'and', 'or', 'node', 'text', 'comment'].includes(fn)) {
      fns.add(fn);
    }
  }
  return Array.from(fns);
}

function extractLookupReferences(expr: string): LookupReference[] {
  const refs: LookupReference[] = [];
  DVM_LOOKUP_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = DVM_LOOKUP_RE.exec(expr)) !== null) {
    const dvmPath = m[1];
    const parts = dvmPath.split('/');
    const filename = parts[parts.length - 1] || dvmPath;
    const lookupName = filename.replace(/\.dvm$/i, '');
    refs.push({
      dvmPath,
      lookupName,
      sourceColumn: m[2],
      targetColumn: m[4],
      defaultValue: m[5],
      rawExpression: m[0],
    });
  }
  return refs;
}

function extractSourcePaths(expr: string): string[] {
  if (!expr) return [];
  // Strip quoted string literals so paths inside quotes (like DVM file paths) are not miscounted
  const stripped = expr.replace(/'[^']*'|\"[^\"]*\"/g, ' ');
  const paths = new Set<string>();
  // Match XPath variable/element path expressions like $var/ns:foo/ns:bar or ns:Order/ns:Line/ns:Amount
  const pathRe = /(\$[a-zA-Z_][\w.-]*(?:\/[a-zA-Z0-9_:@*.-]+)*|(?:\/?[a-zA-Z_][\w-]*:[a-zA-Z_][\w-]*(?:\/(?:@)?[a-zA-Z0-9_:*.-]+)*))/g;
  let m: RegExpExecArray | null;
  while ((m = pathRe.exec(stripped)) !== null) {
    const token = m[1];
    if (!token.endsWith('(') && !token.startsWith('dvm:') && !token.startsWith('xp20:') && !token.startsWith('oraext:') && !token.startsWith('fn:')) {
      paths.add(token);
    }
  }
  return Array.from(paths);
}

function isStringOrNumberLiteral(expr: string): boolean {
  const trimmed = expr.trim();
  return /^'[^']*'$/.test(trimmed) || /^"[^"]*"$/.test(trimmed) || /^-?\d+(\.\d+)?$/.test(trimmed);
}

function findLineNumber(lines: string[], targetTag: string, exprHint?: string): number | undefined {
  const local = stripNs(targetTag);
  if (exprHint) {
    const snippet = exprHint.slice(0, 32);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(snippet)) return i + 1;
    }
  }
  const tagNeedle = `<${targetTag}`;
  const localNeedle = `:${local}`;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(tagNeedle) || lines[i].includes(localNeedle)) {
      return i + 1;
    }
  }
  return undefined;
}

export function normalizeMappingPath(filePath: string): string {
  return filePath
    .replace(/processor_\d+/g, 'processor_N')
    .replace(/resourcegroup_\d+/g, 'resourcegroup_N');
}

export function parseXsltMapping(
  xmlContent: string,
  filePath: string,
  sha256: string
): CanonicalMapping {
  const fileName = filePath.split('/').pop() || filePath;
  const mappingName = fileName.replace(/\.xslt?$/i, '');
  const lines = xmlContent.split(/\r?\n/);

  const namespaces: Record<string, string> = {};
  const parameters: string[] = [];
  const variables: { name: string; expression: string; lineNumber?: number }[] = [];
  const fieldRules: MappingFieldRule[] = [];
  const allLookups: LookupReference[] = [];
  const allFunctions = new Set<string>();
  const staticAnalysisNotes: string[] = [];

  let sourceSchema: string | undefined;
  let targetSchema: string | undefined;

  // Check Oracle Mapper header comments for source/target schema hints
  const srcMatch = xmlContent.match(/source\s+schemaLocation="([^"]+)"/i);
  const tgtMatch = xmlContent.match(/target\s+schemaLocation="([^"]+)"/i);
  if (srcMatch) sourceSchema = srcMatch[1];
  if (tgtMatch) targetSchema = tgtMatch[1];

  let roots: XmlNode[] = [];
  try {
    roots = parseOrderedXml(xmlContent, filePath);
  } catch (err) {
    staticAnalysisNotes.push(
      `XML parse error: ${err instanceof Error ? err.message : String(err)}`
    );
    return {
      id: `map_${sha256.slice(0, 10)}`,
      name: mappingName,
      filePath,
      normalizedPath: normalizeMappingPath(filePath),
      sourceSchema,
      targetSchema,
      namespaces,
      parameters,
      variables,
      fieldRules,
      lookupsReferenced: allLookups,
      functionsUsed: [],
      staticAnalysisNotes,
      sha256,
    };
  }

  const stylesheet = roots.find((r) => r.tag === 'stylesheet' || r.tag === 'transform');
  if (!stylesheet) {
    staticAnalysisNotes.push('No <xsl:stylesheet> or <xsl:transform> root element found.');
    return {
      id: `map_${sha256.slice(0, 10)}`,
      name: mappingName,
      filePath,
      normalizedPath: normalizeMappingPath(filePath),
      sourceSchema,
      targetSchema,
      namespaces,
      parameters,
      variables,
      fieldRules,
      lookupsReferenced: allLookups,
      functionsUsed: [],
      staticAnalysisNotes,
      sha256,
    };
  }

  for (const [k, v] of Object.entries(stylesheet.attrs)) {
    if (k.startsWith('xmlns:')) {
      namespaces[k.slice(6)] = v;
    }
  }

  let ruleCounter = 0;

  interface WalkContext {
    targetPath: string[];
    conditions: string[];
    forEachContext?: string;
  }

  const registerRule = (
    targetPathStr: string,
    rawTag: string,
    expr: string,
    ctx: WalkContext,
    isConstantLiteral = false
  ) => {
    const trimmed = expr.trim();
    const fns = extractFunctions(trimmed);
    const lookups = extractLookupReferences(trimmed);
    const sources = isConstantLiteral ? [] : extractSourcePaths(trimmed);
    const isConstant = isConstantLiteral || (sources.length === 0 && isStringOrNumberLiteral(trimmed));
    const isCalculation = !isConstant && ARITHMETIC_RE.test(trimmed);

    for (const f of fns) allFunctions.add(f);
    for (const l of lookups) allLookups.push(l);

    let defaultValue: string | undefined;
    if (lookups.length > 0 && lookups[0].defaultValue !== undefined) {
      defaultValue = lookups[0].defaultValue;
    }

    ruleCounter++;
    fieldRules.push({
      id: `rule_${ruleCounter}`,
      targetPath: targetPathStr,
      sourcePaths: sources,
      xpathExpression: trimmed,
      functionsUsed: fns,
      lookupRefs: lookups,
      isConditional: ctx.conditions.length > 0,
      conditionExpression: ctx.conditions.length > 0 ? ctx.conditions.join(' AND ') : undefined,
      defaultValue,
      constantValue: isConstant ? trimmed.replace(/^['"]|['"]$/g, '') : undefined,
      isCalculation,
      forEachContext: ctx.forEachContext,
      lineNumber: findLineNumber(lines, rawTag, trimmed),
    });
  };

  const walkXslNode = (node: XmlNode, ctx: WalkContext, insideTemplate: boolean) => {
    // Skip Oracle Mapper design-time metadata blocks (<oracle-xsl-mapper:schema>, <mapSources>, etc.)
    if (
      node.rawTag.startsWith('oracle-xsl-mapper:') ||
      node.tag === 'schema' ||
      node.tag === 'mapSources' ||
      node.tag === 'mapTargets' ||
      node.tag === 'output' ||
      node.tag === 'import' ||
      node.tag === 'include'
    ) {
      return;
    }

    const isXsl =
      node.rawTag.startsWith('xsl:') ||
      node.tag === 'value-of' ||
      node.tag === 'for-each' ||
      node.tag === 'choose' ||
      node.tag === 'when' ||
      node.tag === 'otherwise' ||
      node.tag === 'if' ||
      node.tag === 'variable' ||
      node.tag === 'param' ||
      node.tag === 'template' ||
      node.tag === 'attribute' ||
      node.tag === 'call-template';

    if (isXsl) {
      switch (node.tag) {
        case 'param': {
          if (node.attrs.name) parameters.push(node.attrs.name);
          return;
        }
        case 'variable': {
          const vName = node.attrs.name;
          const vExpr = node.attrs.select || node.text || '';
          if (vName) {
            variables.push({
              name: vName,
              expression: vExpr,
              lineNumber: findLineNumber(lines, node.rawTag, vName),
            });
          }
          return;
        }
        case 'template': {
          if (node.attrs.name && !node.attrs.match) {
            staticAnalysisNotes.push(
              `Named template "${node.attrs.name}" detected; dynamic call-template invocations are analyzed structurally.`
            );
          }
          for (const ch of node.children) walkXslNode(ch, ctx, true);
          return;
        }
        case 'call-template': {
          staticAnalysisNotes.push(
            `Calls named template "${node.attrs.name || 'unknown'}" at target ${ctx.targetPath.join('/') || '/'}.`
          );
          return;
        }
        case 'for-each': {
          const sel = node.attrs.select || '';
          const nextCtx: WalkContext = {
            ...ctx,
            forEachContext: ctx.forEachContext ? `${ctx.forEachContext} -> ${sel}` : sel,
          };
          for (const ch of node.children) walkXslNode(ch, nextCtx, insideTemplate);
          return;
        }
        case 'if': {
          const test = node.attrs.test || 'condition';
          const nextCtx: WalkContext = {
            ...ctx,
            conditions: [...ctx.conditions, test],
          };
          for (const ch of node.children) walkXslNode(ch, nextCtx, insideTemplate);
          return;
        }
        case 'choose': {
          for (const ch of node.children) walkXslNode(ch, ctx, insideTemplate);
          return;
        }
        case 'when': {
          const test = node.attrs.test || 'when';
          const nextCtx: WalkContext = {
            ...ctx,
            conditions: [...ctx.conditions, `WHEN (${test})`],
          };
          for (const ch of node.children) walkXslNode(ch, nextCtx, insideTemplate);
          return;
        }
        case 'otherwise': {
          const nextCtx: WalkContext = {
            ...ctx,
            conditions: [...ctx.conditions, 'OTHERWISE (default)'],
          };
          for (const ch of node.children) walkXslNode(ch, nextCtx, insideTemplate);
          return;
        }
        case 'attribute': {
          if (!insideTemplate) return;
          const attrName = node.attrs.name || 'attr';
          const attrPath = [...ctx.targetPath, `@${attrName}`].join('/');
          const valOf = node.children.find((c) => c.tag === 'value-of');
          if (valOf?.attrs.select) {
            registerRule(attrPath, node.rawTag, valOf.attrs.select, ctx);
          } else if (node.text) {
            registerRule(attrPath, node.rawTag, node.text, ctx, true);
          }
          return;
        }
        case 'value-of': {
          if (insideTemplate && node.attrs.select && ctx.targetPath.length > 0) {
            registerRule(ctx.targetPath.join('/'), node.rawTag, node.attrs.select, ctx);
          }
          return;
        }
        case 'text': {
          if (insideTemplate && node.text && ctx.targetPath.length > 0) {
            registerRule(ctx.targetPath.join('/'), node.rawTag, node.text, ctx, true);
          }
          return;
        }
        default: {
          for (const ch of node.children) walkXslNode(ch, ctx, insideTemplate);
          return;
        }
      }
    }

    // Ignore non-XSL top-level metadata outside <xsl:template>
    if (!insideTemplate) return;

    // Literal result element (target XML node)
    const nextPath = [...ctx.targetPath, node.tag];
    const nextCtx: WalkContext = { ...ctx, targetPath: nextPath };

    // Static literal text inside target element (constant mapping)
    if (node.text && node.children.length === 0) {
      registerRule(nextPath.join('/'), node.rawTag, node.text, nextCtx, true);
      return;
    }

    // Literal attributes with AVT {xpath} or constant (skip Oracle generated xml:id / id_NN attributes)
    for (const [ak, av] of Object.entries(node.attrs)) {
      if (ak.startsWith('xmlns') || ak.includes(':')) continue;
      if (ak === 'id' && /^id_\d+$/i.test(av.trim())) continue;
      const isAvt = av.startsWith('{') && av.endsWith('}');
      registerRule(
        `${nextPath.join('/')}/@${ak}`,
        node.rawTag,
        isAvt ? av.slice(1, -1) : av,
        nextCtx,
        !isAvt
      );
    }

    for (const ch of node.children) {
      walkXslNode(ch, nextCtx, true);
    }
  };

  for (const ch of stylesheet.children) {
    walkXslNode(ch, { targetPath: [], conditions: [] }, false);
  }

  if (fieldRules.some((r) => r.functionsUsed.length > 0 || r.isConditional)) {
    staticAnalysisNotes.push(
      'Static XPath/XSLT analysis extracts expressions and structural logic; semantic equivalence of refactored XPath expressions cannot be mathematically proven without runtime schema & test-payload execution.'
    );
  }

  return {
    id: `map_${sha256.slice(0, 10)}`,
    name: mappingName,
    filePath,
    normalizedPath: normalizeMappingPath(filePath),
    sourceSchema,
    targetSchema,
    namespaces,
    parameters,
    variables,
    fieldRules,
    lookupsReferenced: allLookups,
    functionsUsed: Array.from(allFunctions),
    staticAnalysisNotes,
    sha256,
  };
}
