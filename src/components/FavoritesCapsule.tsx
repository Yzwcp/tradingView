import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  drawingTypes,
  type DrawingTypeKey,
  type Vela,
} from '@luxalgo/vela';
import type { VelaWorkspace } from '@luxalgo/vela/workspace';

interface FavoritesCapsuleProps {
  workspaceRef: { current: VelaWorkspace | null };
  activeCellId: string;
  ready: boolean;
}

const POSITION_KEY = 'viewk-favorites-capsule-pos-v1';
const SEED_KEY = 'viewk-favorites-seeded-v1';

const TYPE_LABELS: Partial<Record<DrawingTypeKey, string>> = {
  trendline: '趋势线',
  hline: '水平线',
  box: '矩形',
  ray: '射线',
  hray: '水平射线',
  vline: '垂直线',
  text: '文字',
  callout: '标注',
  fibRetracement: '斐波那契回调',
  parallelchannel: '平行通道',
};

interface Position {
  x: number;
  y: number;
}

function loadPosition(): Position {
  try {
    const raw = window.localStorage.getItem(POSITION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Position>;
      if (Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
        return { x: parsed.x as number, y: parsed.y as number };
      }
    }
  } catch {
    // Fall through to the default position.
  }
  return { x: 72, y: 210 };
}

export function FavoritesCapsule({
  workspaceRef,
  activeCellId,
  ready,
}: FavoritesCapsuleProps) {
  const capsuleRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<Vela | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const [favorites, setFavorites] = useState<DrawingTypeKey[]>([]);
  const [activeTool, setActiveTool] = useState<DrawingTypeKey | null>(null);
  const [position, setPosition] = useState<Position>(loadPosition);
  const [dragging, setDragging] = useState(false);

  const metaByType = useMemo(() => {
    const map = new Map<
      DrawingTypeKey,
      ReturnType<typeof drawingTypes>[number]
    >();
    for (const meta of drawingTypes()) map.set(meta.type, meta);
    return map;
  }, []);

  useEffect(() => {
    if (!ready) return;
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const cell = workspace.cell(activeCellId) ?? workspace.cells()[0];
    const chart = cell?.chart;
    if (!chart) return;

    chartRef.current = chart;
    const syncFavorites = () => {
      setFavorites([...chart.drawings.favorites()]);
    };
    const syncTool = ({ type }: { type: DrawingTypeKey | null }) => {
      setActiveTool(type);
    };

    syncFavorites();
    setActiveTool(chart.drawings.getTool());

    const offFavorites = chart.on('drawing:favorites', syncFavorites);
    const offTool = chart.on('drawing:tool', syncTool);

    try {
      if (
        !window.localStorage.getItem(SEED_KEY) &&
        chart.drawings.favorites().length === 0
      ) {
        chart.drawings.setFavorites(['box', 'hline', 'trendline']);
        window.localStorage.setItem(SEED_KEY, '1');
        syncFavorites();
      }
    } catch {
      // Favorites still work without seeding.
    }

    return () => {
      offFavorites();
      offTool();
      chartRef.current = null;
    };
  }, [activeCellId, ready, workspaceRef]);

  useEffect(() => {
    try {
      window.localStorage.setItem(POSITION_KEY, JSON.stringify(position));
    } catch {
      // Position persistence is best-effort.
    }
  }, [position]);

  const startDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const shell = capsuleRef.current?.parentElement;
    const rect = shell?.getBoundingClientRect();
    if (!rect) return;
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left - position.x,
      offsetY: event.clientY - rect.top - position.y,
    };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (!dragRef.current) return;
    const shell = capsuleRef.current?.parentElement;
    const rect = shell?.getBoundingClientRect();
    if (!rect) return;
    const width = capsuleRef.current?.offsetWidth ?? 160;
    const height = capsuleRef.current?.offsetHeight ?? 40;
    const x = event.clientX - rect.left - dragRef.current.offsetX;
    const y = event.clientY - rect.top - dragRef.current.offsetY;
    setPosition({
      x: Math.max(0, Math.min(rect.width - width, x)),
      y: Math.max(0, Math.min(rect.height - height, y)),
    });
  };

  const endDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // The pointer may already be released.
    }
  };

  const toggleTool = (type: DrawingTypeKey) => {
    const chart = chartRef.current;
    if (!chart) return;
    const next = chart.drawings.getTool() === type ? null : type;
    chart.drawings.setTool(next);
    setActiveTool(next);
  };

  if (favorites.length === 0) return null;

  return (
    <div
      ref={capsuleRef}
      className={`favorites-capsule${dragging ? ' is-dragging' : ''}`}
      style={{ left: position.x, top: position.y }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <span
        className="favorites-grip"
        title="拖动收藏栏"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {Array.from({ length: 6 }, (_, index) => (
          <i key={index} />
        ))}
      </span>
      {favorites.map((type) => {
        const meta = metaByType.get(type);
        const label = TYPE_LABELS[type] ?? type;
        return (
          <button
            key={type}
            type="button"
            className={`favorites-tool${activeTool === type ? ' is-active' : ''}`}
            title={label}
            aria-label={label}
            onClick={() => toggleTool(type)}
          >
            {meta?.icon ? (
              <span
                className="favorites-icon"
                dangerouslySetInnerHTML={{ __html: meta.icon }}
              />
            ) : (
              <span className="favorites-fallback">{label.slice(0, 1)}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
