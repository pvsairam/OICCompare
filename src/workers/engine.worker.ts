/**
 * Web Worker for Off-Main-Thread Archive Parsing, Semantic Diffing & ELK Layout
 * Keeps the interactive canvas at 60fps even on massive 150+ node CAR/IAR archives.
 */

import { compareParsedArchives } from '../engine/diff/semanticDiffEngine';
import { layoutWorkflowGraph } from '../engine/graph/elkLayout';
import type { GraphOrientation, WorkflowGraphModel } from '../engine/graph/workflowGraph';
import type { ComparisonRulesConfig, ParsedArchive } from '../engine/model/canonical';
import { parseOicArchive } from '../engine/parsers/archiveIngestor';

type WorkerRequest =
  | { id: string; type: 'parse'; buffer: ArrayBuffer; filename: string }
  | {
      id: string;
      type: 'compare';
      before: ParsedArchive;
      after: ParsedArchive;
      rules: ComparisonRulesConfig;
    }
  | {
      id: string;
      type: 'layout';
      graph: WorkflowGraphModel;
      orientation: GraphOrientation;
    };

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'parse') {
      const result = await parseOicArchive(new Uint8Array(req.buffer), req.filename);
      self.postMessage({ id: req.id, ok: true, result });
    } else if (req.type === 'compare') {
      const result = compareParsedArchives(req.before, req.after, req.rules);
      self.postMessage({ id: req.id, ok: true, result });
    } else if (req.type === 'layout') {
      const result = await layoutWorkflowGraph(req.graph, req.orientation);
      self.postMessage({ id: req.id, ok: true, result });
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
