from __future__ import annotations

import asyncio
import json
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from .mt5_source import Mt5Source

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
)

CONFIG_PATH = Path(__file__).with_name("config.json")
CONFIG = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
source = Mt5Source(CONFIG)

clients: dict[WebSocket, set[tuple[str, str]]] = {}
tasks: list[asyncio.Task[Any]] = []


async def broadcast(payload: dict[str, Any]) -> None:
    dead: list[WebSocket] = []
    for websocket in list(clients):
        try:
            await websocket.send_json(payload)
        except Exception:
            dead.append(websocket)
    for websocket in dead:
        clients.pop(websocket, None)


async def bar_loop() -> None:
    interval = max(0.2, float(CONFIG.get("poll_bars_ms", 1000)) / 1000)
    while True:
        try:
            if source.connected and clients:
                cache: dict[tuple[str, str], list[dict[str, Any]]] = {}
                for websocket, subs in list(clients.items()):
                    disconnected = False
                    for symbol, timeframe in list(subs):
                        key = (symbol, timeframe)
                        if key not in cache:
                            try:
                                cache[key] = await asyncio.to_thread(
                                    source.bars, symbol, timeframe, None, None, 2
                                )
                            except Exception as exc:  # noqa: BLE001
                                logging.warning(
                                    "bars %s %s: %s", symbol, timeframe, exc
                                )
                                continue
                        bars = cache[key]
                        if not bars:
                            continue
                        # Send the previous (finalized) bar too, so the client can
                        # correct the candle that just closed, then the forming bar.
                        for bar in bars[-2:]:
                            try:
                                await websocket.send_json(
                                    {
                                        "type": "bar",
                                        "symbol": symbol,
                                        "tf": timeframe,
                                        "bar": bar,
                                    }
                                )
                            except Exception:
                                clients.pop(websocket, None)
                                disconnected = True
                                break
                        if disconnected:
                            break
        except Exception as exc:  # noqa: BLE001
            logging.warning("bar loop: %s", exc)
        await asyncio.sleep(interval)


async def connect_loop() -> None:
    while True:
        if not source.connected:
            ok = await asyncio.to_thread(source.connect)
            logging.info("MT5 connect: %s", ok)
            await broadcast({"type": "status", **await asyncio.to_thread(source.health)})
        await asyncio.sleep(5)


@asynccontextmanager
async def lifespan(_: FastAPI):
    await asyncio.to_thread(source.connect)
    tasks.extend(
        [
            asyncio.create_task(bar_loop()),
            asyncio.create_task(connect_loop()),
        ]
    )
    yield
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    await asyncio.to_thread(source.close)


app = FastAPI(title="ViewK MT5 Bridge", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:8880",
        "http://localhost:8880",
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:5174",
        "http://localhost:5174",
        "https://trading.win.shengdajia.cn",
        "http://trading.win.shengdajia.cn",
        "https://tradingf.win.shengdajia.cn",
        "http://tradingf.win.shengdajia.cn",
    ],
    allow_methods=["GET"],
    allow_headers=["*"],
)


@app.get("/health")
async def health() -> dict[str, Any]:
    return await asyncio.to_thread(source.health)


@app.get("/symbols")
async def symbols() -> dict[str, Any]:
    try:
        return {
            "symbols": await asyncio.to_thread(source.symbols),
            "aliases": source.aliases,
        }
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/quotes")
async def quotes() -> dict[str, Any]:
    try:
        return {"quotes": await asyncio.to_thread(source.quotes)}
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/signals")
async def signals() -> dict[str, Any]:
    try:
        return {"signals": await asyncio.to_thread(source.signals)}
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/quote")
async def quote(symbol: str = Query(...)) -> dict[str, Any]:
    try:
        data = await asyncio.to_thread(source.quote, symbol)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if not data:
        raise HTTPException(status_code=503, detail=f"no quote for {symbol}")
    return data


@app.get("/bars")
async def bars(
    symbol: str = Query(...),
    tf: str = Query(...),
    from_ms: int | None = Query(None, alias="from"),
    to_ms: int | None = Query(None, alias="to"),
    limit: int = Query(500),
) -> dict[str, Any]:
    try:
        data = await asyncio.to_thread(
            source.bars, symbol, tf, from_ms, to_ms, limit
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {"symbol": symbol, "tf": tf, "bars": data}


@app.get("/calendar")
async def calendar(
    symbol: str = Query(...),
    from_ms: int = Query(..., alias="from"),
    to_ms: int = Query(..., alias="to"),
) -> dict[str, Any]:
    try:
        windows = await asyncio.to_thread(
            source.calendar, symbol, from_ms, to_ms
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {"symbol": symbol, "windows": windows}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    await websocket.accept()
    clients[websocket] = set()
    try:
        await websocket.send_json(
            {"type": "status", **await asyncio.to_thread(source.health)}
        )
        while True:
            message = await websocket.receive_json()
            op = message.get("op")
            symbol = message.get("symbol")
            timeframe = message.get("tf")
            if op == "sub" and symbol and timeframe:
                clients[websocket].add((symbol, timeframe))
                try:
                    bars = await asyncio.to_thread(
                        source.bars, symbol, timeframe, None, None, 2
                    )
                    for bar in (bars or [])[-2:]:
                        await websocket.send_json(
                            {
                                "type": "bar",
                                "symbol": symbol,
                                "tf": timeframe,
                                "bar": bar,
                            }
                        )
                    quote_data = await asyncio.to_thread(source.quote, symbol)
                    if quote_data:
                        await websocket.send_json({"type": "quote", **quote_data})
                except Exception as exc:  # noqa: BLE001
                    await websocket.send_json(
                        {"type": "status", "connected": False, "error": str(exc)}
                    )
            elif op == "unsub" and symbol and timeframe:
                clients[websocket].discard((symbol, timeframe))
            elif op == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    except Exception as exc:  # noqa: BLE001
        logging.warning("websocket: %s", exc)
    finally:
        clients.pop(websocket, None)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "bridge.main:app",
        host=str(CONFIG.get("host", "127.0.0.1")),
        port=int(CONFIG.get("port", 8765)),
        reload=False,
    )
