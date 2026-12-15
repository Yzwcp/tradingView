import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { stripSource } from '../data/market';

const STORAGE_KEY = 'viewk-drawings-by-symbol-v1';

type DrawingDocs = Record<string, unknown>;

function loadAll(): DrawingDocs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object'
      ? (parsed as DrawingDocs)
      : {};
  } catch {
    return {};
  }
}

function saveAll(docs: DrawingDocs): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(docs));
  } catch {
    // Persistence is best-effort.
  }
}

function keyForSymbol(symbol: string): string {
  return stripSource(symbol);
}

export function bindPerSymbolDrawings(workspace: VelaWorkspace): () => void {
  const docs = loadAll();
  const bindings = new Map<string, () => void>();

  const bindCell = (cellId: string): void => {
    const cell = workspace.cell(cellId);
    if (!cell) return;
    const chart = cell.chart;
    let saveTimer: number | null = null;

    const save = (): void => {
      const symbol = chart.market.symbol;
      if (!symbol) return;
      const key = keyForSymbol(symbol);
      docs[key] = chart.drawings.toJSON();
      if (saveTimer != null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        saveTimer = null;
        saveAll(docs);
      }, 150);
    };

    const cleanups: Array<() => void> = [
      chart.on('drawing:created', save),
      chart.on('drawing:edited', save),
      chart.on('drawing:removed', save),
      chart.on('drawing:history', save),
      chart.on('drawing:groups', save),
      chart.on('market:changed', ({ symbol }) => {
        const doc = docs[keyForSymbol(symbol)];
        if (doc) chart.drawings.fromJSON(doc);
      }),
    ];

    const initial = window.setTimeout(() => {
      const symbol = chart.market.symbol;
      if (!symbol) return;
      const key = keyForSymbol(symbol);
      if (docs[key]) {
        chart.drawings.fromJSON(docs[key]);
      } else {
        docs[key] = chart.drawings.toJSON();
        saveAll(docs);
      }
    }, 800);

    const cleanup = () => {
      if (saveTimer != null) window.clearTimeout(saveTimer);
      window.clearTimeout(initial);
      for (const off of cleanups) off();
      saveAll(docs);
    };
    bindings.set(cellId, cleanup);
  };

  for (const cell of workspace.cells()) bindCell(cell.id);

  const offCreated = workspace.on('cell:created', ({ id }) => bindCell(id));
  const offDestroyed = workspace.on('cell:destroyed', ({ id }) => {
    bindings.get(id)?.();
    bindings.delete(id);
  });

  return () => {
    offCreated();
    offDestroyed();
    for (const cleanup of bindings.values()) cleanup();
    bindings.clear();
  };
}
