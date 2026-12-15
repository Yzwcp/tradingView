from __future__ import annotations

import re
import threading
import time
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import MetaTrader5 as mt5


SIGNAL_RE = re.compile(
    r"^emak_4h_alert:\s+(\S+)\s+触碰(\d+[A-Za-z]+)(高点|低点)\(([^)]+)\)\s+现价\s*(\S+)"
)


TF_MAP = {
    "1": mt5.TIMEFRAME_M1,
    "5": mt5.TIMEFRAME_M5,
    "15": mt5.TIMEFRAME_M15,
    "30": mt5.TIMEFRAME_M30,
    "60": mt5.TIMEFRAME_H1,
    "120": mt5.TIMEFRAME_H2,
    "240": mt5.TIMEFRAME_H4,
    "D": mt5.TIMEFRAME_D1,
    "W": mt5.TIMEFRAME_W1,
    "M": mt5.TIMEFRAME_MN1,
}

TF_DURATION_MS = {
    "1": 60_000,
    "5": 300_000,
    "15": 900_000,
    "30": 1_800_000,
    "60": 3_600_000,
    "120": 7_200_000,
    "240": 14_400_000,
    "D": 86_400_000,
    "W": 604_800_000,
    "M": 2_592_000_000,
}


def normalize_timeframe(value: str) -> str | None:
    raw = value.strip()
    if raw in ("M", "1M"):
        return "M"
    if raw in ("D", "1D", "1d"):
        return "D"
    if raw in ("W", "1W", "1w"):
        return "W"
    if raw.isdigit():
        return raw if raw in TF_MAP else None
    return {
        "1m": "1",
        "5m": "5",
        "15m": "15",
        "30m": "30",
        "1h": "60",
        "2h": "120",
        "4h": "240",
        "1d": "D",
        "1w": "W",
    }.get(raw.lower())


@dataclass
class SymbolMeta:
    canonical: str
    broker_symbol: str
    description: str
    digits: int
    point: float
    mintick: float
    currency: str
    path: str
    available: bool
    visible: bool = False
    selected: bool = False

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


class Mt5Source:
    def __init__(self, config: dict[str, Any]) -> None:
        self.config = config
        # `aliases` (or the older `symbols` map) keeps old saved charts such as
        # `mt5:EURUSD` resolving to the broker symbol `EURUSDm`. The symbol
        # universe itself is whatever MT5 currently exposes.
        alias_cfg = config.get("aliases") or config.get("symbols") or {}
        self.aliases: dict[str, str] = {}
        for canonical, spec in alias_cfg.items():
            if isinstance(spec, dict):
                broker_symbol = spec.get("broker_symbol")
            else:
                broker_symbol = spec
            if isinstance(broker_symbol, str) and broker_symbol.strip():
                self.aliases[canonical.upper()] = broker_symbol.strip()

        self.lock = threading.RLock()
        self.connected = False
        self.error: str | None = None
        self.server_offset_s = int(config.get("server_utc_offset_s", 0) or 0)
        # True once a live tick confirmed the offset; bars bootstrap detection
        # until then so early requests do not emit server-clock-encoded times.
        self._offset_from_ticks = False
        self.missing_symbols: list[str] = []
        self._day_cache: dict[str, tuple[float, dict[str, float]]] = {}
        self._symbols: dict[str, SymbolMeta] = {}
        self._name_by_lower: dict[str, str] = {}
        self.data_path = ""
        self._signals_key: tuple[str, int, int] | None = None
        self._signals_cache: list[dict[str, Any]] = []

    def _meta_from_info(self, info: Any) -> SymbolMeta:
        name = str(getattr(info, "name", "") or "")
        visible = bool(getattr(info, "visible", False))
        selected = bool(getattr(info, "select", False))
        point = float(getattr(info, "point", 0.0) or 0.0)
        mintick = float(getattr(info, "trade_tick_size", 0.0) or point or 0.0)
        return SymbolMeta(
            canonical=name,
            broker_symbol=name,
            description=str(getattr(info, "description", "") or ""),
            digits=int(getattr(info, "digits", 0) or 0),
            point=point,
            mintick=mintick,
            currency=str(
                getattr(info, "currency_profit", "")
                or getattr(info, "currency_base", "")
                or ""
            ),
            path=str(getattr(info, "path", "") or ""),
            available=True,
            visible=visible,
            selected=selected,
        )

    def _set_symbols(self, raw: Any) -> None:
        symbols: dict[str, SymbolMeta] = {}
        by_lower: dict[str, str] = {}
        for info in raw or []:
            meta = self._meta_from_info(info)
            if not meta.canonical:
                continue
            symbols[meta.canonical] = meta
            by_lower[meta.canonical.lower()] = meta.canonical
        self._symbols = symbols
        self._name_by_lower = by_lower

    def _remember_info(self, info: Any) -> SymbolMeta:
        meta = self._meta_from_info(info)
        if meta.canonical:
            self._symbols[meta.canonical] = meta
            self._name_by_lower[meta.canonical.lower()] = meta.canonical
        return meta

    def _ordered_metas(self) -> list[SymbolMeta]:
        return sorted(
            self._symbols.values(),
            key=lambda meta: (
                not meta.visible,
                meta.path.lower(),
                meta.canonical.lower(),
            ),
        )

    def _market_watch_metas(self) -> list[SymbolMeta]:
        """Only the symbols displayed in MT5's Market Watch window.
        The EA also skips hidden Market Watch rows (SYMBOL_VISIBLE == 0)."""
        return [meta for meta in self._ordered_metas() if meta.visible]

    def connect(self) -> bool:
        with self.lock:
            path = self.config.get("terminal_path")
            ok = mt5.initialize(path=path) if path else False
            if not ok:
                ok = mt5.initialize()
            if not ok:
                self.connected = False
                self.error = f"initialize failed: {mt5.last_error()}"
                return False

            raw = mt5.symbols_get()
            if raw is None:
                self.connected = False
                self.error = f"symbols_get failed: {mt5.last_error()}"
                return False
            self._set_symbols(raw)

            terminal = mt5.terminal_info()
            if terminal is not None:
                self.data_path = str(getattr(terminal, "data_path", "") or "")

            missing: list[str] = []
            for canonical, broker_symbol in self.aliases.items():
                if broker_symbol.lower() not in self._name_by_lower:
                    missing.append(f"{canonical}:{broker_symbol}")

            account = mt5.account_info()
            if account is None:
                self.connected = False
                self.error = "account_info() returned None"
                return False

            self.missing_symbols = missing
            self.connected = True
            self.error = None
            return True

    def close(self) -> None:
        with self.lock:
            self.connected = False
            mt5.shutdown()

    def _require(self) -> None:
        if not self.connected:
            raise RuntimeError(self.error or "MT5 is not connected")

    def _resolve(self, canonical: str) -> str:
        raw = (canonical or "").strip()
        if raw.lower().startswith("mt5:"):
            raw = raw[4:]
        if not raw:
            raise KeyError("empty symbol")

        # 1. Exact current-broker symbol wins over legacy aliases: a broker
        #    switch may reuse a name (EURUSD) that an old alias mapped elsewhere.
        actual = self._name_by_lower.get(raw.lower())
        if actual:
            return actual

        # 2. Legacy canonical names / old broker symbols (e.g. NAS100 -> USTEC).
        alias = self.aliases.get(raw.upper())
        if alias:
            actual = self._name_by_lower.get(alias.lower())
            if actual:
                return actual

        # 3. Old Exness symbols carried an "m" suffix (EURUSDm, USTECm, ...);
        #    many brokers use the plain symbol (EURUSD, USTEC, ...).
        if len(raw) > 1 and raw[-1] in ("m", "M"):
            actual = self._name_by_lower.get(raw[:-1].lower())
            if actual:
                return actual

        # 4. A symbol added by the broker after the cache was built. Selecting
        #    it makes the terminal track it, but hide it again if Market Watch
        #    did not already show it, so user curation is preserved.
        info = mt5.symbol_info(raw)
        if info is not None and getattr(info, "name", ""):
            self._remember_info(info)
            return str(info.name)

        was_visible = bool(getattr(info, "visible", False)) if info else False
        if mt5.symbol_select(raw, True):
            info = mt5.symbol_info(raw)
            if info is not None and getattr(info, "name", ""):
                self._remember_info(info)
                if not was_visible:
                    mt5.symbol_select(str(info.name), False)
                return str(info.name)

        raise KeyError(f"unknown symbol {canonical}")

    def _maybe_update_offset(self, tick: Any) -> None:
        if tick is None or not tick.time:
            return
        now = time.time()
        diff = tick.time - now
        # MT5 hands out tick times as "server wall clock encoded as UTC", so
        # diff is the broker's UTC offset (e.g. +7200 for IC Markets). A stale
        # weekend/closed-market tick is days old and must not be trusted.
        if abs(diff) > 14 * 3600:
            return
        detected = round(diff / 900) * 900
        # Accept only when the tick is fresh enough to sit on the right side of
        # the 15-minute grid; a slow tick could otherwise round one slot off.
        if abs(diff - detected) >= 440:
            return
        self.server_offset_s = int(detected)
        self._offset_from_ticks = True

    def _day_stats(self, broker_symbol: str) -> dict[str, float]:
        now = time.time()
        cached = self._day_cache.get(broker_symbol)
        if cached and now - cached[0] < 5:
            return cached[1]
        stats: dict[str, float] = {}
        rates = mt5.copy_rates_from_pos(broker_symbol, mt5.TIMEFRAME_D1, 0, 1)
        if rates is not None and len(rates) > 0:
            row = rates[0]
            stats = {
                "open": float(row["open"]),
                "high": float(row["high"]),
                "low": float(row["low"]),
            }
        self._day_cache[broker_symbol] = (now, stats)
        return stats

    def symbols(self) -> list[dict[str, Any]]:
        with self.lock:
            self._require()
            raw = mt5.symbols_get()
            if raw is not None:
                self._set_symbols(raw)
            return [meta.as_dict() for meta in self._market_watch_metas()]

    def _quote_payload(
        self,
        canonical: str,
        broker_symbol: str,
        info: Any,
        tick: Any,
    ) -> dict[str, Any]:
        self._maybe_update_offset(tick)
        bid = float(tick.bid)
        ask = float(tick.ask)
        mid = (bid + ask) / 2
        timestamp = int(tick.time_msc or int(tick.time * 1000))
        timestamp -= self.server_offset_s * 1000

        day_open = float(getattr(info, "session_open", 0) or 0) if info else 0.0
        day_high = float(getattr(info, "bidhigh", 0) or 0) if info else 0.0
        day_low = float(getattr(info, "bidlow", 0) or 0) if info else 0.0
        if day_open <= 0 or day_high <= 0 or day_low <= 0:
            stats = self._day_stats(broker_symbol)
            day_open = day_open or stats.get("open", mid)
            day_high = day_high or stats.get("high", mid)
            day_low = day_low or stats.get("low", mid)

        return {
            "symbol": canonical,
            "broker_symbol": broker_symbol,
            "bid": bid,
            "ask": ask,
            "mid": mid,
            "spread": ask - bid,
            "ts": timestamp,
            "dayOpen": day_open,
            "dayHigh": day_high,
            "dayLow": day_low,
            "digits": int(info.digits) if info else 2,
            "mintick": float(info.trade_tick_size or info.point) if info else 0.01,
            "path": str(getattr(info, "path", "") or "") if info else "",
        }

    def quote(self, canonical: str) -> dict[str, Any] | None:
        with self.lock:
            self._require()
            broker_symbol = self._resolve(canonical)
            tick = mt5.symbol_info_tick(broker_symbol)
            if tick is None or (tick.bid <= 0 and tick.ask <= 0):
                return None
            info = mt5.symbol_info(broker_symbol)
            return self._quote_payload(broker_symbol, broker_symbol, info, tick)

    def quotes(self) -> list[dict[str, Any]]:
        """Quotes for every Market Watch symbol MT5 is currently quoting."""
        with self.lock:
            self._require()
            result: list[dict[str, Any]] = []
            for meta in self._market_watch_metas():
                info = mt5.symbol_info(meta.broker_symbol)
                tick = mt5.symbol_info_tick(meta.broker_symbol)
                if info is None or tick is None:
                    continue
                if tick.bid <= 0 and tick.ask <= 0:
                    continue
                result.append(
                    self._quote_payload(
                        meta.broker_symbol, meta.broker_symbol, info, tick
                    )
                )
            return result

    def signals(self) -> list[dict[str, Any]]:
        """Alerts parsed from the emak_4h_alert EA's Experts log."""
        with self.lock:
            return self._read_ea_signals()

    def _read_ea_signals(self) -> list[dict[str, Any]]:
        if not self.data_path:
            return []
        logs_dir = Path(self.data_path) / "MQL5" / "Logs"
        if not logs_dir.is_dir():
            return []
        logs = sorted(logs_dir.glob("*.log"), key=lambda item: item.name)
        if not logs:
            return []
        path = logs[-1]
        try:
            stat = path.stat()
        except OSError:
            return []
        key = (str(path), stat.st_mtime_ns, stat.st_size)
        if key == self._signals_key:
            return self._signals_cache

        try:
            raw = path.read_bytes()
        except OSError:
            return []
        text: str | None = None
        for encoding in ("utf-16", "utf-8"):
            try:
                text = raw.decode(encoding)
                break
            except UnicodeDecodeError:
                continue
        if text is None:
            text = raw.decode("utf-8", errors="ignore")

        try:
            day = datetime.strptime(path.stem, "%Y%m%d")
        except ValueError:
            day = None

        lines = text.splitlines()
        # Only alerts from the current EA run are current signals. A restart
        # line looks like:
        #   emak_4h_alert 启动: 市场报价=89个品种(显示=14, 隐藏跳过=75), 周期=2H, ...
        last_startup = 0
        for line_no, line in enumerate(lines, start=1):
            if (
                "emak_4h_alert" in line
                and "启动" in line
                and "市场报价=" in line
            ):
                last_startup = line_no

        signals: list[dict[str, Any]] = []
        for line_no, line in enumerate(lines, start=1):
            if line_no <= last_startup:
                continue
            if "emak_4h_alert:" not in line or "触碰" not in line:
                continue
            parts = line.split("\t")
            message = parts[-1].strip() if parts else line.strip()
            match = SIGNAL_RE.match(message)
            if not match:
                continue
            symbol, timeframe, kind, level_text, price_text = match.groups()
            try:
                level = float(level_text)
                price = float(price_text)
            except ValueError:
                continue

            timestamp = int(time.time() * 1000)
            if day is not None and len(parts) >= 3:
                try:
                    clock = datetime.strptime(parts[2].strip(), "%H:%M:%S.%f")
                    stamp = day.replace(
                        hour=clock.hour,
                        minute=clock.minute,
                        second=clock.second,
                        microsecond=clock.microsecond,
                    )
                    timestamp = int(stamp.timestamp() * 1000)
                except (ValueError, OSError):
                    pass

            signals.append(
                {
                    "id": (
                        int(path.stem) * 1_000_000 + line_no
                        if path.stem.isdigit()
                        else line_no
                    ),
                    "symbol": symbol,
                    "timeframe": timeframe,
                    "side": "high" if kind == "高点" else "low",
                    "kind": kind,
                    "level": level,
                    "price": price,
                    "time": timestamp,
                }
            )

        self._signals_key = key
        self._signals_cache = signals
        return signals

    def bars(
        self,
        canonical: str,
        timeframe: str,
        from_ms: int | None = None,
        to_ms: int | None = None,
        limit: int = 500,
    ) -> list[dict[str, Any]]:
        with self.lock:
            self._require()
            tf = normalize_timeframe(timeframe)
            if tf is None or tf not in TF_MAP:
                raise ValueError(f"unsupported timeframe {timeframe}")
            broker_symbol = self._resolve(canonical)
            limit = max(1, min(int(limit or 500), 5000))

            # History requests work for any symbol the terminal knows, even one
            # the user removed from Market Watch. Only when the history is not
            # downloaded yet do we briefly select the symbol (which also adds it
            # to Market Watch) and hide it again afterwards if it was hidden,
            # so user-curated Market Watch entries stay deleted.
            info = mt5.symbol_info(broker_symbol)
            was_visible = bool(getattr(info, "visible", False)) if info else False

            # Bootstrap the offset from a live tick before the first quote poll
            # lands, so early history requests are converted correctly.
            if not self._offset_from_ticks:
                self._maybe_update_offset(mt5.symbol_info_tick(broker_symbol))

            # A small buffer so a bar boundary crossing right after this call
            # cannot push the forming bar out of the window.
            if to_ms is None:
                to_ms = int(time.time() * 1000) + 60_000
            if from_ms is None:
                from_ms = to_ms - TF_DURATION_MS[tf] * limit * 2

            # copy_rates_range compares raw datetimes against MT5's bar times,
            # which are server-clock-encoded; convert the true-UTC window into
            # that encoding before filtering.
            offset = self.server_offset_s
            start = datetime.fromtimestamp(from_ms / 1000 + offset, tz=timezone.utc)
            end = datetime.fromtimestamp(to_ms / 1000 + offset, tz=timezone.utc)
            rates = mt5.copy_rates_range(broker_symbol, TF_MAP[tf], start, end)
            if rates is None and not was_visible:
                mt5.symbol_select(broker_symbol, True)
                rates = mt5.copy_rates_range(broker_symbol, TF_MAP[tf], start, end)
                mt5.symbol_select(broker_symbol, False)
            if rates is None:
                return []

            result: list[dict[str, Any]] = []
            for row in rates:
                result.append(
                    {
                        # Emit true UTC epoch milliseconds: raw bar time minus
                        # the broker's UTC offset.
                        "time": (int(row["time"]) - offset) * 1000,
                        "open": float(row["open"]),
                        "high": float(row["high"]),
                        "low": float(row["low"]),
                        "close": float(row["close"]),
                        "volume": int(row["tick_volume"]),
                    }
                )
            result.sort(key=lambda bar: bar["time"])

            deduped: list[dict[str, Any]] = []
            last_time: int | None = None
            for bar in result:
                if bar["time"] != last_time:
                    deduped.append(bar)
                    last_time = bar["time"]

            if len(deduped) > limit:
                deduped = deduped[-limit:]
            return deduped

    def calendar(self, canonical: str, from_ms: int, to_ms: int) -> list[list[int]]:
        self._resolve(canonical)
        day = 86_400_000
        cursor = (int(from_ms) // day) * day
        windows: list[list[int]] = []
        while cursor < to_ms:
            weekday = datetime.fromtimestamp(cursor / 1000, tz=timezone.utc).weekday()
            if weekday < 5:
                windows.append([cursor, cursor + day])
            cursor += day
        return windows

    def health(self) -> dict[str, Any]:
        with self.lock:
            now = time.time()
            connected = self.connected
            account = mt5.account_info() if connected else None
            terminal = mt5.terminal_info() if connected else None
            if connected and (account is None or terminal is None):
                connected = False
                self.connected = False
                self.error = "terminal or account unavailable"

            quote_count = 0
            last_age_ms: int | None = None
            visible = self._market_watch_metas()
            if connected:
                for meta in visible:
                    tick = mt5.symbol_info_tick(meta.broker_symbol)
                    if tick is None or (tick.bid <= 0 and tick.ask <= 0):
                        continue
                    quote_count += 1
                    age_ms = int(max(0.0, now - tick.time) * 1000)
                    last_age_ms = age_ms if last_age_ms is None else min(last_age_ms, age_ms)

            return {
                "connected": connected,
                "company": getattr(account, "company", None),
                "server": getattr(account, "server", None),
                "currency": getattr(account, "currency", None),
                "server_utc_offset_s": self.server_offset_s,
                "last_tick_age_ms": last_age_ms,
                "symbol_count": len(visible),
                "quote_count": quote_count,
                "missing_symbols": self.missing_symbols,
                "symbols": [
                    {"canonical": meta.canonical, "broker_symbol": meta.broker_symbol}
                    for meta in visible
                ],
                "error": self.error,
            }
