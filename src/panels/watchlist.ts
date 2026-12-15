import { registerSidePanel } from '@luxalgo/vela';
import { iconMarkup } from '@luxalgo/vela/ui';
import {
  mt5Client,
  type Mt5Quote,
  type Mt5Signal,
  type Mt5Symbol,
  type Mt5SymbolDirectory,
} from '../data/mt5Client';
import { SOURCE_ID, SOURCE_LABEL, stripSource } from '../data/market';
import {
  loadSymbolDirectory,
  refreshSymbolDirectory,
  symbolGroup,
} from '../data/symbols';

const STORAGE_KEY = 'viewk-watchlist-v2';
const SIGNAL_STORAGE_KEY = 'viewk-watchlist-signals-v2';
const SIGNAL_GROUP = 'signals';

const GROUP_LABELS: Record<string, string> = {
  Forex: '外汇',
  Forex_Indicator: '外汇指标',
  Crypto: '加密货币',
  CryptoCross: '加密货币交叉',
  Stocks: '股票',
  Indices: '指数',
  Idx_Enlarge: '指数扩展',
  Energies: '能源',
};

const GROUP_ORDER = [
  'Forex',
  'Indices',
  'Energies',
  'Crypto',
  'Stocks',
  'Forex_Indicator',
  'Idx_Enlarge',
  'CryptoCross',
];

const BADGE_COLORS = [
  '#4f7cff',
  '#c9a227',
  '#7c5cff',
  '#2f9e6f',
  '#d06b3f',
  '#3b82f6',
  '#a856c9',
  '#2a9d8f',
];

interface WatchPrefs {
  collapsed: string[];
  filter: string;
}

interface StoredSignal {
  id: number;
  symbol: string;
  timeframe: string;
  side: 'high' | 'low';
  level: number;
  price: number;
  time: number;
}

interface SignalState {
  lastId: number;
  members: Record<string, StoredSignal>;
}

function loadPrefs(): WatchPrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WatchPrefs>;
      return {
        collapsed: Array.isArray(parsed.collapsed)
          ? parsed.collapsed.filter((item) => typeof item === 'string')
          : [],
        filter:
          typeof parsed.filter === 'string' && parsed.filter
            ? parsed.filter
            : 'all',
      };
    }
  } catch {
    // localStorage may be unavailable; fall back to defaults.
  }
  return { collapsed: [], filter: 'all' };
}

function savePrefs(prefs: WatchPrefs): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Persistence is best-effort.
  }
}

function loadSignalState(): SignalState {
  try {
    const raw = window.localStorage.getItem(SIGNAL_STORAGE_KEY);
    if (!raw) return { lastId: 0, members: {} };
    const parsed = JSON.parse(raw) as Partial<SignalState>;
    const members: Record<string, StoredSignal> = {};
    const source =
      parsed.members && typeof parsed.members === 'object'
        ? (parsed.members as Record<string, unknown>)
        : {};
    for (const [key, value] of Object.entries(source)) {
      if (!value || typeof value !== 'object') continue;
      const item = value as Partial<StoredSignal>;
      if (
        typeof item.symbol !== 'string' ||
        typeof item.id !== 'number' ||
        typeof item.timeframe !== 'string' ||
        (item.side !== 'high' && item.side !== 'low')
      ) {
        continue;
      }
      members[key] = {
        id: item.id,
        symbol: item.symbol,
        timeframe: item.timeframe,
        side: item.side,
        level: typeof item.level === 'number' ? item.level : 0,
        price: typeof item.price === 'number' ? item.price : 0,
        time: typeof item.time === 'number' ? item.time : 0,
      };
    }
    return {
      lastId: typeof parsed.lastId === 'number' ? parsed.lastId : 0,
      members,
    };
  } catch {
    return { lastId: 0, members: {} };
  }
}

function saveSignalState(state: SignalState): void {
  try {
    window.localStorage.setItem(SIGNAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Persistence is best-effort.
  }
}

function iconSvg(id: string, fallback = ''): string {
  return iconMarkup(id) ?? fallback;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function groupLabel(group: string): string {
  if (group === SIGNAL_GROUP) return '信号';
  return GROUP_LABELS[group] ?? group;
}

function groupRank(group: string): number {
  const index = GROUP_ORDER.indexOf(group);
  return index >= 0 ? index : GROUP_ORDER.length;
}

function colorFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (Math.imul(hash, 31) + name.charCodeAt(i)) >>> 0;
  }
  return BADGE_COLORS[hash % BADGE_COLORS.length];
}

function formatPrice(value: number, digits: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatSigned(value: number, digits: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`;
}

function fallbackSymbol(name: string): Mt5Symbol {
  return {
    canonical: name,
    broker_symbol: name,
    description: '',
    digits: 2,
    point: 0.01,
    mintick: 0.01,
    currency: '',
    path: '',
    available: true,
  };
}

interface RowRefs {
  price: HTMLElement;
  change: HTMLElement;
  pct: HTMLElement;
}

function applyQuote(refs: RowRefs, quote: Mt5Quote): void {
  const open = quote.dayOpen > 0 ? quote.dayOpen : quote.mid;
  const change = quote.mid - open;
  const pct = open > 0 ? (change / open) * 100 : 0;
  const digits = Number.isFinite(quote.digits) ? quote.digits : 2;

  refs.price.textContent = formatPrice(quote.mid, digits);
  refs.change.textContent = formatSigned(change, digits);
  refs.pct.textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;

  const up = change >= 0;
  refs.change.classList.toggle('is-up', up);
  refs.change.classList.toggle('is-down', !up);
  refs.pct.classList.toggle('is-up', up);
  refs.pct.classList.toggle('is-down', !up);
}

function applySignals(
  list: Mt5Signal[],
  state: SignalState,
): boolean {
  let changed = false;
  const sorted = [...list].sort((a, b) => a.id - b.id);
  for (const alert of sorted) {
    if (alert.id <= state.lastId) continue;
    state.lastId = alert.id;
    state.members[alert.symbol] = {
      id: alert.id,
      symbol: alert.symbol,
      timeframe: alert.timeframe ?? '',
      side: alert.side,
      level: alert.level,
      price: alert.price,
      time: alert.time,
    };
    changed = true;
  }
  return changed;
}

export function registerWatchlistPanel(): void {
  registerSidePanel({
    id: 'watchlist',
    title: '自选列表',
    icon: 'vk-watchlist',
    order: 10,
    width: 440,
    minWidth: 300,
    maxWidth: 720,
    resizable: true,
    placement: 'chart',
    mount(ctx, body, header) {
      const prefs = loadPrefs();
      const collapsed = new Set<string>(prefs.collapsed);
      let filter = prefs.filter;
      let directory: Mt5SymbolDirectory | null = null;
      let symbols: Mt5Symbol[] = [];
      let quotes = new Map<string, Mt5Quote>();
      let lastQuoteSeen = new Map<string, { mid: number; ts: number }>();
      let rowRefs = new Map<string, RowRefs>();
      let signalState = loadSignalState();
      let menu: HTMLElement | null = null;
      let outside: ((event: PointerEvent) => void) | null = null;
      let timer: number | null = null;
      let loading = true;
      let error: string | null = null;
      let updating = false;
      let updatingSignals = false;
      let destroyed = false;

      body.replaceChildren();
      const root = el('div', 'vk-wl');
      const head = el('div', 'vk-wl-head');
      head.innerHTML =
        '<span class="vk-wl-col-symbol">代码</span><span class="vk-wl-col-price">最新</span><span class="vk-wl-col-change">涨跌</span><span class="vk-wl-col-pct">涨跌%</span>';
      const scroll = el('div', 'vk-wl-scroll');
      const footer = el('div', 'vk-wl-footer');
      footer.innerHTML = '<span class="vk-wl-dot"></span><span class="vk-wl-live"></span>';
      root.append(head, scroll, footer);
      body.append(root);

      const tools = el('div', 'vk-wl-tools');
      const source = el('span', 'vk-wl-source');
      source.textContent = SOURCE_LABEL;
      header.slot.append(source, tools);

      function toolButton(icon: string, label: string): HTMLButtonElement {
        const button = el('button', 'vk-wl-tool');
        button.type = 'button';
        button.title = label;
        button.setAttribute('aria-label', label);
        button.innerHTML = iconSvg(icon, label.slice(0, 1));
        return button;
      }

      const filterBtn = toolButton('chevron-down', '筛选分组');
      const refreshBtn = toolButton('vk-refresh', '刷新品种');
      tools.append(filterBtn, refreshBtn);

      function persist(): void {
        savePrefs({ collapsed: [...collapsed], filter });
      }

      function closeMenu(): void {
        if (outside) {
          document.removeEventListener('pointerdown', outside);
          outside = null;
        }
        menu?.remove();
        menu = null;
      }

      function menuButton(label: string): HTMLButtonElement {
        const button = el('button', '');
        button.type = 'button';
        button.textContent = label;
        return button;
      }

      function symbolByName(name: string): Mt5Symbol | undefined {
        const lower = name.toLowerCase();
        return symbols.find(
          (symbol) => symbol.canonical.toLowerCase() === lower,
        );
      }

      function groupsInOrder(): Map<string, Mt5Symbol[]> {
        const groups = new Map<string, Mt5Symbol[]>();
        for (const symbol of symbols) {
          const group = symbolGroup(symbol);
          const list = groups.get(group);
          if (list) list.push(symbol);
          else groups.set(group, [symbol]);
        }
        const ordered = new Map<string, Mt5Symbol[]>();
        const names = [...groups.keys()].sort(
          (a, b) => groupRank(a) - groupRank(b) || a.localeCompare(b),
        );
        for (const name of names) {
          ordered.set(
            name,
            [...(groups.get(name) ?? [])].sort((a, b) =>
              a.canonical.localeCompare(b.canonical),
            ),
          );
        }
        return ordered;
      }

      function openFilterMenu(): void {
        if (menu?.dataset.kind === 'filter') {
          closeMenu();
          return;
        }
        closeMenu();

        const panel = el('div', 'vk-wl-menu');
        panel.dataset.kind = 'filter';

        const options: Array<{ id: string; label: string }> = [
          { id: 'all', label: '全部' },
          { id: SIGNAL_GROUP, label: '信号' },
          ...[...groupsInOrder().keys()].map((group) => ({
            id: group,
            label: groupLabel(group),
          })),
        ];
        for (const option of options) {
          const button = menuButton(option.label);
          button.classList.toggle('is-active', filter === option.id);
          button.addEventListener('click', () => {
            filter = option.id;
            persist();
            render();
            closeMenu();
          });
          panel.append(button);
        }

        tools.append(panel);
        menu = panel;
        outside = (event) => {
          if (!tools.contains(event.target as Node)) closeMenu();
        };
        document.addEventListener('pointerdown', outside);
      }

      function renderRow(symbol: Mt5Symbol, signal?: StoredSignal): HTMLElement {
        const rowEl = el('div', 'vk-wl-row');
        rowEl.dataset.key = symbol.canonical;
        rowEl.title = `${symbol.canonical} · ${symbol.description}`;

        const symbolCell = el('span', 'vk-wl-symbol');
        const icon = el('span', 'vk-wl-icon');
        icon.style.background = colorFor(symbol.canonical);
        icon.textContent = symbol.canonical.slice(0, 2).toUpperCase();
        const name = el('span', 'vk-wl-name');
        name.textContent = symbol.canonical;
        symbolCell.append(icon, name);

        if (signal) {
          const tag = el(
            'span',
            `vk-wl-signal-tag is-${signal.side}`,
          );
          tag.textContent = signal.side === 'high' ? '高' : '低';
          const when = signal.time
            ? new Date(signal.time).toLocaleString('zh-CN', {
                hour12: false,
              })
            : '';
          const sideLabel = signal.side === 'high' ? '高点' : '低点';
          const tf = signal.timeframe ? `${signal.timeframe}` : '';
          tag.title = `触碰${tf}${sideLabel} ${signal.level}${when ? ` · ${when}` : ''}`;

          const back = el('button', 'vk-wl-move-back');
          back.type = 'button';
          back.textContent = '移回';
          const original =
            symbol.path ? groupLabel(symbolGroup(symbol)) : '原分组';
          back.title = `移回${original}`;
          back.setAttribute('aria-label', `移回${original}`);
          back.addEventListener('click', (event) => {
            event.stopPropagation();
            moveBack(signal.symbol);
          });
          symbolCell.append(tag, back);
        }

        const price = el('span', 'vk-wl-price');
        price.textContent = '—';
        const change = el('span', 'vk-wl-change');
        change.textContent = '—';
        const pct = el('span', 'vk-wl-pct');
        pct.textContent = '—';

        rowEl.append(symbolCell, price, change, pct);
        rowEl.addEventListener('click', () => {
          ctx.setSymbol(`${SOURCE_ID}:${symbol.canonical}`);
          updateSelection();
        });

        const refs: RowRefs = { price, change, pct };
        rowRefs.set(symbol.canonical, refs);
        const quote = quotes.get(symbol.canonical);
        if (quote) applyQuote(refs, quote);
        return rowEl;
      }

      function activeSymbolName(): string {
        const raw = stripSource(ctx.symbol);
        if (!directory) return raw;
        return directory.aliases[raw.toUpperCase()] ?? raw;
      }

      function updateSelection(): void {
        const active = activeSymbolName().toLowerCase();
        for (const rowEl of scroll.querySelectorAll<HTMLElement>('.vk-wl-row')) {
          rowEl.classList.toggle(
            'is-active',
            (rowEl.dataset.key ?? '').toLowerCase() === active,
          );
        }
      }

      function signalCount(): number {
        return Object.keys(signalState.members).length;
      }

      function setFooter(text: string): void {
        const live = footer.querySelector('.vk-wl-live');
        if (live) live.textContent = text;
      }

      function footerText(): string {
        const signals = signalCount();
        return `${symbols.length} 个品种 · ${quotes.size} 个报价${
          signals > 0 ? ` · 信号 ${signals}` : ''
        } · ${SOURCE_LABEL} 实时`;
      }

      function appendSignalGroup(): void {
        const members = Object.values(signalState.members).sort(
          (a, b) => b.time - a.time,
        );
        const wrap = el('div', 'vk-wl-group-wrap is-signal');
        const button = el('button', 'vk-wl-group is-signal');
        button.type = 'button';
        const chevron = el(
          'span',
          `vk-wl-chevron${collapsed.has(SIGNAL_GROUP) ? ' is-collapsed' : ''}`,
        );
        chevron.innerHTML = iconSvg('chevron-down');
        const label = el('span', '');
        label.textContent = '信号';
        const count = el('span', 'vk-wl-count');
        count.textContent = String(members.length);
        button.append(chevron, label, count);
        button.addEventListener('click', () => {
          if (collapsed.has(SIGNAL_GROUP)) collapsed.delete(SIGNAL_GROUP);
          else collapsed.add(SIGNAL_GROUP);
          persist();
          render();
        });
        wrap.append(button);

        if (!collapsed.has(SIGNAL_GROUP)) {
          if (members.length === 0) {
            const empty = el('div', 'vk-wl-signal-empty');
            empty.textContent = '暂无信号';
            wrap.append(empty);
          } else {
            for (const entry of members) {
              const symbol = symbolByName(entry.symbol) ?? fallbackSymbol(entry.symbol);
              wrap.append(renderRow(symbol, entry));
            }
          }
        }
        scroll.append(wrap);
      }

      function render(): void {
        closeMenu();
        scroll.replaceChildren();
        rowRefs = new Map();

        if (loading) {
          const empty = el('div', 'vk-empty');
          const title = el('div', 'vk-empty-title');
          title.textContent = '正在加载 MT5 品种…';
          const desc = el('div', 'vk-empty-desc');
          desc.textContent = '从 MT5 桥接读取市场报价品种。';
          empty.append(title, desc);
          scroll.append(empty);
          setFooter('正在连接 MT5…');
          return;
        }

        if (error) {
          const empty = el('div', 'vk-empty');
          const title = el('div', 'vk-empty-title');
          title.textContent = '无法加载 MT5 品种';
          const desc = el('div', 'vk-empty-desc');
          desc.textContent = error;
          empty.append(title, desc);
          scroll.append(empty);
          setFooter(`${SOURCE_LABEL} 连接异常`);
          return;
        }

        const groups = groupsInOrder();
        const groupNames = [...groups.keys()];
        if (
          filter !== 'all' &&
          filter !== SIGNAL_GROUP &&
          !groupNames.includes(filter)
        ) {
          filter = 'all';
        }

        if (filter === 'all' || filter === SIGNAL_GROUP) {
          appendSignalGroup();
        }

        if (filter !== SIGNAL_GROUP) {
          const signalKeys = new Set(
            Object.keys(signalState.members).map((key) => key.toLowerCase()),
          );
          for (const [group, allRows] of groups) {
            if (filter !== 'all' && group !== filter) continue;
            const rows = allRows.filter(
              (symbol) => !signalKeys.has(symbol.canonical.toLowerCase()),
            );
            if (!rows.length) continue;

            const wrap = el('div', 'vk-wl-group-wrap');
            const button = el('button', 'vk-wl-group');
            button.type = 'button';
            const chevron = el(
              'span',
              `vk-wl-chevron${collapsed.has(group) ? ' is-collapsed' : ''}`,
            );
            chevron.innerHTML = iconSvg('chevron-down');
            const label = el('span', '');
            label.textContent = groupLabel(group);
            const count = el('span', 'vk-wl-count');
            count.textContent = String(rows.length);
            button.append(chevron, label, count);
            button.addEventListener('click', () => {
              if (collapsed.has(group)) collapsed.delete(group);
              else collapsed.add(group);
              persist();
              render();
            });
            wrap.append(button);

            if (!collapsed.has(group)) {
              for (const symbol of rows) wrap.append(renderRow(symbol));
            }
            scroll.append(wrap);
          }
        }

        if (!scroll.childElementCount) {
          const empty = el('div', 'vk-empty');
          const title = el('div', 'vk-empty-title');
          title.textContent = '暂无品种';
          empty.append(title);
          scroll.append(empty);
        }

        setFooter(footerText());
        updateSelection();
      }

      function moveBack(symbol: string): void {
        if (!(symbol in signalState.members)) return;
        delete signalState.members[symbol];
        saveSignalState(signalState);
        render();
      }

      async function updateQuotes(): Promise<void> {
        if (updating || destroyed || symbols.length === 0) return;
        updating = true;
        try {
          const list = await mt5Client.getQuotes();
          if (destroyed) return;
          const next = new Map<string, Mt5Quote>();
          for (const quote of list) next.set(quote.symbol, quote);
          quotes = next;

          for (const [symbol, refs] of rowRefs) {
            const quote = next.get(symbol);
            if (!quote) continue;
            const last = lastQuoteSeen.get(symbol);
            if (last && last.mid === quote.mid && last.ts === quote.ts) continue;
            lastQuoteSeen.set(symbol, { mid: quote.mid, ts: quote.ts });
            applyQuote(refs, quote);
          }
          if (!error) setFooter(footerText());
        } catch (reason) {
          if (!destroyed) {
            setFooter(
              `${SOURCE_LABEL} 报价异常：${
                reason instanceof Error ? reason.message : String(reason)
              }`,
            );
          }
        } finally {
          updating = false;
        }
      }

      async function updateSignals(): Promise<void> {
        if (updatingSignals || destroyed) return;
        updatingSignals = true;
        try {
          const list = await mt5Client.getSignals();
          if (destroyed) return;
          if (applySignals(list, signalState)) {
            saveSignalState(signalState);
            collapsed.delete(SIGNAL_GROUP);
            persist();
            render();
          }
        } catch {
          // The EA log may not be available yet; keep the current signals.
        } finally {
          updatingSignals = false;
        }
      }

      async function loadSymbols(refresh: boolean): Promise<void> {
        loading = true;
        error = null;
        render();
        try {
          directory = refresh
            ? await refreshSymbolDirectory()
            : await loadSymbolDirectory();
          if (destroyed) return;
          symbols = directory.symbols;
          // Drop signals for symbols no longer in the current Market Watch
          // list (e.g. after a broker/symbol switch).
          const validNames = new Set(
            symbols.map((symbol) => symbol.canonical.toLowerCase()),
          );
          let pruned = false;
          for (const key of Object.keys(signalState.members)) {
            if (!validNames.has(key.toLowerCase())) {
              delete signalState.members[key];
              pruned = true;
            }
          }
          if (pruned) saveSignalState(signalState);
          loading = false;
          render();
          void updateQuotes();
          void updateSignals();
        } catch (reason) {
          if (destroyed) return;
          loading = false;
          error = reason instanceof Error ? reason.message : String(reason);
          render();
        }
      }

      filterBtn.addEventListener('click', () => openFilterMenu());
      refreshBtn.addEventListener('click', () => {
        void loadSymbols(true);
      });

      void loadSymbols(false);
      timer = window.setInterval(() => {
        void updateQuotes();
        void updateSignals();
      }, 1000);

      return {
        onChart() {
          updateSelection();
        },
        onOpen() {
          updateSelection();
          void updateQuotes();
          void updateSignals();
        },
        destroy() {
          destroyed = true;
          if (timer != null) window.clearInterval(timer);
          closeMenu();
        },
      };
    },
  });
}
