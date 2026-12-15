import { useCallback, useEffect, useRef, useState } from 'react';
import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { mountWorkspace, migratePersistedWorkspace, offsetToTimezone } from './chart/workspace';
import { FavoritesCapsule } from './components/FavoritesCapsule';
import { mt5Client, type Mt5Health } from './data/mt5Client';
import { SOURCE_LABEL, stripSource } from './data/market';
import { loadSymbolDirectory, migrateLegacySymbols } from './data/symbols';
import { bindPerSymbolDrawings } from './drawings/perSymbolStore';
import { migrateLegacyPineScripts, pineScriptName } from './pine/persistence';
import {
  ensureFourHLevelsIndicators,
  PINE_PRESETS,
  TWO_H_LEVELS_PINE,
  upgradeLivePineIndicators,
} from './pine/presets';
import { useShellStore } from './store/shell';

export default function App() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<VelaWorkspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [pineOpen, setPineOpen] = useState(false);
  const [pineSource, setPineSource] = useState(TWO_H_LEVELS_PINE);
  const [pineError, setPineError] = useState<string | null>(null);
  const [mt5Health, setMt5Health] = useState<Mt5Health | null>(null);

  const activeCellId = useShellStore((state) => state.activeCellId);
  const activeInstrument = useShellStore((state) => state.activeInstrument);
  const setActive = useShellStore((state) => state.setActive);

  const resolveCell = useCallback((workspace: VelaWorkspace, cellId?: string) => {
    const requested = cellId ? workspace.cell(cellId) : undefined;
    if (requested) return requested;
    try {
      return workspace.active;
    } catch {
      return workspace.cells()[0];
    }
  }, []);

  const syncFromCell = useCallback(
    (cellId?: string) => {
      const workspace = workspaceRef.current;
      if (!workspace) return;
      const cell = resolveCell(workspace, cellId);
      if (!cell) return;
      setActive(cell.id, stripSource(cell.symbol));
    },
    [resolveCell, setActive],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let workspace: VelaWorkspace | null = null;
    let cancelled = false;
    let cleanup: (() => void) | null = null;

    const boot = async () => {
      try {
        const [directory, health] = await Promise.all([
          loadSymbolDirectory(),
          mt5Client.getHealth().catch(() => null),
        ]);
        if (cancelled) return;
        if (directory.symbols.length === 0) {
          throw new Error('MT5 未返回任何市场报价品种');
        }

        migratePersistedWorkspace(health?.server_utc_offset_s);
        migrateLegacySymbols(directory);

        workspace = mountWorkspace(
          host,
          directory.symbols,
          offsetToTimezone(health?.server_utc_offset_s),
        );
        workspaceRef.current = workspace;
        setReady(true);

        if (import.meta.env.DEV) {
          (window as unknown as Record<string, unknown>).__viewk = workspace;
        }

        const stopDrawings = bindPerSymbolDrawings(workspace);
        const stopPineMigration = migrateLegacyPineScripts(workspace);
        upgradeLivePineIndicators(workspace);
        ensureFourHLevelsIndicators(workspace);
        const offActive = workspace.on('cell:active', ({ id }) => {
          syncFromCell(id);
        });
        const offState = workspace.on('state:changed', () => {
          syncFromCell();
        });
        const initialSync = window.setTimeout(() => syncFromCell(), 0);

        cleanup = () => {
          stopDrawings();
          stopPineMigration();
          window.clearTimeout(initialSync);
          offActive();
          offState();
          workspace?.destroy();
          workspaceRef.current = null;
        };
      } catch (reason) {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      }
    };

    void boot();

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [syncFromCell]);

  useEffect(() => {
    let stopped = false;
    const check = async () => {
      try {
        const health = await mt5Client.getHealth();
        if (!stopped) setMt5Health(health);
      } catch {
        if (!stopped) {
          setMt5Health({ connected: false, error: 'MT5 bridge unreachable' });
        }
      }
    };
    void check();
    const timer = window.setInterval(() => {
      void check();
    }, 5000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, []);

  const addPineIndicator = useCallback(() => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const cell = resolveCell(workspace);
    if (!cell) return;

    try {
      workspace.context().addIndicator({
        name: pineScriptName(pineSource),
        script: pineSource,
        language: 'pine',
      });
      setPineOpen(false);
      setPineError(null);
    } catch (reason) {
      setPineError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [pineSource, resolveCell]);

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark">VK</span>
          ViewK <span className="brand-dim">Charts</span>
        </div>
        <span
          className={`source-badge ${mt5Health?.connected ? 'is-online' : 'is-offline'}`}
          title={
            mt5Health?.connected
              ? `${mt5Health.company ?? 'MT5'} · ${mt5Health.server ?? ''}`
              : mt5Health?.error ?? 'MT5 bridge 未连接'
          }
        >
          <span className="source-dot" />
          {SOURCE_LABEL}
        </span>

        <button
          type="button"
          className="header-action"
          onClick={() => {
            setPineError(null);
            setPineOpen(true);
          }}
        >
          Pine 指标
        </button>

        <div className="active-meta">
          <span className="active-symbol">{activeInstrument ?? '—'}</span>
          <span className="active-venue">{SOURCE_LABEL}</span>
        </div>
      </header>

      <div className="chart-shell">
        <main className="chart-host" ref={hostRef} />
        <FavoritesCapsule
          workspaceRef={workspaceRef}
          activeCellId={activeCellId}
          ready={ready}
        />
      </div>

      {!ready && !error && (
        <div className="overlay">正在初始化图表…</div>
      )}
      {error && (
        <div className="overlay error">
          <strong>图表初始化失败</strong>
          <span>{error}</span>
        </div>
      )}

      {pineOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setPineOpen(false)}
        >
          <div
            className="pine-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pine-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="pine-modal-head">
              <strong id="pine-title">添加 Pine 指标</strong>
              <button
                type="button"
                className="modal-close"
                aria-label="关闭"
                onClick={() => setPineOpen(false)}
              >
                ×
              </button>
            </div>
            <p className="pine-modal-hint">
              选择预设或粘贴 Pine Script 源码，添加到当前激活图表。Pine 引擎为
              AGPL-3.0，商用前请确认许可。
            </p>
            <div className="pine-presets">
              {PINE_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  className={`pine-preset${
                    pineSource === preset.source ? ' is-active' : ''
                  }`}
                  onClick={() => {
                    setPineSource(preset.source);
                    setPineError(null);
                  }}
                >
                  {preset.name}
                </button>
              ))}
            </div>
            <textarea
              value={pineSource}
              onChange={(event) => setPineSource(event.target.value)}
              spellCheck={false}
              aria-label="Pine Script 源码"
            />
            {pineError && <div className="pine-error">{pineError}</div>}
            <div className="pine-modal-actions">
              <button
                type="button"
                className="btn ghost"
                onClick={() => setPineOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={addPineIndicator}
              >
                添加到当前图表
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
