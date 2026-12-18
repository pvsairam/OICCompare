/**
 * Artifact-Specific Parsers for Oracle Integration Cloud Archives
 * Handles Connections (XML/JSON), JCA Bindings, WSDL/XSD/JSON Schemas,
 * DVM Lookups, JavaScript Libraries (static only: never executed),
 * Schedules, and Properties files.
 */

import type {
  CanonicalConnection,
  CanonicalJsLibrary,
  CanonicalLookup,
  CanonicalSchema,
  ScheduleDefinition,
} from '../model/canonical';
import {
  findAllDescendants,
  findChildren,
  findFirstChild,
  getChildText,
  parseOrderedXml,
} from './xmlOrdered';

/**
 * Parses Java .properties format (e.g. ics_project_attributes.properties)
 */
export function parsePropertiesFile(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const eqIdx = line.search(/[=:]/);
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    result[key] = val;
  }
  return result;
}

/**
 * Parses OIC Connection XML (icspackage/appinstances/*.xml) or Gen3 JSON (connections/*.json)
 */
export function parseConnectionFile(
  content: string,
  filePath: string
): CanonicalConnection | null {
  const baseName = (filePath.split('/').pop() || filePath).replace(/\.(xml|json)$/i, '');

  if (filePath.toLowerCase().endsWith('.json')) {
    try {
      const obj = JSON.parse(content) as Record<string, unknown>;
      const props: Record<string, string> = {};
      const connProps = obj.connectionProperties;
      if (Array.isArray(connProps)) {
        for (const p of connProps) {
          if (p && typeof p === 'object') {
            const rec = p as Record<string, unknown>;
            const k = String(rec.propertyName || rec.name || '');
            const v = String(rec.propertyValue ?? rec.value ?? '');
            if (k) props[k] = v;
          }
        }
      } else if (connProps && typeof connProps === 'object') {
        for (const [k, v] of Object.entries(connProps as Record<string, unknown>)) {
          props[k] = String(v ?? '');
        }
      }
      const secProps = obj.securityProperties;
      if (Array.isArray(secProps)) {
        for (const p of secProps) {
          if (p && typeof p === 'object') {
            const rec = p as Record<string, unknown>;
            const k = String(rec.propertyName || rec.name || '');
            if (k) props[`security.${k}`] = String(rec.propertyValue ?? '[CONFIGURED]');
          }
        }
      }
      const roleRaw = String(obj.role || obj.roleDetected || 'UNKNOWN').toUpperCase();
      const role: CanonicalConnection['role'] =
        roleRaw.includes('TRIGGER') && roleRaw.includes('INVOKE')
          ? 'TRIGGER_AND_INVOKE'
          : roleRaw.includes('TRIGGER')
          ? 'TRIGGER'
          : roleRaw.includes('INVOKE')
          ? 'INVOKE'
          : 'UNKNOWN';

      const endpointUrl =
        props.connectionUrl ||
        props.baseUrl ||
        props.wsdlUrl ||
        props.host ||
        (typeof obj.endpointUrl === 'string' ? obj.endpointUrl : undefined);

      return {
        id: String(obj.id || obj.code || baseName),
        name: String(obj.name || obj.id || baseName),
        adapterType: String(
          (obj.adapterType as Record<string, unknown> | undefined)?.displayName ||
            obj.adapterType ||
            'Adapter'
        ),
        adapterCode: String(
          (obj.adapterType as Record<string, unknown> | undefined)?.name || obj.adapterCode || ''
        ),
        role,
        endpointUrl,
        securityPolicy: String(obj.securityPolicy || props['security.policy'] || ''),
        properties: props,
        sourceFile: filePath,
        usedByIntegrations: [],
      };
    } catch {
      return null;
    }
  }

  // XML appinstance format
  try {
    const roots = parseOrderedXml(content, filePath);
    const root = roots[0];
    if (!root) return null;

    const props: Record<string, string> = {};
    for (const p of findAllDescendants(root, 'property')) {
      const k = p.attrs.name || p.attrs.key || getChildText(p, 'name');
      const v = p.attrs.value || getChildText(p, 'value') || p.text;
      if (k) props[k] = v;
    }
    for (const p of findAllDescendants(root, 'connectionProperty')) {
      const k = p.attrs.name || getChildText(p, 'propertyName');
      const v = p.attrs.value || getChildText(p, 'propertyValue') || p.text;
      if (k) props[k] = v;
    }

    const id =
      getChildText(root, 'instanceCode') ||
      root.attrs.id ||
      root.attrs.code ||
      getChildText(root, 'code') ||
      getChildText(root, 'id') ||
      baseName;
    const name =
      getChildText(root, 'displayName') ||
      root.attrs.name ||
      getChildText(root, 'name') ||
      id;
    const adapterType =
      getChildText(root, 'applicationTypeRef') ||
      root.attrs.adapterType ||
      getChildText(root, 'adapterType') ||
      getChildText(root, 'type') ||
      'Adapter';
    const roleRaw = (
      props.integration_role ||
      root.attrs.role ||
      getChildText(root, 'role') ||
      'UNKNOWN'
    ).toUpperCase();
    const role: CanonicalConnection['role'] =
      (roleRaw.includes('TRIGGER') && roleRaw.includes('INVOKE')) ||
      (roleRaw.includes('SOURCE') && roleRaw.includes('TARGET'))
        ? 'TRIGGER_AND_INVOKE'
        : roleRaw.includes('TRIGGER') || roleRaw.includes('SOURCE')
        ? 'TRIGGER'
        : roleRaw.includes('INVOKE') || roleRaw.includes('TARGET')
        ? 'INVOKE'
        : 'UNKNOWN';

    const endpointUrl =
      props.connectionUrl ||
      props.baseUrl ||
      props.endpointUrl ||
      props.wsdlUrl ||
      props.host ||
      getChildText(root, 'endpointUrl');

    const securityPolicy =
      props.securityPolicy ||
      getChildText(root, 'securityPolicy') ||
      root.attrs.securityPolicy;

    return {
      id,
      name,
      adapterType,
      adapterCode: getChildText(root, 'adapterCode') || root.attrs.adapterCode,
      role,
      endpointUrl,
      securityPolicy,
      properties: props,
      sourceFile: filePath,
      usedByIntegrations: [],
    };
  } catch {
    return null;
  }
}

/**
 * Parses Oracle DVM Lookup (.dvm XML)
 */
export function parseDvmLookup(content: string, filePath: string): CanonicalLookup | null {
  const baseName = (filePath.split('/').pop() || filePath).replace(/\.dvm$/i, '');
  try {
    const roots = parseOrderedXml(content, filePath);
    const dvmNode = roots.find((r) => r.tag === 'dvm') || roots[0];
    if (!dvmNode) return null;

    const name = dvmNode.attrs.name || baseName;
    const description = getChildText(dvmNode, 'description');

    const columns: string[] = [];
    const colsNode = findFirstChild(dvmNode, 'columns');
    if (colsNode) {
      for (const col of findChildren(colsNode, 'column')) {
        if (col.attrs.name) columns.push(col.attrs.name);
      }
    }

    const rows: Record<string, string>[] = [];
    const rowsNode = findFirstChild(dvmNode, 'rows');
    if (rowsNode) {
      for (const row of findChildren(rowsNode, 'row')) {
        const cells = findChildren(row, 'cell');
        const record: Record<string, string> = {};
        cells.forEach((cell, idx) => {
          const colName = columns[idx] || `Col_${idx + 1}`;
          record[colName] = cell.text;
        });
        if (Object.keys(record).length > 0) rows.push(record);
      }
    }

    return { name, description, columns, rows, sourceFile: filePath };
  } catch {
    return null;
  }
}

/**
 * Parses WSDL, XSD, JCA, or JSON Schema contracts
 */
export function parseSchemaFile(
  content: string,
  filePath: string,
  sha256: string
): CanonicalSchema {
  const lower = filePath.toLowerCase();
  const kind: CanonicalSchema['kind'] = lower.endsWith('.wsdl')
    ? 'WSDL'
    : lower.endsWith('.xsd')
    ? 'XSD'
    : lower.endsWith('.jca')
    ? 'JCA'
    : 'JSON';

  const name = filePath.split('/').pop() || filePath;
  const normalizedPath = filePath
    .replace(/processor_\d+/g, 'processor_N')
    .replace(/resourcegroup_\d+/g, 'resourcegroup_N')
    .replace(/application_\d+/g, 'application_N')
    .replace(/inbound_\d+/g, 'inbound_N')
    .replace(/outbound_\d+/g, 'outbound_N');

  const operations: string[] = [];
  const elements: string[] = [];
  const complexTypes: string[] = [];
  const properties: Record<string, string> = {};
  let targetNamespace: string | undefined;

  if (kind === 'JSON') {
    try {
      const parsed = JSON.parse(content) as Record<string, unknown>;
      if (typeof parsed.$id === 'string') targetNamespace = parsed.$id;
      const props = parsed.properties as Record<string, unknown> | undefined;
      if (props && typeof props === 'object') {
        for (const key of Object.keys(props)) elements.push(key);
      }
      const defs = (parsed.definitions || parsed.$defs) as Record<string, unknown> | undefined;
      if (defs && typeof defs === 'object') {
        for (const key of Object.keys(defs)) complexTypes.push(key);
      }
    } catch {
      // Keep basic metadata even if JSON schema is partial
    }
    return {
      name,
      kind,
      filePath,
      normalizedPath,
      targetNamespace,
      operations,
      elements,
      complexTypes,
      properties,
      sha256,
    };
  }

  try {
    const roots = parseOrderedXml(content, filePath);
    const root = roots[0];
    if (root) {
      targetNamespace = root.attrs.targetNamespace;
      if (kind === 'WSDL') {
        for (const op of findAllDescendants(root, 'operation')) {
          if (op.attrs.name && !operations.includes(op.attrs.name)) {
            operations.push(op.attrs.name);
          }
        }
      }
      if (kind === 'XSD' || kind === 'WSDL') {
        for (const el of findAllDescendants(root, 'element')) {
          if (el.attrs.name && !elements.includes(el.attrs.name)) {
            elements.push(el.attrs.name);
          }
        }
        for (const ct of findAllDescendants(root, 'complexType')) {
          if (ct.attrs.name && !complexTypes.includes(ct.attrs.name)) {
            complexTypes.push(ct.attrs.name);
          }
        }
      }
      if (kind === 'JCA') {
        for (const prop of findAllDescendants(root, 'property')) {
          if (prop.attrs.name) {
            properties[prop.attrs.name] = prop.attrs.value || prop.text;
          }
        }
        for (const ep of findAllDescendants(root, 'endpoint-interaction')) {
          if (ep.attrs.operation) operations.push(ep.attrs.operation);
          if (ep.attrs.portType) properties.portType = ep.attrs.portType;
        }
        for (const act of findAllDescendants(root, 'endpoint-activation')) {
          if (act.attrs.operation) operations.push(act.attrs.operation);
          if (act.attrs.portType) properties.portType = act.attrs.portType;
        }
      }
    }
  } catch {
    // Graceful degradation
  }

  return {
    name,
    kind,
    filePath,
    normalizedPath,
    targetNamespace,
    operations,
    elements,
    complexTypes,
    properties,
    sha256,
  };
}

/**
 * Static-only JavaScript library function signature extractor.
 * NEVER evaluates or executes extracted customer JavaScript!
 */
export function parseJsLibraryStatic(
  content: string,
  filePath: string,
  sha256: string
): CanonicalJsLibrary {
  const name = filePath.split('/').pop() || filePath;
  const functions: { name: string; params: string[]; lineNumber?: number }[] = [];
  const lines = content.split(/\r?\n/);

  const fnDeclRe = /^\s*(?:export\s+)?(?:async\s+)?function\s+([a-zA-Z_$][\w$]*)\s*\(([^)]*)\)/;
  const constFnRe = /^\s*(?:export\s+)?(?:const|let|var)\s+([a-zA-Z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\(([^)]*)\)\s*=>|function\s*\(([^)]*)\))/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m1 = fnDeclRe.exec(line);
    if (m1) {
      const params = m1[2].split(',').map((s) => s.trim()).filter(Boolean);
      functions.push({ name: m1[1], params, lineNumber: i + 1 });
      continue;
    }
    const m2 = constFnRe.exec(line);
    if (m2) {
      const paramStr = m2[2] ?? m2[3] ?? '';
      const params = paramStr.split(',').map((s) => s.trim()).filter(Boolean);
      functions.push({ name: m2[1], params, lineNumber: i + 1 });
    }
  }

  return { name, filePath, functions, sha256 };
}

/**
 * Parses OIC schedule XML definition
 */
export function parseScheduleFile(
  content: string,
  filePath: string
): ScheduleDefinition | null {
  try {
    const roots = parseOrderedXml(content, filePath);
    const root = roots[0];
    if (!root) return null;
    const parameters: ScheduleDefinition['parameters'] = [];
    for (const p of findAllDescendants(root, 'parameter')) {
      const pName = p.attrs.name || getChildText(p, 'name');
      if (pName) {
        parameters.push({
          name: pName,
          defaultValue: p.attrs.defaultValue || getChildText(p, 'defaultValue'),
          description: p.attrs.description || getChildText(p, 'description'),
        });
      }
    }
    return {
      frequency: getChildText(root, 'frequency') || root.attrs.frequency,
      icalExpression: getChildText(root, 'icalExpression') || getChildText(root, 'recurrence'),
      timezone: getChildText(root, 'timezone') || root.attrs.timezone,
      startDate: getChildText(root, 'startDate'),
      parameters,
      sourceFile: filePath,
    };
  } catch {
    return null;
  }
}
