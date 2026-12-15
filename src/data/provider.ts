import type { DataProvider, OHLCV } from '@luxalgo/vela';
import {
  SOURCE_ID,
  SOURCE_LABEL,
  SUPPORTED_TIMEFRAMES,
} from './market';
import { mt5Client, type Mt5Bar, type Mt5SymbolDirectory } from './mt5Client';
import { loadSymbolDirectory, resolveSymbol, symbolType } from './symbols';

function toOhlcv(bar: Mt5Bar): OHLCV {
  return {
    time: bar.time,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume,
  };
}

function weekdayCalendar(
  from: number,
  to: number,
): Array<readonly [number, number]> {
  const day = 86_400_000;
  const windows: Array<readonly [number, number]> = [];
  let cursor = Math.floor(from / day) * day;
  while (cursor < to) {
    const weekday = new Date(cursor).getUTCDay();
    if (weekday >= 1 && weekday <= 5) {
      windows.push([cursor, cursor + day] as const);
    }
    cursor += day;
  }
  return windows;
}

function symbolInfoFor(
  directory: Mt5SymbolDirectory,
  ticker: string,
) {
  const symbol = resolveSymbol(directory, ticker);
  if (!symbol) return undefined;
  const mintick =
    symbol.mintick > 0 ? symbol.mintick : symbol.point > 0 ? symbol.point : 0.01;
  return {
    ticker: symbol.canonical,
    description: symbol.description || symbol.canonical,
    timezone: 'Etc/UTC',
    timeframes: {
      finest: '1',
      default: '15',
      list: [...SUPPORTED_TIMEFRAMES],
    },
    volume: true,
    mintick,
    pricescale: Math.max(1, Math.round(1 / mintick)),
  };
}

let directory: Mt5SymbolDirectory | null = null;

async function getDirectory(): Promise<Mt5SymbolDirectory> {
  if (!directory) directory = await loadSymbolDirectory();
  return directory;
}

export function createMarketProvider(): DataProvider {
  return {
    async getBars(ticker, timeframe, range) {
      try {
        const bars = await mt5Client.getBars(ticker, timeframe, range);
        return bars.map(toOhlcv);
      } catch {
        return [];
      }
    },

    subscribe(ticker, timeframe, onBar) {
      return mt5Client.subscribe(ticker, timeframe, (bar) => {
        onBar(toOhlcv(bar));
      });
    },

    async listSymbols() {
      const { symbols } = await getDirectory();
      return symbols.map((symbol) => {
        const type = symbolType(symbol);
        return {
          ticker: symbol.canonical,
          description: symbol.description || symbol.canonical,
          ...(type ? { type } : {}),
        };
      });
    },

    async getSymbolInfo(ticker) {
      try {
        return symbolInfoFor(await getDirectory(), ticker);
      } catch {
        return undefined;
      }
    },

    async getCalendar(ticker, range) {
      try {
        const windows = await mt5Client.getCalendar(
          ticker,
          range.from,
          range.to,
        );
        if (windows.length) return windows;
      } catch {
        // Bridge unavailable; fall back to a generic weekday calendar.
      }
      return weekdayCalendar(range.from, range.to);
    },

    info() {
      return {
        name: SOURCE_ID,
        displayName: SOURCE_LABEL,
        supportedTimeframes: [...SUPPORTED_TIMEFRAMES],
        capabilities: {
          enumerate: true,
          stream: true,
          symbolInfo: true,
        },
      };
    },
  };
}
