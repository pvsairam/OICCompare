/**
 * Interactive Architecture Dependency & Blast-Radius Impact Analyzer
 * Clearly distinguishes CONFIRMED XML/XSLT/JCA dependencies from INFERRED relationships.
 */

import type {
  ArchiveComparisonResult,
  DependencyEdge,
  DependencyGraphModel,
  DependencyNode,
  DiffStatus,
  ParsedArchive,
} from '../model/canonical';

export function buildDependencyGraph(
  archive: ParsedArchive,
  comparison?: ArchiveComparisonResult
): DependencyGraphModel {
  const nodes = new Map<string, DependencyNode>();
  const edges: DependencyEdge[] = [];
  const edgeKeys = new Set<string>();

  const addNode = (node: DependencyNode) => {
    if (!nodes.has(node.id)) {
      nodes.set(node.id, node);
    }
  };

  const addEdge = (edge: DependencyEdge) => {
    const key = `${edge.source}::${edge.target}::${edge.label}`;
    if (!edgeKeys.has(key)) {
      edgeKeys.add(key);
      edges.push(edge);
    }
  };

  const getIntStatus = (code: string): DiffStatus | undefined =>
    comparison?.integrationComparisons.find((ic) => ic.code === code)?.status;
  const getConnStatus = (id: string): DiffStatus | undefined =>
    comparison?.connectionDiffs.find((c) => c.id === id || c.name === id)?.status;
  const getLookupStatus = (name: string): DiffStatus | undefined =>
    comparison?.lookupDiffs.find((l) => l.name === name)?.status;
  const getLibStatus = (name: string): DiffStatus | undefined =>
    comparison?.libraryDiffs.find((l) => l.name === name)?.status;

  // 1. Add shared Connections
  for (const conn of archive.connections) {
    addNode({
      id: `conn:${conn.id}`,
      label: conn.name,
      kind: 'connection',
      subLabel: `${conn.adapterType} · ${conn.role}`,
      changeStatus: getConnStatus(conn.id),
      metadata: {
        adapterType: conn.adapterType,
        role: conn.role,
        endpointUrl: conn.endpointUrl || '(configured at runtime)',
        securityPolicy: conn.securityPolicy || 'Standard',
        sourceFile: conn.sourceFile,
      },
    });
    if (conn.endpointUrl) {
      const hostMatch = conn.endpointUrl.match(/^https?:\/\/[^/]+/i);
      if (hostMatch) {
        const hostId = `ep:${hostMatch[0]}`;
        addNode({
          id: hostId,
          label: hostMatch[0].replace(/^https?:\/\//i, ''),
          kind: 'endpoint',
          subLabel: 'External System Host',
          metadata: { fullUrl: conn.endpointUrl },
        });
        addEdge({
          id: `e_${conn.id}_${hostId}`,
          source: `conn:${conn.id}`,
          target: hostId,
          label: 'connects to',
          confidence: 'confirmed',
          evidence: conn.sourceFile,
        });
      }
    }
  }

  // 2. Add shared Lookups (DVM)
  for (const lookup of archive.lookups) {
    addNode({
      id: `dvm:${lookup.name}`,
      label: lookup.name,
      kind: 'lookup',
      subLabel: `DVM · ${lookup.rows.length} rows`,
      changeStatus: getLookupStatus(lookup.name),
      metadata: {
        columns: lookup.columns.join(', '),
        rowCount: String(lookup.rows.length),
        sourceFile: lookup.sourceFile,
      },
    });
  }

  // 3. Add shared JS Libraries
  for (const lib of archive.libraries) {
    addNode({
      id: `lib:${lib.name}`,
      label: lib.name,
      kind: 'library',
      subLabel: `JS Library · ${lib.functions.length} fn(s)`,
      changeStatus: getLibStatus(lib.name),
      metadata: {
        functions: lib.functions.map((f) => f.name).join(', '),
        sourceFile: lib.filePath,
      },
    });
  }

  // 4. Add Integrations & wire confirmed + inferred relationships
  for (const integ of archive.integrations) {
    const intId = `int:${integ.code}`;
    addNode({
      id: intId,
      label: integ.name,
      kind: 'integration',
      subLabel: `${integ.code} · v${integ.version}`,
      changeStatus: getIntStatus(integ.code),
      metadata: {
        code: integ.code,
        version: integ.version,
        pattern: integ.pattern,
        activities: String(integ.flatActivities.length),
        mappings: String(integ.mappings.length),
      },
    });

    // Connections (confirmed via project.xml application refs)
    for (const connId of integ.connectionsUsed) {
      const targetId = `conn:${connId}`;
      if (!nodes.has(targetId)) {
        addNode({
          id: targetId,
          label: connId,
          kind: 'connection',
          subLabel: 'Referenced Connection',
          changeStatus: getConnStatus(connId),
          metadata: { id: connId },
        });
      }
      addEdge({
        id: `e_${intId}_${targetId}`,
        source: intId,
        target: targetId,
        label: 'uses adapter',
        confidence: 'confirmed',
        evidence: `${integ.sourceRootPath}/PROJECT-INF/project.xml`,
      });
    }

    // Lookups (confirmed via XSLT dvm:lookupValue)
    for (const lk of integ.lookupsUsed) {
      const targetId = `dvm:${lk}`;
      if (!nodes.has(targetId)) {
        addNode({
          id: targetId,
          label: lk,
          kind: 'lookup',
          subLabel: 'External DVM Reference',
          changeStatus: getLookupStatus(lk),
          metadata: { lookupName: lk },
        });
      }
      addEdge({
        id: `e_${intId}_${targetId}`,
        source: intId,
        target: targetId,
        label: 'lookupValue()',
        confidence: 'confirmed',
        evidence: 'XSLT dvm:lookupValue() call',
      });
    }

    // JS Libraries (confirmed via jsCall activity)
    for (const libRef of integ.librariesUsed) {
      const matchedLib = archive.libraries.find(
        (l) => l.name === libRef || l.name.replace(/\.js$/i, '') === libRef.replace(/\.js$/i, '')
      );
      const targetId = `lib:${matchedLib?.name || libRef}`;
      if (!nodes.has(targetId)) {
        addNode({
          id: targetId,
          label: libRef,
          kind: 'library',
          subLabel: 'JS Library Ref',
          metadata: { library: libRef },
        });
      }
      addEdge({
        id: `e_${intId}_${targetId}`,
        source: intId,
        target: targetId,
        label: 'invokes JS',
        confidence: 'confirmed',
        evidence: 'project.xml JavaScript action',
      });
    }

    // Child integrations (confirmed via callIntegration/localInvoke)
    for (const childCode of integ.childIntegrations) {
      const isLocalInt = archive.integrations.some((i) => i.code === childCode);
      const targetId = isLocalInt ? `int:${childCode}` : `child:${childCode}`;
      if (!isLocalInt) {
        addNode({
          id: targetId,
          label: childCode,
          kind: 'child-integration',
          subLabel: 'External Child Integration',
          metadata: { code: childCode },
        });
      }
      addEdge({
        id: `e_${intId}_${targetId}`,
        source: intId,
        target: targetId,
        label: 'calls child flow',
        confidence: 'confirmed',
        evidence: 'project.xml localInvoke / callIntegration',
      });
    }

    // Key Schemas (WSDL / XSD / JSON)
    const primarySchemas = integ.schemas.filter((s) => s.kind === 'WSDL' || s.kind === 'XSD').slice(0, 6);
    for (const schema of primarySchemas) {
      const schemaId = `schema:${schema.name}`;
      addNode({
        id: schemaId,
        label: schema.name,
        kind: 'schema',
        subLabel: `${schema.kind} · ${schema.elements.length} el`,
        metadata: {
          kind: schema.kind,
          targetNamespace: schema.targetNamespace || '',
          filePath: schema.filePath,
        },
      });
      addEdge({
        id: `e_${intId}_${schemaId}`,
        source: intId,
        target: schemaId,
        label: 'contract',
        confidence: 'confirmed',
        evidence: schema.filePath,
      });
    }

    // Inferred cross-integration relationships via matching REST endpoint URLs
    for (const act of integ.flatActivities) {
      if (act.kind === 'invoke' && act.endpoint) {
        for (const other of archive.integrations) {
          if (other.code === integ.code) continue;
          const otherTrigger = other.flatActivities.find((a) => a.kind === 'trigger');
          if (otherTrigger?.endpoint && act.endpoint.includes(otherTrigger.endpoint)) {
            addEdge({
              id: `e_inf_${intId}_${other.code}`,
              source: intId,
              target: `int:${other.code}`,
              label: 'inferred HTTP call',
              confidence: 'inferred',
              evidence: `Invoke "${act.name}" endpoint matches trigger path "${otherTrigger.endpoint}"`,
            });
          }
        }
      }
    }
  }

  // Compute reverse + forward blast radius for every node
  const blastRadiusByNodeId: Record<string, string[]> = {};
  for (const nodeId of nodes.keys()) {
    const visited = new Set<string>();
    const queue = [nodeId];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const e of edges) {
        // Upstream dependents (if target changes, source is impacted)
        if (e.target === curr && !visited.has(e.source) && e.source !== nodeId) {
          visited.add(e.source);
          queue.push(e.source);
        }
      }
    }
    blastRadiusByNodeId[nodeId] = Array.from(visited);
  }

  // Mark impacted nodes when a dependency has changed in comparison
  if (comparison) {
    for (const node of nodes.values()) {
      if (node.changeStatus && node.changeStatus !== 'unchanged') {
        for (const impactedId of blastRadiusByNodeId[node.id] ?? []) {
          const target = nodes.get(impactedId);
          if (target) target.impacted = true;
        }
      }
    }
  }

  return {
    nodes: Array.from(nodes.values()),
    edges,
    blastRadiusByNodeId,
  };
}
