export interface Mt5Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface Mt5Quote {
  symbol: string;
  broker_symbol: string;
  bid: number;
  ask: number;
  mid: number;
  spread: number;
  ts: number;
  dayOpen: number;
  dayHigh: number;
  dayLow: number;
  digits: number;
  mintick: number;
}

export interface Mt5Signal {
  id: number;
  symbol: string;
  timeframe?: string;
  side: 'high' | 'low';
  kind?: string;
  level: number;
  price: number;
  time: number;
}

export interface Mt5Symbol {
  canonical: string;
  broker_symbol: string;
  description: string;
  digits: number;
  point: number;
  mintick: number;
  currency: string;
  path: string;
  available: boolean;
  visible?: boolean;
  selected?: boolean;
}

export interface Mt5SymbolDirectory {
  symbols: Mt5Symbol[];
  aliases: Record<string, string>;
}

export interface Mt5HealthSymbol {
  canonical: string;
  broker_symbol: string;
  bid?: number;
  ask?: number;
  age_ms?: number | null;
  stale?: boolean;
}

export interface Mt5Health {
  connected: boolean;
  company?: string | null;
  server?: string | null;
  currency?: string | null;
  server_utc_offset_s?: number;
  last_tick_age_ms?: number | null;
  symbol_count?: number;
  quote_count?: number;
  missing_symbols?: string[];
  symbols?: Mt5HealthSymbol[];
  error?: string | null;
}

export interface BarRangeLike {
  from?: number;
  to?: number;
  limit?: number;
}

const BASE_URL = (
  (import.meta.env.VITE_MT5_BRIDGE_URL as string | undefined) ??
  'https://trading.win.shengdajia.cn'
).replace(/\/+$/, '');
const WS_URL = `${BASE_URL.replace(/^http/, 'ws')}/ws`;

async function fetchJson<T>(path: string, timeoutMs = 2500): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      signal: controller.signal,
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`MT5 bridge ${response.status}: ${text}`);
    }
    return (await response.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

class Mt5Client {
  getHealth(): Promise<Mt5Health> {
    return fetchJson<Mt5Health>('/health');
  }

  async getSymbolDirectory(): Promise<Mt5SymbolDirectory> {
    const payload = await fetchJson<{
      symbols?: Mt5Symbol[];
      aliases?: Record<string, string>;
    }>('/symbols', 8000);
    return {
      symbols: payload.symbols ?? [],
      aliases: payload.aliases ?? {},
    };
  }

  async getSymbols(): Promise<Mt5Symbol[]> {
    return (await this.getSymbolDirectory()).symbols;
  }

  async getQuotes(): Promise<Mt5Quote[]> {
    const payload = await fetchJson<{ quotes?: Mt5Quote[] }>('/quotes', 5000);
    return payload.quotes ?? [];
  }

  async getSignals(): Promise<Mt5Signal[]> {
    const payload = await fetchJson<{ signals?: Mt5Signal[] }>('/signals', 5000);
    return payload.signals ?? [];
  }

  getQuote(symbol: string): Promise<Mt5Quote> {
    return fetchJson<Mt5Quote>(`/quote?symbol=${encodeURIComponent(symbol)}`);
  }

  async getBars(
    symbol: string,
    timeframe: string,
    range: BarRangeLike,
  ): Promise<Mt5Bar[]> {
    const params = new URLSearchParams({
      symbol,
      tf: timeframe,
      limit: String(range.limit ?? 500),
    });
    if (range.from != null) params.set('from', String(Math.floor(range.from)));
    if (range.to != null) params.set('to', String(Math.floor(range.to)));
    const payload = await fetchJson<{ bars: Mt5Bar[] }>(`/bars?${params}`);
    return payload.bars ?? [];
  }

  async getCalendar(
    symbol: string,
    from: number,
    to: number,
  ): Promise<Array<readonly [number, number]>> {
    const params = new URLSearchParams({
      symbol,
      from: String(Math.floor(from)),
      to: String(Math.floor(to)),
    });
    const payload = await fetchJson<{ windows: Array<[number, number]> }>(
      `/calendar?${params}`,
    );
    return (payload.windows ?? []).map(
      ([start, end]) => [start, end] as const,
    );
  }

  subscribe(
    symbol: string,
    timeframe: string,
    onBar: (bar: Mt5Bar) => void,
    onFallback?: () => void,
    onLive?: () => void,
  ): () => void {
    let stopped = false;
    let opened = false;
    let socket: WebSocket | null = null;
    let retryTimer: number | null = null;

    const scheduleRetry = () => {
      if (stopped || retryTimer != null) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        connect();
      }, 3000);
    };

    const connect = () => {
      if (stopped) return;
      try {
        socket = new WebSocket(WS_URL);
      } catch {
        onFallback?.();
        scheduleRetry();
        return;
      }

      socket.onopen = () => {
        if (stopped) return;
        opened = true;
        onLive?.();
        socket?.send(JSON.stringify({ op: 'sub', symbol, tf: timeframe }));
      };

      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(String(event.data)) as {
            type?: string;
            symbol?: string;
            tf?: string;
            bar?: Mt5Bar;
          };
          if (message.type !== 'bar' || !message.bar) return;
          if (message.symbol && message.symbol !== symbol) return;
          if (message.tf && message.tf !== timeframe) return;
          onBar(message.bar);
        } catch {
          // Ignore malformed frames.
        }
      };

      socket.onerror = () => {
        if (!opened) onFallback?.();
      };

      socket.onclose = () => {
        opened = false;
        socket = null;
        if (stopped) return;
        onFallback?.();
        scheduleRetry();
      };
    };

    connect();

    return () => {
      stopped = true;
      if (retryTimer != null) window.clearTimeout(retryTimer);
      socket?.close();
      socket = null;
    };
  }
}

export const mt5Client = new Mt5Client();
