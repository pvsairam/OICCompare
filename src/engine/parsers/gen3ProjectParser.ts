/**
 * Order-Preserving OIC Gen3 / Gen2 project.xml Parser
 * Extracts exact orchestration control flow, adapters, processors, scopes,
 * switch branches, parallel lanes, loops, fault handlers, business identifiers,
 * and variables with traceable source line evidence.
 */

import type {
  ActivityKind,
  AssignmentEntry,
  BusinessIdentifier,
  CanonicalActivity,
  DiagnosticMessage,
  IntegrationVariable,
  StageFileConfig,
} from '../model/canonical';
import {
  findAllDescendants,
  findChildren,
  findFirstChild,
  getChildText,
  locateXmlEvidence,
  parseOrderedXml,
  type XmlNode,
} from './xmlOrdered';

interface IndexedApplication {
  refId: string;
  name: string;
  role: string;
  adapterType: string;
  adapterCode: string;
  connectionId?: string;
  endpoint?: string;
  operation?: string;
  httpMethod?: string;
  jcaProperties: Record<string, string>;
}

interface IndexedProcessor {
  refId: string;
  type: string;
  role: string;
  name?: string;
  resourcePath?: string;
  stageOperation?: string;
  jsLibrary?: string;
  jsFunction?: string;
  targetIntegration?: string;
  exprPropertiesPaths: string[];
  jcaPath?: string;
}

export interface Gen3ProjectParseOutput {
  code: string;
  name: string;
  version: string;
  description?: string;
  pattern: string;
  activities: CanonicalActivity[];
  flatActivities: CanonicalActivity[];
  businessIdentifiers: BusinessIdentifier[];
  variables: IntegrationVariable[];
  connectionsUsed: string[];
  childIntegrations: string[];
  librariesUsed: string[];
  diagnostics: DiagnosticMessage[];
}

const TAG_TO_KIND: Record<string, ActivityKind> = {
  receive: 'trigger',
  trigger: 'trigger',
  scheduleTrigger: 'trigger',
  invoke: 'invoke',
  transformer: 'map',
  map: 'map',
  assign: 'assign',
  dataStitch: 'stitch',
  stitch: 'stitch',
  switch: 'switch',
  if: 'switch',
  case: 'case',
  when: 'case',
  otherwise: 'otherwise',
  else: 'otherwise',
  forEach: 'forEach',
  for: 'forEach',
  while: 'while',
  scope: 'scope',
  try: 'try',
  parallel: 'parallel',
  flow: 'parallel',
  branch: 'branch',
  catch: 'catch',
  catchAll: 'catchAll',
  stageFile: 'stageFile',
  activityStreamLogger: 'logger',
  logger: 'logger',
  notification: 'notification',
  wait: 'wait',
  throw: 'throw',
  throwNewFault: 'throw',
  rethrow: 'rethrow',
  stop: 'stop',
  return: 'return',
  reply: 'return',
  faultReturn: 'return',
  callIntegration: 'callIntegration',
  localInvoke: 'callIntegration',
  javascript: 'jsCall',
  jsCall: 'jsCall',
};

const SKIP_STRUCTURAL_TAGS = new Set([
  'integrationMetadata',
  'tracking',
  'businessIdentifiers',
  'variables',
  'variable',
  'expression',
  'condition',
  'copy',
  'operation',
  'properties',
  'property',
  'metadata',
  'description',
  'message',
  'endpoint',
  'parameters',
  'loopConfig',
  'stageConfig',
]);

function normalizeRefUri(refUri?: string): string | undefined {
  if (!refUri) return undefined;
  return refUri
    .replace(/processor_\d+/g, 'processor_N')
    .replace(/resourcegroup_\d+/g, 'resourcegroup_N')
    .replace(/application_\d+/g, 'application_N')
    .replace(/inbound_\d+/g, 'inbound_N')
    .replace(/outbound_\d+/g, 'outbound_N');
}

function extractJcaPropsFromXml(jcaXml: string, filePath: string): Record<string, string> {
  const props: Record<string, string> = {};
  try {
    const roots = parseOrderedXml(jcaXml, filePath);
    const root = roots[0];
    if (!root) return props;
    for (const p of findAllDescendants(root, 'property')) {
      const k = p.attrs.name;
      const v = p.attrs.value ?? p.text;
      if (k && v !== undefined && v !== '') {
        props[k] = v;
      }
    }
    for (const ep of findAllDescendants(root, 'endpoint-interaction')) {
      if (ep.attrs.operation) props.jcaOperation = ep.attrs.operation;
      if (ep.attrs.portType) props.portType = ep.attrs.portType;
    }
    for (const act of findAllDescendants(root, 'endpoint-activation')) {
      if (act.attrs.operation) props.jcaOperation = act.attrs.operation;
      if (act.attrs.portType) props.portType = act.attrs.portType;
    }
  } catch {
    // Graceful fallback
  }
  return props;
}

function indexApplications(
  flowNode: XmlNode,
  availableFiles: string[],
  fileContentLookup: Record<string, string>
): Map<string, IndexedApplication> {
  const map = new Map<string, IndexedApplication>();
  for (const app of findChildren(flowNode, 'application')) {
    const refId = app.attrs.name || app.attrs.id || '';
    if (!refId) continue;
    const adapter = findFirstChild(app, 'adapter');
    const role = getChildText(app, 'role') || app.attrs.role || 'UNKNOWN';
    const adapterName =
      (adapter && (getChildText(adapter, 'name') || adapter.attrs.name)) ||
      getChildText(app, 'connectionName') ||
      refId;
    const adapterTypeRaw =
      (adapter && (getChildText(adapter, 'type') || adapter.attrs.type)) ||
      getChildText(app, 'type') ||
      'Adapter';
    const adapterCode =
      (adapter && (getChildText(adapter, 'code') || adapter.attrs.code)) ||
      getChildText(app, 'code') ||
      '';
    const connectionId =
      (adapter && (getChildText(adapter, 'connectionId') || adapter.attrs.connectionId)) ||
      getChildText(app, 'connectionId') ||
      adapterCode ||
      adapterName;
    const outbound = findFirstChild(app, 'outbound');
    const inbound = findFirstChild(app, 'inbound');
    const binding =
      (outbound && getChildText(outbound, 'binding')) ||
      (inbound && getChildText(inbound, 'binding'));

    // Find linked JCA file for this application_N to extract HTTP verb, URI, security policy, samples, FTP settings
    const jcaPath = availableFiles.find(
      (f) => f.includes(`/${refId}/`) && f.toLowerCase().endsWith('.jca')
    );
    const jcaProperties =
      jcaPath && fileContentLookup[jcaPath]
        ? extractJcaPropsFromXml(fileContentLookup[jcaPath], jcaPath)
        : {};

    const adapterType = binding
      ? `${binding.toUpperCase()} Adapter`
      : adapterTypeRaw === 'app-adapter'
      ? (adapterCode.toUpperCase().includes('SFTP') || adapterCode.toUpperCase().includes('FTP')
          ? 'FTP / SFTP Adapter'
          : adapterCode.toUpperCase().includes('REST')
          ? 'REST Adapter'
          : adapterCode.toUpperCase().includes('SOAP')
          ? 'SOAP Adapter'
          : adapterCode.toUpperCase().includes('ERP')
          ? 'Oracle ERP Adapter'
          : 'Application Adapter')
      : adapterTypeRaw;
    const endpoint =
      getChildText(app, 'endpoint') ||
      getChildText(app, 'endpointUrl') ||
      (adapter && getChildText(adapter, 'endpoint')) ||
      jcaProperties.ResourceURI ||
      jcaProperties.RelativeURI ||
      jcaProperties.connectionUrl;
    const operation =
      (outbound && getChildText(outbound, 'operation')) ||
      (inbound && getChildText(inbound, 'operation')) ||
      jcaProperties.Operation ||
      jcaProperties.jcaOperation ||
      getChildText(app, 'operation') ||
      (adapter && getChildText(adapter, 'operation'));
    const httpMethod =
      getChildText(app, 'httpMethod') ||
      (adapter && getChildText(adapter, 'httpMethod')) ||
      jcaProperties.HttpVerb;

    map.set(refId, {
      refId,
      name: adapterName,
      role,
      adapterType,
      adapterCode,
      connectionId,
      endpoint,
      operation,
      httpMethod,
      jcaProperties,
    });
  }
  return map;
}

function indexProcessors(
  flowNode: XmlNode,
  availableFiles: string[]
): Map<string, IndexedProcessor> {
  const map = new Map<string, IndexedProcessor>();
  for (const proc of findChildren(flowNode, 'processor')) {
    const refId = proc.attrs.name || proc.attrs.id || '';
    if (!refId) continue;
    const type = getChildText(proc, 'type') || proc.attrs.type || 'processor';
    const role = getChildText(proc, 'role') || proc.attrs.role || '';
    const name =
      getChildText(proc, 'processorName') ||
      getChildText(proc, 'displayName') ||
      proc.attrs.displayName;
    const stageOperation =
      getChildText(proc, 'operation') ||
      getChildText(proc, 'stageOperation') ||
      proc.attrs.operation;
    const jsLibrary = getChildText(proc, 'library') || proc.attrs.library;
    const jsFunction = getChildText(proc, 'function') || proc.attrs.function;
    const targetIntegration =
      getChildText(proc, 'targetIntegration') ||
      getChildText(proc, 'integrationCode') ||
      proc.attrs.targetIntegration;

    let explicitResource = getChildText(proc, 'resourceRef') || proc.attrs.resourceRef;
    const exprPropertiesPaths: string[] = [];
    let jcaPath: string | undefined;

    for (const rg of findChildren(proc, 'resourceGroup')) {
      for (const res of findChildren(rg, 'resource')) {
        const loc = res.attrs.location || '';
        const resType = (res.attrs.type || '').toLowerCase();
        const normalizedLoc = loc.replace(/^\.\.\//, '');
        const matchedFile =
          availableFiles.find((f) => f.endsWith(normalizedLoc)) ||
          availableFiles.find((f) => f.includes(`/${refId}/`) && f.endsWith(loc.split('/').pop() || ''));
        if (resType === 'xslt' || loc.toLowerCase().endsWith('.xsl')) {
          explicitResource = matchedFile || explicitResource;
        } else if (loc.toLowerCase().endsWith('expr.properties')) {
          if (matchedFile) exprPropertiesPaths.push(matchedFile);
        } else if (resType === 'jca' || loc.toLowerCase().endsWith('.jca')) {
          jcaPath = matchedFile;
        }
      }
    }

    let resourcePath: string | undefined = explicitResource;
    if (!resourcePath && (type === 'transformer' || type === 'map' || role.includes('map'))) {
      resourcePath = availableFiles.find(
        (f) => f.includes(`/${refId}/`) && f.toLowerCase().endsWith('.xsl')
      );
    }
    if (exprPropertiesPaths.length === 0) {
      for (const f of availableFiles) {
        if (f.includes(`/${refId}/`) && f.toLowerCase().endsWith('expr.properties')) {
          exprPropertiesPaths.push(f);
        }
      }
    }

    map.set(refId, {
      refId,
      type,
      role,
      name,
      resourcePath,
      stageOperation,
      jsLibrary,
      jsFunction,
      targetIntegration,
      exprPropertiesPaths,
      jcaPath,
    });
  }
  return map;
}

function extractAssignments(node: XmlNode): AssignmentEntry[] {
  const entries: AssignmentEntry[] = [];
  for (const child of node.children) {
    if (child.tag === 'copy' || child.tag === 'assignment' || child.tag === 'stitchEntry') {
      const variable =
        child.attrs.to ||
        child.attrs.variable ||
        getChildText(child, 'to') ||
        getChildText(child, 'variable') ||
        'var';
      const expression =
        child.attrs.from ||
        child.attrs.expression ||
        getChildText(child, 'from') ||
        getChildText(child, 'expression') ||
        child.text ||
        '';
      const opAttr = (child.attrs.operation || getChildText(child, 'operation') || 'assign').toLowerCase();
      const operation: AssignmentEntry['operation'] =
        opAttr === 'append' ? 'append' : opAttr === 'remove' ? 'remove' : 'assign';
      entries.push({ variable, expression, operation });
    }
  }
  return entries;
}

function extractProperties(node: XmlNode): Record<string, string> {
  const props: Record<string, string> = {};
  for (const [k, v] of Object.entries(node.attrs)) {
    // Keep clean attributes (avoid duplicates from namespace stripping)
    if (k.includes(':')) continue;
    props[k] = v;
  }
  const propsNode = findFirstChild(node, 'properties');
  if (propsNode) {
    for (const p of findChildren(propsNode, 'property')) {
      const k = p.attrs.name || p.attrs.key;
      const v = p.attrs.value || p.text;
      if (k) props[k] = v;
    }
  }
  return props;
}

export function parseGen3ProjectXml(
  xmlContent: string,
  filePath: string,
  availableFiles: string[],
  fileContentLookup: Record<string, string> = {}
): Gen3ProjectParseOutput | null {
  const diagnostics: DiagnosticMessage[] = [];
  let roots: XmlNode[];
  try {
    roots = parseOrderedXml(xmlContent, filePath);
  } catch (err) {
    diagnostics.push({
      severity: 'error',
      code: 'PROJECT_XML_PARSE_ERROR',
      message: `Failed to parse ${filePath}: ${err instanceof Error ? err.message : String(err)}`,
      filePath,
    });
    return null;
  }

  const projectNode = roots.find((r) => r.tag === 'icsproject' || r.tag === 'project');
  if (!projectNode) return null;

  const flowNode = findFirstChild(projectNode, 'icsflow') || projectNode;
  const code =
    getChildText(projectNode, 'projectCode') ||
    projectNode.attrs.code ||
    projectNode.attrs.name ||
    'UNKNOWN_INTEGRATION';
  const name =
    getChildText(projectNode, 'projectName') ||
    projectNode.attrs.name ||
    code;
  const version =
    getChildText(projectNode, 'projectVersion') ||
    projectNode.attrs.version ||
    '01.00.0000';
  const description = getChildText(projectNode, 'description');
  const pattern =
    getChildText(projectNode, 'projectType') ||
    getChildText(projectNode, 'modelType') ||
    projectNode.attrs.pattern ||
    'App Driven Orchestration';

  const apps = indexApplications(flowNode, availableFiles, fileContentLookup);
  const procs = indexProcessors(flowNode, availableFiles);
  const xmlLines = xmlContent.split(/\r?\n/);

  // Extract Business Identifiers (supports both <businessIdentifier> and real OIC <trackingVariable>)
  const businessIdentifiers: BusinessIdentifier[] = [];
  for (const biNode of findAllDescendants(projectNode, 'businessIdentifier')) {
    const biName = biNode.attrs.name || getChildText(biNode, 'name');
    if (biName) {
      businessIdentifiers.push({
        name: biName,
        primary: biNode.attrs.primary === 'true' || getChildText(biNode, 'primary') === 'true',
        expression: biNode.attrs.expression || getChildText(biNode, 'expression') || biNode.text,
        sourceFile: filePath,
      });
    }
  }
  for (const tvNode of findAllDescendants(projectNode, 'trackingVariable')) {
    const tvName = getChildText(tvNode, 'name') || tvNode.attrs.name;
    const tvXpath = getChildText(tvNode, 'xpath');
    if (tvName && (tvXpath || !/^tracking_var_\d+$/i.test(tvName))) {
      businessIdentifiers.push({
        name: tvName,
        primary: getChildText(tvNode, 'primary') === 'true',
        expression: tvXpath,
        sourceFile: filePath,
      });
    }
  }

  // Extract Global Variables
  const variables: IntegrationVariable[] = [];
  for (const varNode of findAllDescendants(projectNode, 'variable')) {
    const varName = varNode.attrs.name || getChildText(varNode, 'name');
    if (varName) {
      variables.push({
        name: varName,
        dataType: varNode.attrs.type || getChildText(varNode, 'type') || 'string',
        scope: varNode.attrs.scope === 'local' ? 'local' : 'global',
        initialValue: varNode.attrs.initialValue || getChildText(varNode, 'initialValue'),
        sourceFile: filePath,
      });
    }
  }

  // Locate orchestration container
  let orchestrationRoot =
    findFirstChild(flowNode, 'orchestration') ||
    findFirstChild(flowNode, 'globalTry');

  if (!orchestrationRoot) {
    for (const ctx of findChildren(flowNode, 'messageContext')) {
      const candidate = findFirstChild(ctx, 'orchestration') || findFirstChild(ctx, 'globalTry');
      if (candidate) {
        orchestrationRoot = candidate;
        break;
      }
    }
  }

  const connectionsUsed = new Set<string>();
  const childIntegrations = new Set<string>();
  const librariesUsed = new Set<string>();
  const flatActivities: CanonicalActivity[] = [];
  let seqCounter = 0;
  let lineCursor = 0;

  const walkElement = (
    node: XmlNode,
    parentId: string | null,
    parentStructuralPath: string,
    orderIndex: number,
    depth: number
  ): CanonicalActivity | null => {
    if (SKIP_STRUCTURAL_TAGS.has(node.tag)) return null;

    // Unwrap pure container wrapper <globalTry> by descending into its children at caller level
    let kind: ActivityKind = TAG_TO_KIND[node.tag] || 'unknown';
    const rawId = node.attrs.id || node.attrs.name;
    const refUri = node.attrs.refUri || getChildText(node, 'refUri');
    const normalizedRefUri = normalizeRefUri(refUri);

    let displayName =
      node.attrs.displayName ||
      node.attrs.name ||
      getChildText(node, 'name') ||
      node.attrs.id ||
      node.tag;

    let adapterName: string | undefined;
    let adapterType: string | undefined;
    let adapterCode: string | undefined;
    let connectionId: string | undefined;
    let operation = node.attrs.operation || getChildText(node, 'operation');
    let endpoint =
      node.attrs.endpoint ||
      getChildText(node, 'endpoint') ||
      getChildText(node, 'endpointUrl');
    let httpMethod = node.attrs.httpMethod || getChildText(node, 'httpMethod');
    let mappingFilePath = node.attrs.mappingRef || getChildText(node, 'mappingRef');
    let stageFileConfig: StageFileConfig | undefined;
    let targetIntegrationCode =
      node.attrs.targetIntegration || getChildText(node, 'targetIntegration');
    let jsLibraryRef = node.attrs.library || getChildText(node, 'library');
    let jsFunctionName = node.attrs.function || getChildText(node, 'function');
    const extraAdapterProps: Record<string, string> = {};

    // Enrich from indexed applications & processors
    if (refUri) {
      const appMatch = refUri.match(/^(application_\d+)/);
      if (appMatch) {
        const app = apps.get(appMatch[1]);
        if (app) {
          adapterName = app.name;
          adapterType = app.adapterType;
          adapterCode = app.adapterCode;
          connectionId = app.connectionId;
          if (!endpoint && app.endpoint) endpoint = app.endpoint;
          if (!operation && app.operation) operation = app.operation;
          if (!httpMethod && app.httpMethod) httpMethod = app.httpMethod;
          Object.assign(extraAdapterProps, app.jcaProperties);
          if (
            !node.attrs.displayName &&
            (!node.attrs.name || /^(FTP|REST|SOAP|ERP|DB)\d+$/i.test(node.attrs.name))
          ) {
            displayName = kind === 'return' ? `Reply (${app.name})` : app.name;
          }
          if (connectionId) connectionsUsed.add(connectionId);
        }
      }

      const procMatch = refUri.match(/^(processor_\d+)/);
      if (procMatch) {
        const proc = procs.get(procMatch[1]);
        if (proc) {
          const exprEntries: Record<string, string> = {};
          for (const epPath of proc.exprPropertiesPaths) {
            const rawText = fileContentLookup[epPath];
            if (!rawText) continue;
            const roleKey = epPath.split('/').pop() || 'expr';
            for (const ln of rawText.split(/\r?\n/)) {
              const sep = ln.indexOf(':');
              if (sep > 0) {
                const k = ln.slice(0, sep).trim();
                const v = ln.slice(sep + 1).trim();
                if (v) exprEntries[`${roleKey}.${k}`] = v;
              }
            }
          }

          if (proc.type === 'transformer' || proc.type === 'map') {
            kind = 'map';
            if (!mappingFilePath && proc.resourcePath) {
              mappingFilePath = proc.resourcePath;
            }
            if (!node.attrs.name && !proc.name) {
              displayName = `Map (${node.attrs.id || proc.refId})`;
            }
          } else if (proc.type.toLowerCase().includes('stage')) {
            kind = 'stageFile';
            const jcaText = proc.jcaPath ? fileContentLookup[proc.jcaPath] : undefined;
            const jcaProps = jcaText && proc.jcaPath ? extractJcaPropsFromXml(jcaText, proc.jcaPath) : {};
            Object.assign(extraAdapterProps, jcaProps);
            const jcaOp = jcaProps.Operation || jcaProps.jcaOperation;
            const fnExpr = Object.entries(exprEntries).find(([k]) =>
              k.toLowerCase().includes('filename') && k.endsWith('.XpathExpression')
            )?.[1];
            const dirExpr = Object.entries(exprEntries).find(([k]) =>
              k.toLowerCase().includes('dirname') && k.endsWith('.XpathExpression')
            )?.[1];
            stageFileConfig = {
              operation: proc.stageOperation || jcaOp || node.attrs.operation || 'ReadFile',
              fileName: fnExpr || node.attrs.fileName || getChildText(node, 'fileName'),
              directory: dirExpr || node.attrs.directory || getChildText(node, 'directory'),
              schemaRef:
                jcaProps.ICSUploadSchemaElement ||
                node.attrs.schemaRef ||
                getChildText(node, 'schemaRef'),
            };
          } else if (proc.type === 'catch' || proc.type === 'catchAll') {
            if (!node.attrs.name && !proc.name) {
              displayName = proc.type === 'catchAll' ? 'Catch All Faults' : 'Fault Handler';
            }
          } else if (proc.type === 'for' || proc.type === 'forEach') {
            kind = 'forEach';
            const xpathExpr = Object.entries(exprEntries).find(([k]) =>
              k.endsWith('.XpathExpression')
            )?.[1];
            const varName = Object.entries(exprEntries).find(([k]) =>
              k.endsWith('.VariableName')
            )?.[1];
            if (xpathExpr) node.attrs.repeatingElement = xpathExpr;
            if (varName) node.attrs.currentElementName = varName;
          } else if (proc.type === 'activityStreamLogger') {
            kind = 'logger';
            const logExpr = Object.entries(exprEntries).find(([k]) =>
              k.endsWith('.XpathExpression')
            )?.[1];
            if (logExpr) node.attrs.message = logExpr;
          } else if (proc.type.toLowerCase().includes('javascript') || proc.type === 'js') {
            kind = 'jsCall';
            jsLibraryRef = jsLibraryRef || proc.jsLibrary;
            jsFunctionName = jsFunctionName || proc.jsFunction;
          } else if (proc.type.toLowerCase().includes('localinvoke') || proc.type === 'callIntegration') {
            kind = 'callIntegration';
            targetIntegrationCode = targetIntegrationCode || proc.targetIntegration;
          }
          if (!node.attrs.name && proc.name) {
            displayName = proc.name;
          }
        }
      }
    }

    if (kind === 'stageFile' && !stageFileConfig) {
      const sc = findFirstChild(node, 'stageConfig');
      stageFileConfig = {
        operation:
          node.attrs.operation ||
          getChildText(node, 'operation') ||
          sc?.attrs.operation ||
          'Write',
        fileName: node.attrs.fileName || getChildText(node, 'fileName') || sc?.attrs.fileName,
        directory: node.attrs.directory || getChildText(node, 'directory') || sc?.attrs.directory,
        schemaRef: node.attrs.schemaRef || getChildText(node, 'schemaRef') || sc?.attrs.schemaRef,
      };
    }

    if (kind === 'callIntegration' && targetIntegrationCode) {
      childIntegrations.add(targetIntegrationCode);
    }
    if (kind === 'jsCall' && jsLibraryRef) {
      librariesUsed.add(jsLibraryRef);
    }
    if (node.attrs.connectionId) {
      connectionId = node.attrs.connectionId;
      connectionsUsed.add(connectionId);
    }

    // Condition / Loop / Logger / Wait / Fault details
    const conditionExpression =
      node.attrs.condition ||
      node.attrs.test ||
      getChildText(node, 'condition') ||
      getChildText(node, 'expression');
    const loopExpression =
      node.attrs.repeatingElement ||
      node.attrs.collection ||
      getChildText(node, 'repeatingElement') ||
      (kind === 'while' ? conditionExpression : undefined);
    const loopVariable =
      node.attrs.currentElementName ||
      node.attrs.iterator ||
      getChildText(node, 'currentElementName');
    const logMessage =
      kind === 'logger'
        ? node.attrs.message || getChildText(node, 'message') || node.text
        : undefined;
    const waitDuration =
      kind === 'wait'
        ? node.attrs.duration || getChildText(node, 'duration')
        : undefined;
    const faultName =
      kind === 'catch' || kind === 'throw'
        ? node.attrs.faultName || getChildText(node, 'faultName') || 'DefaultFault'
        : undefined;

    const assignments =
      kind === 'assign' || kind === 'stitch' ? extractAssignments(node) : undefined;

    seqCounter++;
    const id = `act_${seqCounter}`;
    const structuralKey = `${parentStructuralPath}/${kind}:${displayName}`;

    const ev = locateXmlEvidence(xmlLines, node.rawTag, node.attrs.name || node.attrs.id, lineCursor);
    lineCursor = ev.nextSearchLine;

    const activity: CanonicalActivity = {
      id,
      structuralKey,
      rawId,
      name: displayName,
      kind,
      rawTag: node.rawTag,
      description: node.attrs.description || getChildText(node, 'description'),
      refUri,
      normalizedRefUri,
      adapterName,
      adapterType,
      adapterCode,
      connectionId,
      operation,
      endpoint,
      httpMethod,
      conditionExpression: kind === 'case' || kind === 'while' || kind === 'switch' ? conditionExpression : undefined,
      loopExpression,
      loopVariable,
      stageFileConfig,
      assignments: assignments && assignments.length > 0 ? assignments : undefined,
      mappingFilePath,
      targetIntegrationCode,
      jsLibraryRef,
      jsFunctionName,
      logMessage,
      waitDuration,
      faultName,
      properties: { ...extraAdapterProps, ...extractProperties(node) },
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

    // Traverse ordered child nodes (preserving exact XML sibling sequence!)
    let childOrder = 0;
    let faultOrder = 0;
    for (const child of node.children) {
      if (SKIP_STRUCTURAL_TAGS.has(child.tag)) continue;

      if (child.tag === 'catch' || child.tag === 'catchAll') {
        const faultAct = walkElement(child, activity.id, structuralKey, faultOrder++, depth + 1);
        if (faultAct) activity.faultHandlers.push(faultAct);
      } else if (child.tag === 'faultHandlers') {
        for (const fh of child.children) {
          const faultAct = walkElement(fh, activity.id, structuralKey, faultOrder++, depth + 1);
          if (faultAct) activity.faultHandlers.push(faultAct);
        }
      } else if (child.tag === 'sequence') {
        // Flatten transparent <sequence> wrappers while preserving strict order
        for (const seqChild of child.children) {
          const sub = walkElement(seqChild, activity.id, structuralKey, childOrder++, depth + 1);
          if (sub) activity.children.push(sub);
        }
      } else {
        const sub = walkElement(child, activity.id, structuralKey, childOrder++, depth + 1);
        if (sub) activity.children.push(sub);
      }
    }

    return activity;
  };

  const rootActivities: CanonicalActivity[] = [];
  if (orchestrationRoot) {
    // If orchestration contains <globalTry>, unwrap <globalTry> children directly as top-level sequence,
    // and attach any global <catch>/<catchAll> at root level.
    const globalTry =
      orchestrationRoot.tag === 'globalTry'
        ? orchestrationRoot
        : findFirstChild(orchestrationRoot, 'globalTry');

    const containerNodes = globalTry ? globalTry.children : orchestrationRoot.children;
    let idx = 0;
    for (const child of containerNodes) {
      const act = walkElement(child, null, '', idx++, 0);
      if (act) rootActivities.push(act);
    }

    // Also capture global fault handlers attached as siblings of <globalTry> under <orchestration>
    if (globalTry && orchestrationRoot.tag === 'orchestration') {
      for (const sibling of orchestrationRoot.children) {
        if (sibling.tag === 'catch' || sibling.tag === 'catchAll' || sibling.tag === 'globalFaultHandler') {
          const act = walkElement(sibling, null, '', idx++, 0);
          if (act) rootActivities.push(act);
        }
      }
    }
  } else {
    diagnostics.push({
      severity: 'warning',
      code: 'NO_ORCHESTRATION_NODE',
      message: `No <orchestration> or <globalTry> block found in ${filePath}.`,
      filePath,
    });
  }

  return {
    code,
    name,
    version,
    description,
    pattern,
    activities: rootActivities,
    flatActivities,
    businessIdentifiers,
    variables,
    connectionsUsed: Array.from(connectionsUsed),
    childIntegrations: Array.from(childIntegrations),
    librariesUsed: Array.from(librariesUsed),
    diagnostics,
  };
}
