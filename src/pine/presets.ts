import type { VelaWorkspace } from '@luxalgo/vela/workspace';

export const TWO_H_LEVELS_PINE = `//@version=6
// viewk-v5
indicator("2H 高低点 (EA参考)", overlay=true)
useInside = input.bool(true, "内包K过滤")
showCountdown = input.bool(true, "显示2H收盘倒计时")
highColor = input.color(color.teal, "高点颜色")
lowColor = input.color(color.red, "低点颜色")
lineWidth = input.int(2, "线宽", minval=1, maxval=5)
showLabels = input.bool(true, "显示价格标签")

// 与 EA 一致：从最近一根已收盘的 2H K 线往前找第一根“非内包K”。
// 内包 = 当前K高点不高于前一根，且当前K低点不低于前一根；任一边界被突破都不算内包。
f_ref() =>
    int ref = 1
    if useInside
        for i = 1 to 499
            if high[i] > high[i + 1] or low[i] < low[i + 1]
                ref := i
                break
    [high[ref], low[ref], time[ref]]

[refHigh, refLow, refTime] = request.security(syminfo.ticker, "120", f_ref(), gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on)

// 只保留最新一组 2H 高低点：从参考周期内出现最高/最低点的那根K线开始向右延伸（与 EA 的射线一致）
var line hiLine = na
var line loLine = na
var label hiLabel = na
var label loLabel = na
var label cdLabel = na
if barstate.islast
    if not na(refHigh)
        tHi = refTime
        tLo = refTime
        bh = -1.0e18
        bl = 1.0e18
        for i = 0 to 999
            bt = time[i]
            if na(bt) or bt < refTime
                break
            if bt < refTime + 7200000
                if high[i] >= bh
                    bh := high[i]
                    tHi := bt
                if low[i] <= bl
                    bl := low[i]
                    tLo := bt
        if na(hiLine)
            hiLine := line.new(tHi, refHigh, time, refHigh, xloc=xloc.bar_time, extend=extend.right, color=highColor, width=lineWidth)
            loLine := line.new(tLo, refLow, time, refLow, xloc=xloc.bar_time, extend=extend.right, color=lowColor, width=lineWidth)
        else
            line.set_xy1(hiLine, tHi, refHigh)
            line.set_xy2(hiLine, time, refHigh)
            line.set_color(hiLine, highColor)
            line.set_width(hiLine, lineWidth)
            line.set_xy1(loLine, tLo, refLow)
            line.set_xy2(loLine, time, refLow)
            line.set_color(loLine, lowColor)
            line.set_width(loLine, lineWidth)
        if showLabels
            if na(hiLabel)
                hiLabel := label.new(bar_index, refHigh, "2H高 " + str.tostring(refHigh, format.mintick), xloc=xloc.bar_index, style=label.style_label_left, color=color.new(highColor, 85), textcolor=highColor, size=size.small)
                loLabel := label.new(bar_index, refLow, "2H低 " + str.tostring(refLow, format.mintick), xloc=xloc.bar_index, style=label.style_label_left, color=color.new(lowColor, 85), textcolor=lowColor, size=size.small)
            else
                label.set_xy(hiLabel, bar_index, refHigh)
                label.set_text(hiLabel, "2H高 " + str.tostring(refHigh, format.mintick))
                label.set_xy(loLabel, bar_index, refLow)
                label.set_text(loLabel, "2H低 " + str.tostring(refLow, format.mintick))
        else
            label.delete(hiLabel)
            label.delete(loLabel)
            hiLabel := na
            loLabel := na
        if showCountdown
            h2Open = time("120")
            interval = 7200000
            elapsed = na(h2Open) ? timenow % interval : (timenow - h2Open) % interval
            remaining = math.max(0, interval - elapsed)
            remSec = math.floor(remaining / 1000)
            hh = math.floor(remSec / 3600)
            mm = math.floor((remSec % 3600) / 60)
            ss = remSec % 60
            cdText = "2H收盘 " + (hh < 10 ? "0" : "") + str.tostring(hh) + ":" + (mm < 10 ? "0" : "") + str.tostring(mm) + ":" + (ss < 10 ? "0" : "") + str.tostring(ss)
            if na(cdLabel)
                cdLabel := label.new(bar_index, refHigh, cdText, xloc=xloc.bar_index, style=label.style_label_lower_right, color=color.new(highColor, 80), textcolor=highColor, size=size.small)
            else
                label.set_xy(cdLabel, bar_index, refHigh)
                label.set_text(cdLabel, cdText)
        else
            label.delete(cdLabel)
            cdLabel := na`;

export const EMA_PINE = `//@version=6
indicator("EMA 20", overlay=true)
plot(ta.ema(close, 20), color=color.orange, linewidth=2)`;

export const FOUR_H_LEVELS_PINE = `//@version=6
// viewk-v5
indicator("4H 高低点 (EA参考)", overlay=true)
useInside = input.bool(true, "内包K过滤")
showCountdown = input.bool(true, "显示4H收盘倒计时")
highColor = input.color(color.teal, "高点颜色")
lowColor = input.color(color.red, "低点颜色")
lineWidth = input.int(2, "线宽", minval=1, maxval=5)
showLabels = input.bool(false, "显示价格标签")

// 与 EA 一致：从最近一根已收盘的 4H K 线往前找第一根“非内包K”。
// 内包 = 当前K高点不高于前一根，且当前K低点不低于前一根；任一边界被突破都不算内包。
f_ref() =>
    int ref = 1
    if useInside
        for i = 1 to 499
            if high[i] > high[i + 1] or low[i] < low[i + 1]
                ref := i
                break
    [high[ref], low[ref], time[ref]]

[refHigh, refLow, refTime] = request.security(syminfo.ticker, "240", f_ref(), gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on)
refMid = (refHigh + refLow) / 2

// 只保留最新一组 4H 高低点：从参考周期内出现最高/最低点的那根K线开始向右延伸（与 EA 的射线一致）
var line hiLine = na
var line loLine = na
var line midLine = na
var label hiLabel = na
var label loLabel = na
var label cdLabel = na
if barstate.islast
    if not na(refHigh)
        tHi = refTime
        tLo = refTime
        bh = -1.0e18
        bl = 1.0e18
        for i = 0 to 999
            bt = time[i]
            if na(bt) or bt < refTime
                break
            if bt < refTime + 14400000
                if high[i] >= bh
                    bh := high[i]
                    tHi := bt
                if low[i] <= bl
                    bl := low[i]
                    tLo := bt
        if na(hiLine)
            hiLine := line.new(tHi, refHigh, time, refHigh, xloc=xloc.bar_time, extend=extend.right, color=highColor, width=lineWidth)
            loLine := line.new(tLo, refLow, time, refLow, xloc=xloc.bar_time, extend=extend.right, color=lowColor, width=lineWidth)
            midLine := line.new(refTime, refMid, time, refMid, xloc=xloc.bar_time, extend=extend.right, color=color.gray, style=line.style_dashed, width=1)
        else
            line.set_xy1(hiLine, tHi, refHigh)
            line.set_xy2(hiLine, time, refHigh)
            line.set_color(hiLine, highColor)
            line.set_width(hiLine, lineWidth)
            line.set_xy1(loLine, tLo, refLow)
            line.set_xy2(loLine, time, refLow)
            line.set_color(loLine, lowColor)
            line.set_width(loLine, lineWidth)
            line.set_xy1(midLine, refTime, refMid)
            line.set_xy2(midLine, time, refMid)
        if showLabels
            if na(hiLabel)
                hiLabel := label.new(bar_index, refHigh, "4H高 " + str.tostring(refHigh, format.mintick), xloc=xloc.bar_index, style=label.style_label_left, color=color.new(highColor, 85), textcolor=highColor, size=size.small)
                loLabel := label.new(bar_index, refLow, "4H低 " + str.tostring(refLow, format.mintick), xloc=xloc.bar_index, style=label.style_label_left, color=color.new(lowColor, 85), textcolor=lowColor, size=size.small)
            else
                label.set_xy(hiLabel, bar_index, refHigh)
                label.set_text(hiLabel, "4H高 " + str.tostring(refHigh, format.mintick))
                label.set_xy(loLabel, bar_index, refLow)
                label.set_text(loLabel, "4H低 " + str.tostring(refLow, format.mintick))
        else
            label.delete(hiLabel)
            label.delete(loLabel)
            hiLabel := na
            loLabel := na
        if showCountdown
            h4Open = time("240")
            interval = 14400000
            elapsed = na(h4Open) ? timenow % interval : (timenow - h4Open) % interval
            remaining = math.max(0, interval - elapsed)
            remSec = math.floor(remaining / 1000)
            hh = math.floor(remSec / 3600)
            mm = math.floor((remSec % 3600) / 60)
            ss = remSec % 60
            cdText = "4H收盘 " + (hh < 10 ? "0" : "") + str.tostring(hh) + ":" + (mm < 10 ? "0" : "") + str.tostring(mm) + ":" + (ss < 10 ? "0" : "") + str.tostring(ss)
            if na(cdLabel)
                cdLabel := label.new(bar_index, refHigh, cdText, xloc=xloc.bar_index, style=label.style_label_lower_right, color=color.new(highColor, 80), textcolor=highColor, size=size.small)
            else
                label.set_xy(cdLabel, bar_index, refHigh)
                label.set_text(cdLabel, cdText)
        else
            label.delete(cdLabel)
            cdLabel := na`;

export const PINE_PRESETS = [
  { name: '2H 高低点 (EA参考)', source: TWO_H_LEVELS_PINE },
  { name: '4H 高低点 (EA参考)', source: FOUR_H_LEVELS_PINE },
  { name: 'EMA 20', source: EMA_PINE },
];

/** Older 2H presets (historical step plots, or lines starting at the period open). */
function isOldTwoHLevels(source: string): boolean {
  if (!source.includes('2H 高低点')) return false;
  return (
    source.includes('plot(refHigh, "2H 高点"') ||
    (source.includes('line.new(') && !source.includes('line.new(tHi'))
  );
}

/**
 * Version marker for the levels presets. Older sources are replaced wholesale
 * on boot so existing charts use strict inside-bar comparisons.
 */
const LEVELS_MARKER = 'viewk-v5';

export function upgradePineSource(source: string): string {
  if (source.includes(LEVELS_MARKER)) return source;
  if (source.includes('2H 高低点')) return TWO_H_LEVELS_PINE;
  if (source.includes('4H 高低点')) return FOUR_H_LEVELS_PINE;
  return isOldTwoHLevels(source) ? TWO_H_LEVELS_PINE : source;
}

/** Replace old-preset indicators already on live charts with the new source. */
export function upgradeLivePineIndicators(workspace: VelaWorkspace): void {
  for (const cell of workspace.cells()) {
    for (const handle of cell.chart.indicators()) {
      if (handle.language !== 'pine' || !handle.source) continue;
      const next = upgradePineSource(handle.source);
      if (next !== handle.source) {
        void handle.updateCode(next);
      }
    }
  }
}

const FOUR_H_AUTO_ADD_KEY = 'viewk-4h-pine-auto-v1';

/** Read the indicator title from a Pine source (kept local to avoid a cycle
 * with persistence.ts, which imports this module). */
function pineScriptTitle(source: string): string {
  const match = /(?:indicator|strategy)\s*\(\s*(['"])(.*?)\1/.exec(source);
  const name = match?.[2]?.trim();
  return name && name.length > 0 ? name : '';
}

function cellIndicatorTitles(cell: ReturnType<VelaWorkspace['cell']>): string[] {
  if (!cell) return [];
  const titles: string[] = [];
  for (const handle of cell.chart.indicators()) {
    if (handle.language !== 'pine' || !handle.source) continue;
    titles.push(pineScriptTitle(handle.source));
  }
  return titles;
}

/**
 * Charts that already carry the 2H levels indicator get the matching 4H one
 * once. Runs on a one-shot flag so a deliberate removal later sticks.
 */
export function ensureFourHLevelsIndicators(workspace: VelaWorkspace): void {
  let alreadyDone = false;
  try {
    alreadyDone = window.localStorage.getItem(FOUR_H_AUTO_ADD_KEY) === '1';
  } catch {
    alreadyDone = false;
  }
  if (alreadyDone) return;

  let added = false;
  for (const cell of workspace.cells()) {
    const titles = cellIndicatorTitles(cell);
    const hasTwoH = titles.some((title) => title.startsWith('2H 高低点'));
    const hasFourH = titles.some((title) => title.startsWith('4H 高低点'));
    if (!hasTwoH || hasFourH) continue;
    try {
      cell.history.silently(() => {
        cell.addExternalIndicator({
          name: '4H 高低点 (EA参考)',
          script: FOUR_H_LEVELS_PINE,
          language: 'pine',
        });
      });
      added = true;
    } catch (reason) {
      console.warn('[viewk] 4H 高低点指标添加失败：', reason);
    }
  }

  try {
    window.localStorage.setItem(FOUR_H_AUTO_ADD_KEY, '1');
  } catch {
    // Marking is best effort; worst case the indicator is re-added next boot.
  }
  if (added) workspace.context().stateChanged();
}
