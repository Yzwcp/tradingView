import type { IndicatorHandle } from '@luxalgo/vela';
import {
  inputDeltas,
  registerStatePersistence,
  type CellStateContext,
  type InputValue,
} from '@luxalgo/vela/plugin';
import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import {
  loadLegacyPineScripts,
  saveLegacyPineScripts,
  type LegacyPineScript,
} from './storage';
import { upgradePineSource } from './presets';

/**
 * The Pine scripts ride the workspace's per-chart `ext` state, so every cell
 * restore (boot, layout/pool moves, applyState) re-adds them through the cell
 * context. The old `viewk-pine-scripts-v1` key is only read once, for migration.
 */
export const PINE_STATE_KEY = 'viewk.pine-scripts';

interface StoredPineScript {
  name: string;
  source: string;
  id?: string;
  hidden?: boolean;
  inputs?: Record<string, InputValue>;
  props?: Record<string, InputValue>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asInputBag(value: unknown): Record<string, InputValue> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, InputValue> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (
      typeof entry === 'string' ||
      typeof entry === 'number' ||
      typeof entry === 'boolean'
    ) {
      out[key] = entry;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function isPineHandle(handle: IndicatorHandle): boolean {
  return (
    handle.language === 'pine' &&
    typeof handle.source === 'string' &&
    handle.source.trim().length > 0
  );
}

export function pineScriptName(source: string): string {
  const match = /(?:indicator|strategy)\s*\(\s*(['"])(.*?)\1/.exec(source);
  const name = match?.[2]?.trim();
  return name && name.length > 0 ? name : 'Pine 指标';
}

function toStored(handle: IndicatorHandle): StoredPineScript | null {
  if (!isPineHandle(handle)) return null;
  const rawSource = handle.source;
  if (typeof rawSource !== 'string') return null;
  const source = upgradePineSource(rawSource);

  const inputs = inputDeltas(handle.inputs, handle.inputValues());
  const props = inputDeltas(handle.props, handle.propValues());
  const entry: StoredPineScript = {
    name: pineScriptName(source),
    source,
    id: handle.id,
  };
  if (!handle.visible) entry.hidden = true;
  if (inputs) entry.inputs = inputs;
  if (props) entry.props = props;
  return entry;
}

function serializeCell(ctx: CellStateContext): StoredPineScript[] | undefined {
  const entries: StoredPineScript[] = [];
  for (const handle of ctx.chart.indicators()) {
    const entry = toStored(handle);
    if (entry) entries.push(entry);
  }
  return entries.length > 0 ? entries : undefined;
}

function restoreCell(payload: unknown, ctx: CellStateContext): void {
  if (!Array.isArray(payload)) return;
  const seenIds = new Set<string>();
  for (const item of payload) {
    if (!isRecord(item)) continue;
    const rawSource = item.source;
    if (typeof rawSource !== 'string' || rawSource.trim().length === 0) continue;
    const source = upgradePineSource(rawSource);

    const name =
      typeof item.name === 'string' && item.name.trim().length > 0
        ? item.name
        : pineScriptName(source);
    const id =
      typeof item.id === 'string' && item.id.length > 0 ? item.id : undefined;
    if (id) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
    }

    const inputs = asInputBag(item.inputs);
    const props = asInputBag(item.props);
    ctx.addIndicator({
      name,
      script: source,
      language: 'pine',
      ...(id ? { id } : {}),
      ...(inputs ? { inputs } : {}),
      ...(props ? { props } : {}),
      ...(item.hidden === true ? { hidden: true } : {}),
    });
  }
}

// Register at import time — before the workspace (and its cells) are built.
registerStatePersistence({
  key: PINE_STATE_KEY,
  scope: 'cell',
  serialize: serializeCell,
  restore: restoreCell,
});

function cellHasSource(
  cell: ReturnType<VelaWorkspace['cell']>,
  source: string,
): boolean {
  if (!cell) return false;
  return cell.chart
    .indicators()
    .some((handle) => handle.language === 'pine' && handle.source === source);
}

function migrateEntry(
  workspace: VelaWorkspace,
  entry: LegacyPineScript,
): boolean {
  const cell = workspace.cell(entry.cellId);
  if (!cell) return false;
  const source = upgradePineSource(entry.source);
  if (cellHasSource(cell, source)) return true;

  try {
    cell.history.silently(() => {
      cell.addExternalIndicator({
        name: pineScriptName(source),
        script: source,
        language: 'pine',
      });
    });
  } catch (reason) {
    console.warn('[viewk] Pine 指标迁移失败：', reason);
    return false;
  }
  workspace.context().stateChanged();
  return true;
}

/**
 * Move the old per-cell localStorage scripts into the workspace state document.
 * Entries whose cell is not live yet stay in the legacy key and are retried when
 * that cell is created; migrated entries are dropped so they never re-add twice.
 */
export function migrateLegacyPineScripts(workspace: VelaWorkspace): () => void {
  let pending = loadLegacyPineScripts();
  if (pending.length === 0) return () => {};

  const migrate = (cellId?: string): void => {
    if (pending.length === 0) return;
    const remaining: LegacyPineScript[] = [];
    let changed = false;
    for (const entry of pending) {
      if (cellId && entry.cellId !== cellId) {
        remaining.push(entry);
        continue;
      }
      if (migrateEntry(workspace, entry)) {
        changed = true;
      } else {
        remaining.push(entry);
      }
    }
    if (changed) {
      pending = remaining;
      saveLegacyPineScripts(pending);
    }
  };

  migrate();
  const offCreated = workspace.on('cell:created', ({ id }) => migrate(id));
  return () => {
    offCreated();
  };
}
