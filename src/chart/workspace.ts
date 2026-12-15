import type { DataProvider } from '@luxalgo/vela';
import { VelaWorkspace, type VelaWorkspaceOptions } from '@luxalgo/vela/workspace';
import { PineEngine } from '@luxalgo/vela-pinets';
import '../pine/persistence';
import { createMarketProvider } from '../data/provider';
import {
  SOURCE_ID,
  SUPPORTED_TIMEFRAMES,
  WORKSPACE_STORAGE_KEY,
  withSource,
} from '../data/market';
import type { Mt5Symbol } from '../data/mt5Client';
import { registerPanels } from '../panels/registerPanels';

export { WORKSPACE_STORAGE_KEY };

/**
 * Map the bridge's detected broker UTC offset (seconds) to an IANA zone so the
 * chart's time axis matches the MT5 terminal, which always displays broker
 * server time. IANA's `Etc/GMT` zones invert the sign: `Etc/GMT-2` is UTC+2.
 */
export function offsetToTimezone(offsetS?: number | null): string {
  if (offsetS == null) return 'Asia/Shanghai';
  if (offsetS === 0) return 'UTC';
  const hours = offsetS / 3600;
  if (!Number.isInteger(hours) || Math.abs(hours) > 14) return 'UTC';
  // IANA's Etc zones invert the sign: UTC+2 is 'Etc/GMT-2', UTC-5 is 'Etc/GMT+5'.
  const sign = hours > 0 ? '-' : '+';
  return `Etc/GMT${sign}${Math.abs(hours)}`;
}

/**
 * Workspace-doc migrations that must run before the persisted document is
 * restored, so stale defaults do not override the current configuration:
 * - timezone: rewrite the old hard-coded `Asia/Shanghai` (and a sign bug the
 *   helper briefly produced) to the broker-time zone;
 * - sync: the old default zoomed every chart together; the app runs with
 *   per-chart zooming and sync has no user-facing toggle, so force it off.
 */
export function migratePersistedWorkspace(offsetS?: number | null): void {
  const target = offsetToTimezone(offsetS);
  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return;
    const doc = JSON.parse(raw) as {
      timezone?: unknown;
      sync?: { viewport?: unknown };
      charts?: Array<{
        rendererConfig?: { timeScale?: { timezone?: unknown } };
      }>;
    };
    let changed = false;

    const targetZone = target === 'Asia/Shanghai' ? null : target;
    const staleZone = /^(Asia\/Shanghai|Etc\/GMT--\d+)$/;
    const needsZoneRewrite = (value: unknown): boolean =>
      targetZone !== null && typeof value === 'string' && staleZone.test(value);
    if (needsZoneRewrite(doc.timezone)) {
      doc.timezone = targetZone;
      changed = true;
    }
    for (const chart of doc.charts ?? []) {
      const timeScale = chart?.rendererConfig?.timeScale;
      if (timeScale && needsZoneRewrite(timeScale.timezone)) {
        timeScale.timezone = targetZone;
        changed = true;
      }
    }

    const sync = doc.sync;
    if (sync && typeof sync === 'object' && sync.viewport !== false) {
      sync.viewport = false;
      changed = true;
    }

    if (changed) {
      window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(doc));
    }
  } catch {
    // Best effort; a bad document should not stop the app.
  }
}

export function createWorkspaceOptions(
  symbols: Mt5Symbol[],
  displayTimezone?: string,
): VelaWorkspaceOptions {
  const picks = symbols.slice(0, 4);
  const cells: Record<string, { symbol: string; timeframe: string }> = {};
  picks.forEach((symbol, index) => {
    cells[`c${index + 1}`] = {
      symbol: withSource(symbol.canonical),
      timeframe: '15',
    };
  });
  const first = picks[0];

  const providers: Record<string, () => DataProvider> = {
    [SOURCE_ID]: () => createMarketProvider(),
  };

  return {
    layout: '4',
    cells,
    ...(first ? { symbol: withSource(first.canonical) } : {}),
    timeframe: '15',
    timeframes: [...SUPPORTED_TIMEFRAMES],
    providers,
    engines: {
      pine: () => new PineEngine(),
    },
    live: true,
    theme: 'light',
    locale: 'zh-CN',
    timezone: displayTimezone ?? 'Asia/Shanghai',
    persist: WORKSPACE_STORAGE_KEY,
    statusline: true,
    bottombar: true,
    watermark: true,
    drawingToolbar: true,
    drawings: { clearOnSymbolChange: true },
    autofocus: true,
    symbolMenuFromKey: true,
    topbar: {
      left: [
        'symbol',
        'compare',
        'timeframes',
        'style',
        'layout',
        'indicators',
        'undo-redo',
      ],
      right: ['screenshot', 'fullscreen'],
    },
    sidebar: {
      top: [
        'watchlist',
        'alerts',
        'objects',
        'screener',
        'optionsScreener',
        'econCalendar',
        'dataWindow',
        'pineEditor',
        'explore',
      ],
      bottom: [],
    },
    sync: {
      crosshair: true,
      timeframe: true,
      viewport: false,
    },
  };
}

export function mountWorkspace(
  container: HTMLElement,
  symbols: Mt5Symbol[],
  displayTimezone?: string,
): VelaWorkspace {
  registerPanels();
  const workspace = new VelaWorkspace(
    container,
    createWorkspaceOptions(symbols, displayTimezone),
  );
  window.setTimeout(() => {
    try {
      workspace.context().togglePanel('watchlist', true);
    } catch {
      // The shell may still be settling; the panel button remains available.
    }
  }, 0);
  return workspace;
}
