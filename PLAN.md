# ViewK Charts — 图表工作区计划

## 1. 目标

做一个以 **Vela** 为图表内核的 Web 看盘工作区，先用**确定性 Mock 行情**跑通全部前端交互，后续再把数据层替换成 MT5/券商后端。

本期只做**图表工作区**，不做交易辅助和订单流。

### 范围内

- 多图工作区（1/2/4 图）
- 品种搜索（单一 MT5 数据源）
- 右侧自选列表 + DM 风格侧边面板工具栏（9 个按钮）
- 周期切换（1m / 5m / 15m / 30m / 1h / 4h / D / W）
- 图表样式、内置指标、绘图工具
- 布局保存/恢复、页面刷新后恢复
- 时区/时间显示、快捷键
- 深色主题、响应式基础
- 确定性 Mock 数据：单一 MT5 数据源，四个品种
- MT5 / Exness 模拟账号 USTECm 实时接入（Phase 1）
- 收藏工具悬浮小胶囊 + 画线按品种存入 localStorage

### 范围外（本期不做）

- 多数据源、平台切换、多 venue 价格对比
- 其余三个品种的真实 MT5 接入（Phase 2）
- 告警、回放、新闻、品种比较、截图/分享
- 提醒、筛选器、期权筛选器、经济日历、Pine 编辑器、探索的实际功能（当前为占位面板）
- Footprint、DOM、Heatmap、CVD、Volume Profile、期权
- 登录/账号/多用户后端
- 生产级行情授权与对外分发

这些放在 P1/P2，等图表工作区稳定后再做。

## 2. 技术栈

| 层 | 选型 |
|---|---|
| 构建 | Vite + TypeScript |
| UI | React 19 + CSS Variables / CSS Modules |
| 图表 | `@luxalgo/vela` + `@luxalgo/vela/workspace` |
| Pine | `@luxalgo/vela-pinets` + `pinets`（AGPL-3.0） |
| 行情桥 | Python + 官方 `MetaTrader5` + FastAPI/WebSocket |
| 状态 | Zustand（应用级）；图表状态交给 Vela |
| Mock | 纯前端确定性价格模型，Provider 直接实现 Vela `DataProvider` |
| 包管理 | pnpm |

Vela 用命令式挂载，React 只负责外壳、Pine 入口和状态同步，避免 tick 驱动整页重渲染。

## 3. 数据模型

### 数据源（单一）

- 只保留一个数据源：`mt5`（未来真实接入也只有这一个）。
- 品种：`EURUSD`、`XAUUSD`、`NAS100`、`SPX500`。
- 不再做平台切换、多 venue 价格偏移或平台别名。

### Vela Provider

只注册一个 `mt5` Provider：

- `listSymbols()`：返回四个品种
- `getBars(ticker, timeframe, range)`：从 Mock 引擎生成 OHLCV
- `subscribe(ticker, timeframe, onBar)`：定时推送正在形成的 K 线
- `getSymbolInfo()`：时区、精度、最小变动、支持的周期

Vela ticker 使用 `mt5:SYMBOL`，例如 `mt5:EURUSD`、`mt5:NAS100`。

### Mock 价格引擎

- 带种子的连续价格函数：多尺度噪声 + 慢趋势 + 品种波动率
- 按周期采样生成 OHLC，成交量用 tick 计数
- 周末/休市时段不生成 K 线，保留真实缺口
- 固定种子，刷新后数据一致

## 4. 页面结构

```
┌──────────────────────────────────────────────────────┐
│ ViewK Charts   MOCK DATA   MT5   Pine 指标            │
├──────────────────────────────────────────────────────┤
│                                                      │
│                 Vela Workspace                        │
│         （顶栏/品种搜索/周期/指标/绘图/布局）          │
│                                                      │
├──────────────────────────────────────────────────────┤
│ 状态栏：数据源 / 周期 / 时区 / 服务器时间（Vela 自带） │
└──────────────────────────────────────────────────────┘
```

P0 使用 Vela Workspace 自带的顶栏、品种搜索、周期、指标、绘图、布局和持久化；额外加 `MT5` 数据源标识、Pine 指标入口和 Mock 标识。

## 5. P0 任务清单（已完成）

- [x] 初始化 Vite + React + TS 项目
- [x] 安装并接入 `@luxalgo/vela`
- [x] 建立单一 `mt5` 数据源和四品种目录
- [x] 实现确定性 Mock 价格引擎（1m–W）
- [x] 实现 `mt5` Vela `DataProvider`
- [x] 挂载 Vela Workspace，默认 2×2 四图
- [x] 去掉平台切换，统一 MT5 数据源
- [x] 接入 `PineEngine`，支持添加 Pine 指标并刷新恢复
- [x] 切换为亮色主题
- [x] 验证周期、图表样式、内置指标、绘图、布局持久化
- [x] 页面加载/错误/空数据状态
- [x] `pnpm build` 通过，`pnpm dev` 可运行

## 5.1 P0 验证记录

已在浏览器中实际验证：

- 默认四图统一来自 `MT5`：`EURUSD`、`XAUUSD`、`NAS100`、`SPX500`
- 顶部只有 `MT5` 数据源标识，没有平台切换
- 亮色主题：页面、图表、右侧自选面板均为浅色
- 周期从 `15m` 切到 `1h`：四图同步切换
- 指标面板：100+ 内置指标可用
- Pine：顶部“Pine 指标”弹窗，粘贴脚本后添加到当前图表；`EMA 20` 正常绘制，刷新后自动恢复
- 自选列表 4 行报价持续更新，点击行切换当前图表
- 绘图工具栏、图表样式、布局按钮均可用
- `pnpm build` 成功，控制台无错误覆盖层

运行方式：

```bash
pnpm install
pnpm dev      # http://127.0.0.1:8880
pnpm build
```

## 5.2 P0 文件结构

```
src/
  App.tsx                  # 应用壳、Pine 入口、Vela 挂载
  chart/workspace.ts       # VelaWorkspace 配置、PineEngine、亮色主题
  mock/
    types.ts               # 品种/数据源类型
    instruments.ts         # 4 品种目录与 MT5 符号映射
    timeframes.ts          # 周期解析、对齐、周末过滤
    price.ts               # 确定性价格模型与 K 线生成
    provider.ts            # 单一 mt5 Vela DataProvider
  components/
    FavoritesCapsule.tsx    # DM 风格收藏工具小胶囊
  drawings/
    perSymbolStore.ts       # 画线按品种 localStorage 持久化
  pine/
    persistence.ts         # Pine 指标随 workspace 的 cell 状态持久化/恢复
    storage.ts             # 旧版 Pine 脚本 localStorage（仅迁移用）
  panels/
    icons.ts               # 侧边栏自定义图标
    watchlist.ts           # 右侧自选列表面板
    placeholders.ts        # 提醒/筛选器/期权/日历/Pine/探索占位面板
    registerPanels.ts      # 面板、图标、中文 locale 注册
  store/shell.ts           # 当前单元格/品种状态
  styles.css
```

## 5.3 右侧自选列表与侧边工具栏（已完成）

用 Vela 原生 `sidebar` + `registerSidePanel` 实现，结构与 DM Charts 对齐：

- 右侧竖排 9 个面板按钮，顺序：自选列表、提醒、对象树、筛选器、期权筛选器、经济日历、数据窗口、Pine 编辑器、探索。
- 自选列表：表头“代码 / 最新 / 涨跌 / 涨跌%”，按“外汇 / 贵金属 / 指数”分组，行内包含品种徽标、最新价、涨跌、涨跌% 和删除按钮；面板头部显示单一数据源 `MT5`。
- 点击自选行会把当前激活图表切换到对应 `mt5:SYMBOL`，并高亮该行；当前品种同步到顶部状态。
- 面板头部有筛选、添加、更多菜单；支持添加/删除/清空/恢复默认，状态写入 localStorage。
- 启用 `zh-CN` locale，Vela 内置按钮和“对象树 / 数据窗口”等面板标题显示中文。
- 提醒、筛选器、期权筛选器、经济日历、Pine 编辑器、探索当前为占位面板，保持 DM 的工具栏结构，实际功能放 P1。
- 已实测：右侧栏出现、自选 4 行报价持续更新、点击 EURUSD 行切换图表、选中行深蓝高亮、添加菜单正常显示。

### P1 后续（侧边面板）

- 补齐提醒、筛选器、期权筛选器、经济日历、Pine 编辑器、探索面板。
- 面板宽度、打开/关闭状态持久化；自选列表与真实 MT5 报价联动。
- 面板拖拽、浮动和移动端抽屉体验。


## 5.4 MT5 桥接（Phase 1，已完成）

- 账号：Exness 模拟账号 `Exness-MT5Trial5`，MT5 终端已登录。
- 符号映射：`NAS100 → USTECm`、`SPX500 → US500m`、`EURUSD → EURUSDm`、`XAUUSD → XAUUSDm`。
- Python 桥：`bridge/`，FastAPI + WebSocket，端口 `8899`（Windows 保留了 8713–8812，避开 8765）。
- 接口：`/health`、`/symbols`、`/quote`、`/bars`、`/calendar`、`/ws`。
- 前端：`src/data/mt5Client.ts` + `src/data/provider.ts`；NAS100 走真实 MT5，其余品种暂用 Mock。
- 头部显示 MT5 连接状态（绿色/橙色点）；自选 NAS100 显示实时价和 `MT5` 标签，底部标注 `USTECm 实时 · 其余 Mock`。
- 时间修复：MT5 `copy_rates_range` 会把 naive datetime 当本地时间（UTC+8），已改为 timezone-aware UTC，K 线不再偏 8 小时。
- 验证：`/health` 显示 Exness 在线；NAS100 图表 3 秒内价格更新；自选 NAS100 价格与 `/quote` mid 一致；点击 NAS100 行后头部显示 `NAS100 / USTECm`。
- 运行：MT5 终端保持登录 → `.\bridge\run.ps1` → `pnpm dev`。

### Phase 2 后续（真实行情）

- 把 EURUSD、XAUUSD、SPX500 也切到真实 MT5，移除 Mock fallback。
- 抽象 Python `MarketSource` 接口和 broker 配置，未来换 cTrader/FXCM/另一家 MT5 券商只换适配器。
- 补 DST、交易时段、重连、历史缓存和数据源健康状态。

## 5.5 收藏工具栏与按品种画线（已完成）

- Vela 自带收藏 API：`chart.drawings.favorites()` / `setFavorite()` / `drawing:favorites`。
- 自建 DM 风格悬浮小胶囊：左侧拖动点、收藏工具图标、点击激活/再次点击取消；位置存 `viewk-favorites-capsule-pos-v1`。
- 首次没有收藏时默认收藏 `矩形 / 水平线 / 趋势线`，之后以用户收藏为准；收藏/取消收藏会实时增减胶囊图标。
- 画线按品种存储：启用 `drawings.clearOnSymbolChange`，在 `drawing:created/edited/removed/history/groups` 时把 `chart.drawings.toJSON()` 写入 `viewk-drawings-by-symbol-v1`；切换品种时在 `market:changed` 读取对应文档。
- 存储键使用品种（`EURUSD`、`NAS100` 等），不带数据源前缀，未来换平台仍能复用。
- 已验证：EURUSD 画线 → 切 NAS100 后 0 条 → 切回 EURUSD 恢复 1 条；收藏 `ray` 后胶囊 3→4，取消后 4→3；点击趋势线胶囊按钮后工具为 `trendline`，再次点击回到 `null`。

## 5.6 实时 bar 串流修复

- 现象：最新一根和前面两根 K 线一起被最新价格改写，倒数第二根与 MT5 不一致。
- 根因：桥接把所有订阅的 bar 广播给所有 WebSocket；前端 `Mt5Client` 也没有按 `symbol/tf` 过滤。多个图表/周期同时订阅时，5m 图表会收到 15m 或其它品种的 bar。
- 修复：
  - 桥接改为按客户端维护订阅集合，只向该客户端发送它订阅的 `symbol + tf`。
  - 每次推送上一根已收盘 K 线 + 当前形成 K 线，Vela 会用它修正刚收盘的倒数第二根。
  - 前端 `Mt5Client` 再做一次 `symbol/tf` 过滤，防止任何跨订阅串流。
- 验证：两个 WebSocket 客户端分别订阅 NAS100 5m / 15m，各自只收到自己的 `symbol/tf`，且每轮包含两个不同时间的 bar；`pnpm build` 通过。

## 5.7 网页与 MT5 K线不一致修复(时间基准)

- 现象:网页图表上标 13:10 的 K 线与 MT5 上 13:10 的 K 线 OHLC 对不上;且网页最新 K 线滞后约 2 小时。
- 根因(两个桥接 bug):
  1. **时间编码**:MT5 返回的 K 线/tick 时间是"服务器时钟当 UTC 编码"(IC Markets 服务器 UTC+2,冬令时)。桥接原样透传,前端再用 `Asia/Shanghai` 渲染,导致网页标签 = MT5 标签 + 6 小时;用户对比同标签 K 线时实际对比的是两根不同的 K 线。
  2. **范围过滤**:`copy_rates_range` 的 start/end 被包内部与原始行时间直接比较(都是服务器编码),桥接却传真实 UTC 的"现在",把最近 2 小时(含正在形成的 K 线)全部过滤掉了。
- 修复(`bridge/mt5_source.py`):
  - 服务器偏移自动检测去掉 `±300s` 门槛(该门槛导致偏移 >±5min 永远检测不到),改为 15 分钟网格吸附 + ±14h 钳制 + 残差 <440s 校验;`bars()` 在首次报价轮询前用实时 tick 引导检测。
  - K 线/报价时间统一输出**真实 UTC**:`row.time - server_offset_s`;`copy_rates_range` 的窗口换算成服务器编码再过滤;`to` 默认加 60s 缓冲保证形成中的 K 线不被漏掉。
- 修复(前端):图表时区跟随服务器偏移映射为 IANA 名称(`+7200 → Etc/GMT-2`,注意 IANA Etc 区符号取反),状态栏显示 `UTC+2`,时间轴与 MT5 完全一致;`migratePersistedTimezone()` 把旧默认 `Asia/Shanghai`(文档级 + 每图 `rendererConfig.timeScale.timezone`)迁移为服务器时区,用户手选的其他时区不动。
- 验证:桥接 `/bars` 最新两根与 `copy_rates_from_pos` 原始数据逐值一致(O/H/L/C 相同,形成中 K 线 close≈实时 mid);网页 USTEC 5m 图时间轴 07:xx、状态栏 `07:58:35 UTC+2`,图例 OHLC 与桥接一致;远程桥(trading.win.shengdajia.cn)与本机同一实例,已一并生效。

## 5.8 市场报价被自动加回的修复

- 现象:在 MT5 市场报价里删除某个品种,一秒内又被自动加回去。
- 根因:`bars()` 每次请求都调 `mt5.symbol_select(symbol, True)`(第二个参数含义就是"不在市场报价就自动加入"),而 WebSocket bar 轮询每秒都会走这里;`_resolve()` 对未知符号的兜底分支同样强制选中。
- 实测前提:对市场报价里已隐藏的品种直接 `copy_rates_range` 可以正常取数(终端按需提供历史),无需先选中。
- 修复(`bridge/mt5_source.py`):
  - `bars()` 去掉无条件选中;仅当直接请求返回 `None`(历史未下载)时才临时选中重试,并在**原本隐藏**的情况下选中后立即再隐藏,恢复用户的市场报价状态。
  - `_resolve()` 兜底分支改为先用 `symbol_info` 直接解析;确实需要选中时记录选中前的可见性,取到信息后按原状态恢复。
  - 注意:MT5 终端里开着图表(或 pinned)的品种无法被隐藏,删除这类品种本就会被终端拒绝,与桥接无关。
- 验证:隐藏 EURUSD 后桥接连续轮询 `/bars` 8 秒,`visible` 保持 False(修复前会立即加回);远期历史请求(GILD.NAS 2020 年数据)走兜底路径后同样保持隐藏;测试后所有品种的市场报价状态已恢复原样。

## 5.9 4H 高低点(网页 + EA)与提醒开关

- 网页:新增 Pine 预设 `4H 高低点 (EA参考)`(`FOUR_H_LEVELS_PINE`,与 2H 版同构:`request.security(..., "240")`、窗口 14400000ms、标签 `4H高/4H低`、倒计时 `4H收盘`),已加入 Pine 弹窗预设列表;`ensureFourHLevelsIndicators()` 把它自动挂到已有 2H 指标的图表上(一次性,`viewk-4h-pine-auto-v1` 标记,之后手动删除不会被加回)。
- EA(`emak_4h_alert.mq5` v1.10):重构为每品种独立维护 2H/4H 两份参考状态(`H4TfState`),报警格式 `触碰4H高点(…)`,桥接/自选徽标按 `timeframe` 自动显示,无需改桥接;新增输入 `InpAlert2H`、`InpAlert4H`(提醒总开关,关闭时仍维护参考K线供射线使用)、`InpDraw4Rays`(4H 射线);`InpAlertHigh/Low` 变为高/低点方向开关(对两个周期生效)。
- 编译:MetaEditor 命令行 `/compile` 通过(0 errors, 0 warnings);外部 CLI 编译不会触发终端热重载,需在 MT5 里重新挂载 EA 加载新代码。
- 验证:刷新页面后 EURUSD(c1)图例同时出现 2H/4H 两个指标,2H 倒计时与服务器时间吻合;按 EA 同逻辑计算 EURUSD 2H 参考(高 1.07392/低 1.07318)与 4H 参考(高 1.07420/低 1.07318),与图上线段位置一致(低点两者重合)。

## 5.10 4H 标签默认关闭 + 取消多图缩放联动

- 4H 指标 `showLabels` 默认值改为 false(标签挡视野;线段与倒计时保留),"4H高/4H低"标签可在指标设置里手动打开;2H 指标不变。`upgradePineSource()` 增加 `isLabelledFourHLevels` 检测,启动时自动把已挂载的旧 4H 源码替换为新源码(实例无自定义输入,直接生效)。
- 多图布局下缩放联动源于 `sync.viewport: true`(视口缩放/平移同步),改为 `false`,保留十字线同步与周期切换同步;`migratePersistedTimezone()` 扩展为 `migratePersistedWorkspace()`,启动时把持久化文档的 `sync.viewport` 覆写为 false(sync 无用户配置入口,可安全覆写)。
- 验证:刷新后持久化文档 4H 源码 `showLabels=false`、viewport 同步禁用;滚轮放大 AUDUSD 图,其余三图视口不变;缩放后已恢复原状。

## 5.11 高低点选根:内包链的"突破"容差

- 现象:USTEC 4H 参考K线停在 04:00-08:00 那根,用户预期是它的前两根(12-14 20:00-00:00,"1号")。
- 取证:用场景图 API 直接读出指标画线(y1=26185.60/25960.30),与严格"链式内包"(每根与前一根比,高低点都落在前一根内才算内包,上一根本身也可能是内包)的机械结果完全一致——**代码没有泄漏 forming、方向正确**;分歧在"突破"的认定:该K线高点比前一根高 31.6 点(0.12%)、低点低 6 点,图上约 3 像素,肉眼即"没有被突破";严格数值比较则视为突破、链提前停止。
- 修复:内包判定加价格百分比容差(链式规则不变):
  - Pine(2H/4H 两个脚本):`tolPct = input.float(0.15, "内包容差(价格%)")`,内包 = `high[i] <= high[i+1]+tol && low[i] >= low[i+1]-tol`,`tol = close[i+1]×tolPct%`;容差设 0 即严格比较。
  - EA v1.20:`InpInsideTolPct`(默认 0.15),同一公式,2H/4H 共用。
  - 源码加 `viewk-v3` 版本标记;`upgradePineSource()` 按标记整体替换旧源,已挂载实例启动时自动升级。
- 验证:升级后实例 inputValues 含 `tolPct=0.15`,倒计时正常跳动;对截图场景数据(USTEC 4H)按新规则计算,参考 = 12-14 20:00-00:00 那根:**高 26270.80 / 低 25892.40**;EA 编译 0 errors(需重新挂载加载新代码)。

## 6. P0 验收标准


1. `pnpm install && pnpm dev` 后打开页面，默认显示 2×2 图表。
2. 四个品种（EURUSD / XAUUSD / NAS100 / SPX500）统一来自单一 `MT5` 数据源。
3. 页面没有平台切换入口，顶部只显示 `MT5`。
4. 周期切换、图表样式、指标、绘图工具可用。
5. Pine 指标可通过顶部入口添加，刷新后恢复。
6. 亮色主题生效，页面/图表/自选面板风格一致。
7. 修改布局/指标/绘图后刷新页面，状态恢复。
8. 浏览器控制台无报错；`pnpm build` 成功。
9. 页面上明确标注“Mock 数据”。

## 7. P1 / P2（后续）

### P1 — 图表工作区完善

- 自定义品种搜索面板
- 1/2/4/6/8 图布局切换、同步组
- 亮色/深色主题切换（当前默认亮色）
- 快捷键帮助
- 交易时段/时区选择、市场状态徽标
- 秒级周期（1s/5s/15s/30s）
- Pine 指标管理（多脚本、编辑、删除）
- 性能优化（K 线缓存、Web Worker、代码分割）
- 移动端适配
- 截图/导出、URL 状态分享

### P2 — 可选

- 四品种全部切真实 MT5，移除 Mock fallback
- `MarketSource` 抽象与第二家 CFD 平台适配
- 数据源健康状态/延迟显示
- 多窗口/嵌入模式

## 8. 风险

- **Vela Workspace 定制边界**：如果它的顶栏/布局 API 不够，P1 退回 headless `Vela` 自建工作区；Provider 层不受影响。
- **Mock 一致性**：不同周期独立采样，视觉一致但数值不保证严格聚合；P1 再优化为 1m 聚合。
- **性能**：四图同时更新时避免全页 React 重渲染，图表更新走 Vela 命令式接口；Pine 运行时使 bundle 增大，P1 做代码分割。
- **Pine 许可**：`@luxalgo/vela-pinets` / `pinets` 为 AGPL-3.0，闭源商用前必须确认许可方案。
- **Windows 端口**：8765 落在系统保留范围，桥接使用 8899；部署前用 `netsh interface ipv4 show excludedportrange protocol=tcp` 检查。
- **MT5 时间**：`copy_rates_range` 的 naive datetime 会按本地时区解释，必须传 timezone-aware UTC。
- **真实数据差异**：后续接 MT5 后，NAS100/SPX500 的实际报价和点差会与 Mock 不同，属预期；模拟账户数据不可对外再分发。
- **画线本地缓存**：localStorage 容量有限，且不跨浏览器/设备同步；P1 如需多端同步再接后端存储。
