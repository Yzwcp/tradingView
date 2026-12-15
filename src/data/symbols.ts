import { mt5Client, type Mt5Symbol, type Mt5SymbolDirectory } from './mt5Client';
import { WORKSPACE_STORAGE_KEY, stripSource } from './market';

const DRAWINGS_STORAGE_KEY = 'viewk-drawings-by-symbol-v1';

let directoryPromise: Promise<Mt5SymbolDirectory> | null = null;

export function loadSymbolDirectory(): Promise<Mt5SymbolDirectory> {
  if (!directoryPromise) {
    directoryPromise = mt5Client.getSymbolDirectory().catch((reason) => {
      directoryPromise = null;
      throw reason;
    });
  }
  return directoryPromise;
}

export function refreshSymbolDirectory(): Promise<Mt5SymbolDirectory> {
  directoryPromise = null;
  return loadSymbolDirectory();
}

function matchDirectorySymbol(
  directory: Mt5SymbolDirectory,
  rawTicker: string,
): Mt5Symbol | undefined {
  const raw = stripSource(rawTicker);
  const candidates = [raw];
  const alias = directory.aliases[raw.toUpperCase()];
  if (alias) candidates.push(alias);
  // Old Exness symbols carried an "m" suffix; many brokers use the plain name.
  if (raw.length > 1 && /m$/i.test(raw)) candidates.push(raw.slice(0, -1));
  for (const candidate of candidates) {
    const lower = candidate.toLowerCase();
    const found = directory.symbols.find(
      (symbol) => symbol.canonical.toLowerCase() === lower,
    );
    if (found) return found;
  }
  return undefined;
}

export function resolveSymbol(
  directory: Mt5SymbolDirectory,
  ticker: string,
): Mt5Symbol | undefined {
  return matchDirectorySymbol(directory, ticker);
}

export function symbolGroup(symbol: Mt5Symbol): string {
  const parts = (symbol.path || '').split('\\').filter(Boolean);
  if (parts.length >= 2) return parts[parts.length - 2];
  return parts[0] || '其他';
}

export function symbolType(symbol: Mt5Symbol): string | undefined {
  const group = symbolGroup(symbol).toLowerCase();
  if (group.startsWith('forex')) return 'forex';
  if (group.startsWith('crypto')) return 'crypto';
  if (group.startsWith('stock')) return 'stock';
  if (group.startsWith('indices') || group.startsWith('idx')) return 'index';
  if (group.startsWith('energies')) return 'commodity';
  return undefined;
}

function migrateSymbol(
  symbol: string,
  directory: Mt5SymbolDirectory,
): string | null {
  const matched = matchDirectorySymbol(directory, symbol);
  if (!matched) return null;
  const prefix = symbol.includes(':')
    ? symbol.slice(0, symbol.indexOf(':') + 1)
    : 'mt5:';
  return `${prefix}${matched.canonical}`;
}

/**
 * Keep saved charts working across a broker switch:
 * - map legacy names / old broker suffixes (`EURUSDm` -> `EURUSD`, `NAS100` -> `USTEC`);
 * - if a saved symbol does not exist in the current Market Watch list, point the
 *   chart at an available visible symbol so it still loads.
 */
export function migrateLegacySymbols(directory: Mt5SymbolDirectory): void {
  if (directory.symbols.length === 0) return;
  const visibleNames = directory.symbols.map((symbol) => symbol.canonical);

  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) {
      const doc = JSON.parse(raw) as {
        charts?: Array<{ symbol?: unknown }>;
      };
      const charts = doc.charts ?? [];
      const matches = charts.map((chart) =>
        typeof chart.symbol === 'string'
          ? migrateSymbol(chart.symbol, directory)
          : null,
      );
      const reserved = new Set(
        matches
          .filter((value): value is string => value !== null)
          .map((value) => stripSource(value).toLowerCase()),
      );
      const used = new Set<string>();
      let fallbackIndex = 0;
      let changed = false;

      charts.forEach((chart, index) => {
        if (typeof chart.symbol !== 'string') return;
        let next = matches[index];
        if (next) {
          const name = stripSource(next).toLowerCase();
          if (used.has(name)) {
            // A duplicate match: keep the chart on the same symbol only if
            // there is no free fallback left; otherwise give it a free one.
            next = null;
          } else {
            used.add(name);
          }
        }
        if (!next) {
          while (
            fallbackIndex < visibleNames.length &&
            (reserved.has(visibleNames[fallbackIndex].toLowerCase()) ||
              used.has(visibleNames[fallbackIndex].toLowerCase()))
          ) {
            fallbackIndex += 1;
          }
          const target =
            fallbackIndex < visibleNames.length
              ? visibleNames[fallbackIndex]
              : visibleNames[index % visibleNames.length];
          if (fallbackIndex < visibleNames.length) fallbackIndex += 1;
          const prefix = chart.symbol.includes(':')
            ? chart.symbol.slice(0, chart.symbol.indexOf(':') + 1)
            : 'mt5:';
          next = `${prefix}${target}`;
          used.add(target.toLowerCase());
        }
        if (next !== chart.symbol) {
          chart.symbol = next;
          changed = true;
        }
      });

      if (changed) {
        window.localStorage.setItem(
          WORKSPACE_STORAGE_KEY,
          JSON.stringify(doc),
        );
      }
    }
  } catch {
    // Migration is best-effort; a bad document should not stop the app.
  }

  try {
    const raw = window.localStorage.getItem(DRAWINGS_STORAGE_KEY);
    if (raw) {
      const docs = JSON.parse(raw) as Record<string, unknown>;
      let changed = false;
      for (const [key, value] of Object.entries(docs)) {
        const matched = matchDirectorySymbol(directory, key);
        if (!matched || matched.canonical === key) continue;
        if (!(matched.canonical in docs)) {
          docs[matched.canonical] = value;
        }
        delete docs[key];
        changed = true;
      }
      if (changed) {
        window.localStorage.setItem(DRAWINGS_STORAGE_KEY, JSON.stringify(docs));
      }
    }
  } catch {
    // Migration is best-effort.
  }
}
