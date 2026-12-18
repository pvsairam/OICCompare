/**
 * Worker Client with automatic direct-execution fallback.
 * Routes archive ingestion, semantic diffing, and ELK graph layouts off the main thread.
 */

import { compareParsedArchives } from '../engine/diff/semanticDiffEngine';
import { layoutWorkflowGraph } from '../engine/graph/elkLayout';
import type { GraphOrientation, WorkflowGraphModel } from '../engine/graph/workflowGraph';
import type {
  ArchiveComparisonResult,
  ComparisonRulesConfig,
  ParsedArchive,
} from '../engine/model/canonical';
import { parseOicArchive } from '../engine/parsers/archiveIngestor';

type PendingCall = {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
};

let workerInstance: Worker | null = null;
let workerFailed = false;
const pending = new Map<string, PendingCall>();
let msgSeq = 0;

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('./engine.worker.ts', import.meta.url), {
        type: 'module',
      });
      workerInstance.onmessage = (e: MessageEvent<{ id: string; ok: boolean; result?: unknown; error?: string }>) => {
        const { id, ok, result, error } = e.data;
        const entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        if (ok) entry.resolve(result);
        else entry.reject(new Error(error || 'Worker task failed'));
      };
      workerInstance.onerror = () => {
        workerFailed = true;
        workerInstance = null;
        for (const [, entry] of pending) {
          entry.reject(new Error('NO_WORKER'));
        }
        pending.clear();
      };
    } catch {
      workerFailed = true;
      return null;
    }
  }
  return workerInstance;
}

function callWorker<T>(payload: Record<string, unknown>, transfer?: Transferable[]): Promise<T> {
  const w = getWorker();
  if (!w) return Promise.reject(new Error('NO_WORKER'));
  const id = `w_${++msgSeq}`;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, {
      resolve: (val) => resolve(val as T),
      reject,
    });
    w.postMessage({ id, ...payload }, transfer ?? []);
  });
}

export async function parseArchiveAsync(
  bytes: Uint8Array,
  filename: string
): Promise<ParsedArchive> {
  try {
    const copy = bytes.slice().buffer;
    return await callWorker<ParsedArchive>(
      { type: 'parse', buffer: copy, filename },
      [copy]
    );
  } catch (err) {
    if (err instanceof Error && err.message !== 'NO_WORKER') {
      throw err;
    }
    return parseOicArchive(bytes, filename);
  }
}

export async function compareArchivesAsync(
  before: ParsedArchive,
  after: ParsedArchive,
  rules: ComparisonRulesConfig
): Promise<ArchiveComparisonResult> {
  try {
    return await callWorker<ArchiveComparisonResult>({
      type: 'compare',
      before,
      after,
      rules,
    });
  } catch {
    return compareParsedArchives(before, after, rules);
  }
}

export async function layoutGraphAsync(
  graph: WorkflowGraphModel,
  orientation: GraphOrientation
): Promise<WorkflowGraphModel> {
  try {
    return await callWorker<WorkflowGraphModel>({
      type: 'layout',
      graph,
      orientation,
    });
  } catch {
    return layoutWorkflowGraph(graph, orientation);
  }
}
