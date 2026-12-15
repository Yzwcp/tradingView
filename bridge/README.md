# ViewK MT5 Bridge

本地 MT5 行情桥接：官方 `MetaTrader5` Python API → FastAPI/WebSocket → Vite 前端。

## 前置条件

- Windows，MT5 终端已安装并登录 Exness 模拟账号。
- 项目根目录已有 `.venv` 并安装 `bridge/requirements.txt`。
- 当前映射（`bridge/config.json`）：

| canonical | Exness 模拟账号符号 |
|---|---|
| EURUSD | EURUSDm |
| XAUUSD | XAUUSDm |
| NAS100 | USTECm |
| SPX500 | US500m |

## 启动

```powershell
# 终端保持运行并登录 Exness 模拟账号
.\bridge\run.ps1
```

服务地址：`http://127.0.0.1:8899`（Windows 保留了 8713–8812，故不用 8765）。

## 接口

| 接口 | 说明 |
|---|---|
| `GET /health` | 终端连接、公司/服务器、服务器 UTC 偏移、各品种 tick 延迟 |
| `GET /symbols` | canonical ↔ broker_symbol、digits、point、mintick |
| `GET /quote?symbol=NAS100` | bid/ask/mid/spread/dayOpen |
| `GET /bars?symbol=NAS100&tf=15&from=&to=&limit=` | K 线（UTC 毫秒开盘时间） |
| `GET /calendar?symbol=NAS100&from=&to=` | 开市窗口 |
| `WS /ws` | 订阅 `{ "op": "sub", "symbol": "NAS100", "tf": "15" }` |

## 注意

- 读行情不需要 EA 或 AutoTrading，终端保持登录即可。
- 图表 K 线用 bid，成交量是 `tick_volume`。
- 服务器时间偏移：Exness 当前为 UTC+0；其他券商可能 +2/+3，`/health` 会返回 `server_utc_offset_s`。
- 不要把账号密码写进仓库；桥接只监听 `127.0.0.1`。
- 目前前端只把 NAS100 路由到真实 MT5，其余品种暂用 Mock；下一阶段切齐四个品种。
