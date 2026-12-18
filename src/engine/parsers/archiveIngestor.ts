/**
 * Master Oracle Integration Cloud Archive Ingestor (IAR, CAR, PAR)
 * Runs 100% locally in Browser, Web Worker, or Node.
 * Uses fflate for high-speed ZIP extraction with strict decompression bomb protection,
 * full entry manifest accounting, nested .iar support for CAR/PAR projects,
 * and sensitive-data detection.
 */

import { unzipSync } from 'fflate';
import type {
  ArchiveEntryRecord,
  ArchiveFormat,
  CanonicalConnection,
  CanonicalIntegration,
  CanonicalJsLibrary,
  CanonicalLookup,
  CanonicalMapping,
  CanonicalSchema,
  DiagnosticMessage,
  EntryCategory,
  ParsedArchive,
  ProjectMetadata,
  ScheduleDefinition,
  SensitiveFinding,
} from '../model/canonical';
import {
  ArchiveSecurityError,
  computeSha256Hex,
  DEFAULT_SECURITY_LIMITS,
  sanitizeArchivePath,
  scanSensitiveContent,
  validateArchiveSize,
  validateUncompressedEntry,
  type ArchiveSecurityLimits,
} from '../security/archiveGuard';
import {
  parseConnectionFile,
  parseDvmLookup,
  parseJsLibraryStatic,
  parsePropertiesFile,
  parseScheduleFile,
  parseSchemaFile,
} from './artifactParsers';
import { parseBpelXml } from './bpelParser';
import { parseGen3ProjectXml } from './gen3ProjectParser';
import { parseXsltMapping } from './xsltMapperParser';

const TEXT_EXTENSIONS = new Set([
  '.xml',
  '.xsl',
  '.xslt',
  '.bpel',
  '.wsdl',
  '.xsd',
  '.jca',
  '.dvm',
  '.json',
  '.js',
  '.properties',
  '.txt',
  '.csv',
  '.yaml',
  '.yml',
  '.md',
  '.html',
  '.mf',
]);

function getExtension(path: string): string {
  const idx = path.lastIndexOf('.');
  return idx >= 0 ? path.slice(idx).toLowerCase() : '';
}

function classifyEntry(path: string): { category: EntryCategory; isText: boolean } {
  const lower = path.toLowerCase();
  const ext = getExtension(lower);

  if (ext === '.iar' || ext === '.car' || ext === '.par') {
    return { category: 'nested-archive', isText: false };
  }
  if (lower.endsWith('project-inf/project.xml') || lower.endsWith('/project.xml') || lower === 'project.xml') {
    return { category: 'project-xml', isText: true };
  }
  if (ext === '.bpel') return { category: 'bpel', isText: true };
  if (ext === '.xsl' || ext === '.xslt') return { category: 'xslt', isText: true };
  if (lower.includes('appinstances/') || (lower.includes('connections/') && (ext === '.json' || ext === '.xml'))) {
    return { category: 'connection', isText: true };
  }
  if (ext === '.jca') return { category: 'jca', isText: true };
  if (ext === '.wsdl') return { category: 'wsdl', isText: true };
  if (ext === '.xsd') return { category: 'xsd', isText: true };
  if (ext === '.dvm') return { category: 'dvm', isText: true };
  if (ext === '.js') return { category: 'javascript', isText: true };
  if (lower.includes('schedule') && ext === '.xml') return { category: 'schedule', isText: true };
  if (ext === '.properties') return { category: 'properties', isText: true };
  if (lower.endsWith('project.json') || lower.endsWith('manifest.json') || lower.endsWith('manifest.xml')) {
    return { category: 'project-manifest', isText: true };
  }
  // Oracle internal designer metadata JSON/XML files are not API schemas
  if (
    lower.endsWith('analysis.json') ||
    lower.endsWith('project_messages.json') ||
    /layout\d*\.json$/i.test(lower) ||
    lower.endsWith('stateinfo.json') ||
    lower.endsWith('_stateinfo.xml')
  ) {
    return { category: 'other', isText: true };
  }
  if (ext === '.json') return { category: 'json-schema', isText: true };
  if (TEXT_EXTENSIONS.has(ext)) return { category: 'other', isText: true };
  return { category: 'binary', isText: false };
}

function normalizeEntryPath(path: string): string {
  return path
    .replace(/processor_\d+/g, 'processor_N')
    .replace(/resourcegroup_\d+/g, 'resourcegroup_N')
    .replace(/application_\d+/g, 'application_N')
    .replace(/inbound_\d+/g, 'inbound_N')
    .replace(/outbound_\d+/g, 'outbound_N')
    .replace(/_\d{2}\.\d{2}\.\d{4}\//g, '_VERSION/');
}

function detectArchiveFormat(filename: string, entryPaths: string[]): ArchiveFormat {
  const lowerName = filename.toLowerCase();
  const hasProjectJson = entryPaths.some(
    (p) => p.toLowerCase() === 'project.json' || p.toLowerCase().endsWith('/project.json')
  );
  const projectXmlCount = entryPaths.filter((p) =>
    p.toLowerCase().endsWith('project.xml')
  ).length;
  const nestedIarCount = entryPaths.filter((p) =>
    p.toLowerCase().endsWith('.iar')
  ).length;

  if (lowerName.endsWith('.car') || hasProjectJson || nestedIarCount > 0) {
    return 'CAR';
  }
  if (lowerName.endsWith('.par') || projectXmlCount > 1) {
    return 'PAR';
  }
  if (
    lowerName.endsWith('.iar') ||
    projectXmlCount === 1 ||
    entryPaths.some((p) => p.toLowerCase().includes('icspackage/'))
  ) {
    return 'IAR';
  }
  return 'UNKNOWN';
}

interface RawExtractedFile {
  path: string;
  data: Uint8Array;
}

function extractZipSafely(
  buffer: Uint8Array,
  limits: ArchiveSecurityLimits,
  depth: number,
  prefix: string,
  diagnostics: DiagnosticMessage[]
): RawExtractedFile[] {
  if (depth > limits.maxNestingDepth) {
    throw new ArchiveSecurityError(
      'NESTING_DEPTH_EXCEEDED',
      `Nested archive depth exceeded safety limit (${limits.maxNestingDepth}).`
    );
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(buffer, {
      filter: (file) => {
        // Pre-decompression size check (decompression bomb defense!)
        const safePath = sanitizeArchivePath(file.name);
        if (file.originalSize > limits.maxSingleEntryBytes) {
          throw new ArchiveSecurityError(
            'ENTRY_TOO_LARGE',
            `Entry "${safePath}" declares uncompressed size ${file.originalSize} exceeding limit.`
          );
        }
        return !file.name.endsWith('/');
      },
    });
  } catch (err) {
    if (err instanceof ArchiveSecurityError) throw err;
    throw new ArchiveSecurityError(
      'CORRUPTED_ZIP',
      `Unable to extract ZIP archive: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const results: RawExtractedFile[] = [];
  let runningBytes = 0;
  let count = 0;

  for (const [rawName, data] of Object.entries(unzipped)) {
    const cleanPath = sanitizeArchivePath(rawName);
    if (!cleanPath) continue;
    count++;
    validateUncompressedEntry(
      cleanPath,
      data.byteLength,
      Math.max(1, Math.floor(buffer.byteLength / Math.max(1, Object.keys(unzipped).length))),
      runningBytes,
      count,
      limits
    );
    runningBytes += data.byteLength;

    const fullPath = prefix ? `${prefix}/${cleanPath}` : cleanPath;

    // Automatically unpack nested .iar inside .car / .par archives!
    if (cleanPath.toLowerCase().endsWith('.iar') && data.byteLength > 0) {
      const nestedPrefix = fullPath.replace(/\.iar$/i, '');
      try {
        const nestedFiles = extractZipSafely(data, limits, depth + 1, nestedPrefix, diagnostics);
        results.push(...nestedFiles);
      } catch (err) {
        diagnostics.push({
          severity: 'error',
          code: 'NESTED_ARCHIVE_ERROR',
          message: `Failed to unpack nested archive ${fullPath}: ${
            err instanceof Error ? err.message : String(err)
          }`,
          filePath: fullPath,
        });
        results.push({ path: fullPath, data });
      }
    } else {
      results.push({ path: fullPath, data });
    }
  }

  return results;
}

/**
 * Extracts integration folder roots inside an archive (supports single IAR, multi-integration PAR, and Gen3 CAR)
 */
function groupIntegrationRoots(entries: ArchiveEntryRecord[]): Map<string, ArchiveEntryRecord[]> {
  const groups = new Map<string, ArchiveEntryRecord[]>();

  // Identify project.xml or .bpel roots
  const integrationRoots: string[] = [];
  for (const entry of entries) {
    const lower = entry.path.toLowerCase();
    if (lower.endsWith('project-inf/project.xml')) {
      const root = entry.path.slice(0, entry.path.length - 'PROJECT-INF/project.xml'.length).replace(/\/$/, '');
      if (!integrationRoots.includes(root)) integrationRoots.push(root);
    } else if (lower.endsWith('/project.xml') || lower === 'project.xml') {
      const root = entry.path.includes('/') ? entry.path.slice(0, entry.path.lastIndexOf('/')) : '';
      if (!integrationRoots.includes(root)) integrationRoots.push(root);
    }
  }

  // Fallback for BPEL-only archives without project.xml
  if (integrationRoots.length === 0) {
    for (const entry of entries) {
      if (entry.category === 'bpel') {
        const root = entry.path.includes('/') ? entry.path.slice(0, entry.path.lastIndexOf('/')) : '';
        if (!integrationRoots.includes(root)) integrationRoots.push(root);
      }
    }
  }

  for (const root of integrationRoots) {
    groups.set(root, []);
  }

  for (const entry of entries) {
    // Assign entry to the longest matching integration root prefix
    let matchedRoot: string | null = null;
    for (const root of integrationRoots) {
      if (root === '' || entry.path === root || entry.path.startsWith(`${root}/`)) {
        if (matchedRoot === null || root.length > matchedRoot.length) {
          matchedRoot = root;
        }
      }
    }
    if (matchedRoot !== null) {
      groups.get(matchedRoot)!.push(entry);
    }
  }

  return groups;
}

export async function parseOicArchive(
  buffer: Uint8Array,
  filename: string,
  limits: ArchiveSecurityLimits = DEFAULT_SECURITY_LIMITS
): Promise<ParsedArchive> {
  const startedAt = performance.now();
  validateArchiveSize(buffer.byteLength, limits);

  const archiveSha256 = await computeSha256Hex(buffer);
  const diagnostics: DiagnosticMessage[] = [];
  const sensitiveFindings: SensitiveFinding[] = [];

  const rawFiles = extractZipSafely(buffer, limits, 0, '', diagnostics);
  const decoder = new TextDecoder('utf-8', { fatal: false });

  const entries: ArchiveEntryRecord[] = [];
  for (const raw of rawFiles) {
    const { category, isText } = classifyEntry(raw.path);
    const sha256 = await computeSha256Hex(raw.data);
    let textContent: string | undefined;
    let parseStatus: ArchiveEntryRecord['parseStatus'] = 'metadata-only';
    let notes: string | undefined;

    if (isText) {
      textContent = decoder.decode(raw.data);
      const found = scanSensitiveContent(raw.path, textContent);
      sensitiveFindings.push(...found);
    } else {
      parseStatus = 'unsupported';
      notes = `Binary or non-text file (${getExtension(raw.path) || 'unknown'}). File hash is checked for changes, while internal contents are not decompiled.`;
    }

    entries.push({
      path: raw.path,
      normalizedPath: normalizeEntryPath(raw.path),
      byteSize: raw.data.byteLength,
      compressedSize: 0,
      sha256,
      category,
      parseStatus,
      isText,
      textContent,
      notes,
    });
  }

  const format = detectArchiveFormat(
    filename,
    entries.map((e) => e.path)
  );

  // 1. Parse Project Metadata (for CAR / Gen3 Projects)
  let projectMetadata: ProjectMetadata | undefined;
  const projectJsonEntry = entries.find(
    (e) => e.category === 'project-manifest' && e.path.toLowerCase().endsWith('project.json')
  );
  if (projectJsonEntry?.textContent) {
    try {
      const pj = JSON.parse(projectJsonEntry.textContent) as Record<string, unknown>;
      projectMetadata = {
        code: String(pj.code || pj.id || pj.projectCode || filename.replace(/\.car$/i, '')),
        name: String(pj.name || pj.projectName || pj.code || filename),
        version: pj.version ? String(pj.version) : undefined,
        description: pj.description ? String(pj.description) : undefined,
        owner: pj.owner ? String(pj.owner) : undefined,
        sourceFile: projectJsonEntry.path,
        deployments: Array.isArray(pj.deployments)
          ? (pj.deployments as { name: string; integrations: string[] }[])
          : undefined,
      };
      projectJsonEntry.parseStatus = 'parsed';
    } catch (err) {
      projectJsonEntry.parseStatus = 'corrupted';
      projectJsonEntry.notes = `Invalid JSON in ${projectJsonEntry.path}: ${
        err instanceof Error ? err.message : String(err)
      }`;
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_PROJECT_JSON',
        message: projectJsonEntry.notes,
        filePath: projectJsonEntry.path,
      });
    }
  }

  // 2. Parse shared Connections, Lookups (DVMs), and JS Libraries
  const connections: CanonicalConnection[] = [];
  const lookups: CanonicalLookup[] = [];
  const libraries: CanonicalJsLibrary[] = [];

  for (const entry of entries) {
    if (!entry.textContent) continue;
    if (entry.category === 'connection') {
      const conn = parseConnectionFile(entry.textContent, entry.path);
      if (conn) {
        connections.push(conn);
        entry.parseStatus = 'parsed';
      } else {
        entry.parseStatus = 'corrupted';
        entry.notes = 'Could not parse connection definition.';
      }
    } else if (entry.category === 'dvm') {
      const dvm = parseDvmLookup(entry.textContent, entry.path);
      if (dvm) {
        lookups.push(dvm);
        entry.parseStatus = 'parsed';
      } else {
        entry.parseStatus = 'corrupted';
        entry.notes = 'Could not parse DVM lookup XML.';
      }
    } else if (entry.category === 'javascript') {
      const lib = parseJsLibraryStatic(entry.textContent, entry.path, entry.sha256);
      libraries.push(lib);
      entry.parseStatus = 'parsed';
    }
  }

  // 3. Parse each Integration Group
  const integrationGroups = groupIntegrationRoots(entries);
  const integrations: CanonicalIntegration[] = [];

  for (const [rootPath, groupEntries] of integrationGroups.entries()) {
    const intDiagnostics: DiagnosticMessage[] = [];
    const groupFilePaths = groupEntries.map((e) => e.path);

    // Metadata properties
    let metadataProperties: Record<string, string> = {};
    const propsEntry = groupEntries.find((e) => e.category === 'properties');
    if (propsEntry?.textContent) {
      metadataProperties = parsePropertiesFile(propsEntry.textContent);
      propsEntry.parseStatus = 'parsed';
    }

    // Parse Schedule if present
    let schedule: ScheduleDefinition | undefined;
    const schedEntry = groupEntries.find((e) => e.category === 'schedule');
    if (schedEntry?.textContent) {
      schedule = parseScheduleFile(schedEntry.textContent, schedEntry.path) ?? undefined;
      if (schedule) schedEntry.parseStatus = 'parsed';
    }

    // Parse Schemas (WSDL, XSD, JCA, JSON)
    const schemas: CanonicalSchema[] = [];
    for (const e of groupEntries) {
      if (
        e.textContent &&
        (e.category === 'wsdl' || e.category === 'xsd' || e.category === 'jca' || e.category === 'json-schema')
      ) {
        schemas.push(parseSchemaFile(e.textContent, e.path, e.sha256));
        e.parseStatus = 'parsed';
      }
    }

    // Parse XSLT Mappings
    const mappings: CanonicalMapping[] = [];
    const lookupsUsedSet = new Set<string>();
    for (const e of groupEntries) {
      if (e.textContent && e.category === 'xslt') {
        const parsedMap = parseXsltMapping(e.textContent, e.path, e.sha256);
        mappings.push(parsedMap);
        e.parseStatus = 'parsed';
        for (const lr of parsedMap.lookupsReferenced) {
          lookupsUsedSet.add(lr.lookupName);
        }
      }
    }

    // Parse Orchestration Flow (Gen3 project.xml primary, BPEL fallback)
    const projectXmlEntry = groupEntries.find((e) => e.category === 'project-xml');
    const bpelEntry = groupEntries.find((e) => e.category === 'bpel');

    let code =
      metadataProperties.project_code ||
      metadataProperties.integration_code ||
      rootPath.split('/').pop() ||
      filename.replace(/\.(iar|car|par)$/i, '');
    let name = metadataProperties.project_name || code;
    let version = metadataProperties.project_version || '01.00.0000';
    let description: string | undefined = metadataProperties.project_description;
    let pattern = metadataProperties.modelType || metadataProperties.project_type || 'App Driven Orchestration';

    let activities: CanonicalIntegration['activities'] = [];
    let flatActivities: CanonicalIntegration['flatActivities'] = [];
    let businessIdentifiers: CanonicalIntegration['businessIdentifiers'] = [];
    let variables: CanonicalIntegration['variables'] = [];
    let connectionsUsed: string[] = [];
    let childIntegrations: string[] = [];
    let librariesUsed: string[] = [];

    if (projectXmlEntry?.textContent) {
      const fileContentLookup: Record<string, string> = {};
      for (const ge of groupEntries) {
        if (ge.textContent) fileContentLookup[ge.path] = ge.textContent;
      }
      const gen3 = parseGen3ProjectXml(
        projectXmlEntry.textContent,
        projectXmlEntry.path,
        groupFilePaths,
        fileContentLookup
      );
      if (gen3) {
        projectXmlEntry.parseStatus = 'parsed';
        code = metadataProperties.project_code || gen3.code;
        name = metadataProperties.project_name || gen3.name;
        version = metadataProperties.project_version || gen3.version;
        description = description || gen3.description;
        pattern = metadataProperties.modelType || gen3.pattern;
        activities = gen3.activities;
        flatActivities = gen3.flatActivities;
        businessIdentifiers = gen3.businessIdentifiers;
        variables = gen3.variables;
        connectionsUsed = gen3.connectionsUsed;
        childIntegrations = gen3.childIntegrations;
        librariesUsed = gen3.librariesUsed;
        intDiagnostics.push(...gen3.diagnostics);
      } else {
        projectXmlEntry.parseStatus = 'corrupted';
        projectXmlEntry.notes = 'Failed to parse Gen3 project.xml structure.';
      }
    }

    if (flatActivities.length === 0 && bpelEntry?.textContent) {
      const bpel = parseBpelXml(bpelEntry.textContent, bpelEntry.path);
      if (bpel) {
        bpelEntry.parseStatus = 'parsed';
        name = metadataProperties.project_name || bpel.name;
        activities = bpel.activities;
        flatActivities = bpel.flatActivities;
        variables = [...variables, ...bpel.variables];
        connectionsUsed = Array.from(new Set([...connectionsUsed, ...bpel.connectionsUsed]));
        intDiagnostics.push(...bpel.diagnostics);
      } else {
        bpelEntry.parseStatus = 'corrupted';
        bpelEntry.notes = 'Failed to parse BPEL orchestration XML.';
      }
    }

    // Give unnamed Map activities human-readable names ("Map -> <NextInvoke>" or "Map Response")
    for (let i = 0; i < flatActivities.length; i++) {
      const act = flatActivities[i];
      if (act.kind === 'map' && /^Map \(m\d+\)$/.test(act.name)) {
        const nextAct = flatActivities[i + 1];
        const oldName = act.name;
        if (nextAct && (nextAct.kind === 'invoke' || nextAct.kind === 'return' || nextAct.kind === 'stageFile')) {
          act.name = `Map → ${nextAct.name}`;
        } else {
          act.name = 'Map Response';
        }
        act.structuralKey = act.structuralKey.replace(`:${oldName}`, `:${act.name}`);
      }
    }

    // Link parsed XSLT mappings back to their owning Map activities
    for (const act of flatActivities) {
      if (act.kind === 'map') {
        let matchedMap: CanonicalMapping | undefined;
        if (act.mappingFilePath) {
          matchedMap = mappings.find(
            (m) =>
              m.filePath === act.mappingFilePath ||
              m.filePath.endsWith(act.mappingFilePath!)
          );
        }
        if (!matchedMap && act.refUri) {
          const procToken = act.refUri.match(/processor_\d+/)?.[0];
          if (procToken) {
            matchedMap = mappings.find((m) => m.filePath.includes(`/${procToken}/`));
          }
        }
        if (!matchedMap) {
          matchedMap = mappings.find(
            (m) => m.name.toLowerCase().includes(act.name.toLowerCase().replace(/\s+/g, '_'))
          );
        }
        if (matchedMap) {
          act.mappingFilePath = matchedMap.filePath;
          matchedMap.linkedActivityId = act.id;
          matchedMap.linkedActivityName = act.name;
        }
      }
    }

    // Tag all group entries with integration code
    for (const e of groupEntries) {
      e.integrationCode = code;
      if (e.parseStatus === 'metadata-only' && e.isText) {
        e.parseStatus = 'parsed';
      }
    }

    // Cross-link shared connections back to this integration
    for (const conn of connections) {
      if (
        connectionsUsed.includes(conn.id) ||
        connectionsUsed.includes(conn.name) ||
        flatActivities.some(
          (a) => a.connectionId === conn.id || a.adapterName === conn.name || a.adapterCode === conn.id
        )
      ) {
        if (!conn.usedByIntegrations.includes(code)) {
          conn.usedByIntegrations.push(code);
        }
        if (!connectionsUsed.includes(conn.id)) {
          connectionsUsed.push(conn.id);
        }
      }
    }

    integrations.push({
      id: `${code}|${version}`,
      code,
      name,
      version,
      description,
      pattern,
      style: metadataProperties.project_style || metadataProperties.style,
      packageName: metadataProperties.package_name || projectMetadata?.code,
      projectCode: projectMetadata?.code,
      lastUpdatedBy: metadataProperties.lastUpdatedBy,
      lastUpdatedTime: metadataProperties.lastUpdatedTime,
      sourceRootPath: rootPath,
      metadataProperties,
      businessIdentifiers,
      schedule,
      variables,
      activities,
      flatActivities,
      mappings,
      schemas,
      connectionsUsed,
      lookupsUsed: Array.from(lookupsUsedSet),
      librariesUsed,
      childIntegrations,
      sourceFiles: groupEntries,
      parseDiagnostics: intDiagnostics,
    });
  }

  if (integrations.length === 0) {
    diagnostics.push({
      severity: 'warning',
      code: 'NO_INTEGRATIONS_FOUND',
      message: `No OIC project.xml or .bpel integration definitions were found in "${filename}". Archive entries are still available for file-level inspection.`,
    });
  }

  const unsupportedEntries = entries.filter((e) => e.parseStatus === 'unsupported');
  const corruptedEntries = entries.filter((e) => e.parseStatus === 'corrupted');

  return {
    id: `arc_${archiveSha256.slice(0, 12)}`,
    filename,
    format,
    byteSize: buffer.byteLength,
    sha256: archiveSha256,
    parsedAt: new Date().toISOString(),
    parseDurationMs: Math.round(performance.now() - startedAt),
    projectMetadata,
    integrations,
    connections,
    lookups,
    libraries,
    entries,
    unsupportedEntries,
    corruptedEntries,
    diagnostics,
    sensitiveFindings,
  };
}
