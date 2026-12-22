import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Compass,
  Maximize2,
  Move,
  Plus,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  SITE_PLAN_HEIGHT,
  SITE_PLAN_IMAGE,
  SITE_PLAN_WIDTH,
} from '../data/lots';
import type { ColorByMode, MergedLot } from '../types/implantacao';
import {
  buildCategoryColorMap,
  STATUS_VISUALS,
} from '../utils/visualStyles';
import {
  getShortUnitNumber,
  getUnitDisplayId,
  statusLabel,
} from '../utils/sheetsParser';
import {
  clampStageTranslate,
  clientPointToStagePercent,
  computePointerAngleDeg,
  normalizeAngleDeg,
  shortestAngleDeltaDeg,
} from '../utils/mapTransform';

interface SitePlanViewerProps {
  lots: MergedLot[];
  matchedIds: Set<string>;
  selectedId: string | null;
  colorBy: ColorByMode;
  hasSheetData: boolean;
  calibrationMode: boolean;
  addPinMode: boolean;
  imageUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
  imageAlt?: string;
  onSelectLot: (pinId: string) => void;
  onMovePin: (pinId: string, xPct: number, yPct: number) => void;
  onAddPin: (xPct: number, yPct: number) => void;
  onToggleAddPinMode: () => void;
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 5;

export function SitePlanViewer({
  lots,
  matchedIds,
  selectedId,
  colorBy,
  hasSheetData,
  calibrationMode,
  addPinMode,
  imageUrl = SITE_PLAN_IMAGE,
  imageWidth = SITE_PLAN_WIDTH,
  imageHeight = SITE_PLAN_HEIGHT,
  imageAlt = 'Implantação unificada das fases 1, 2 e 3',
  onSelectLot,
  onMovePin,
  onAddPin,
  onToggleAddPinMode,
}: SitePlanViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const [scale, setScale] = useState(1);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [isRotating, setIsRotating] = useState(false);
  const [mouseRotateMode, setMouseRotateMode] = useState(false);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });
  const [hoveredLot, setHoveredLot] = useState<{
    lot: MergedLot;
    clientX: number;
    clientY: number;
  } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const panStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, originX: 0, originY: 0, moved: false });

  const rotateStateRef = useRef<{
    active: boolean;
    centerX: number;
    centerY: number;
    lastAngle: number;
    moved: boolean;
  }>({ active: false, centerX: 0, centerY: 0, lastAngle: 0, moved: false });

  const dragPinRef = useRef<{ pinId: string } | null>(null);

  const phaseColorMap = buildCategoryColorMap(lots.map((l) => l.phase));
  const financingColorMap = buildCategoryColorMap(
    lots.map((l) => l.financing.trim()).filter(Boolean)
  );

  const clampTranslate = useCallback(
    (nx: number, ny: number, targetScale: number, targetRotation = rotationDeg) => {
      const container = containerRef.current;
      const stage = stageRef.current;
      if (!container || !stage) return { x: 0, y: 0 };
      return clampStageTranslate({
        nx,
        ny,
        containerWidth: container.clientWidth,
        containerHeight: container.clientHeight,
        stageWidth: stage.offsetWidth,
        stageHeight: stage.offsetHeight,
        scale: targetScale,
        rotationDeg: targetRotation,
      });
    },
    [rotationDeg]
  );

  const zoomBy = useCallback(
    (delta: number) => {
      setScale((prev) => {
        const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, +(prev + delta).toFixed(2)));
        setTranslate((t) => clampTranslate(t.x, t.y, next));
        return next;
      });
    },
    [clampTranslate]
  );

  const rotateBy = useCallback(
    (deltaDeg: number) => {
      setRotationDeg((prev) => {
        const next = prev + deltaDeg;
        setTranslate((t) => clampTranslate(t.x, t.y, scale, next));
        return next;
      });
    },
    [clampTranslate, scale]
  );

  const setSliderRotation = useCallback(
    (nextDeg: number) => {
      setRotationDeg(nextDeg);
      setTranslate((t) => clampTranslate(t.x, t.y, scale, nextDeg));
    },
    [clampTranslate, scale]
  );

  const resetView = useCallback(() => {
    setScale(1);
    setRotationDeg(0);
    setTranslate({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.shiftKey) {
        const step = e.deltaY < 0 ? -5 : 5;
        setRotationDeg((prev) => {
          const next = prev + step;
          setTranslate((t) => clampTranslate(t.x, t.y, scale, next));
          return next;
        });
        return;
      }
      const factor = e.deltaY < 0 ? 0.35 : -0.35;
      setScale((prev) => {
        const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, +(prev + factor).toFixed(2)));
        setTranslate((t) => clampTranslate(t.x, t.y, next));
        return next;
      });
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [clampTranslate, scale]);

  const projectClientToStage = useCallback(
    (clientX: number, clientY: number) => {
      const stage = stageRef.current;
      if (!stage) return { xPct: 50, yPct: 50 };
      const rect = stage.getBoundingClientRect();
      return clientPointToStagePercent({
        clientX,
        clientY,
        stageCenterX: rect.left + rect.width / 2,
        stageCenterY: rect.top + rect.height / 2,
        stageWidth: stage.offsetWidth,
        stageHeight: stage.offsetHeight,
        scale,
        rotationDeg,
      });
    },
    [scale, rotationDeg]
  );

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const isRightButton = e.button === 2;
    if (!isRightButton && (e.target as HTMLElement).closest('button[data-pin="true"]')) {
      return;
    }
    if (!isRightButton && calibrationMode && addPinMode && stageRef.current) {
      const { xPct, yPct } = projectClientToStage(e.clientX, e.clientY);
      onAddPin(xPct, yPct);
      return;
    }

    const wantsMouseRotate =
      isRightButton || (e.button === 0 && (mouseRotateMode || e.shiftKey));
    if (wantsMouseRotate && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const startAngle = computePointerAngleDeg(e.clientX, e.clientY, centerX, centerY);
      rotateStateRef.current = {
        active: true,
        centerX,
        centerY,
        lastAngle: startAngle,
        moved: false,
      };
      setIsRotating(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    panStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: translate.x,
      originY: translate.y,
      moved: false,
    };
    setIsPanning(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragPinRef.current && stageRef.current) {
      const { xPct, yPct } = projectClientToStage(e.clientX, e.clientY);
      onMovePin(dragPinRef.current.pinId, xPct, yPct);
      return;
    }

    if (rotateStateRef.current.active) {
      const { centerX, centerY, lastAngle } = rotateStateRef.current;
      const dx = e.clientX - centerX;
      const dy = e.clientY - centerY;
      if (dx * dx + dy * dy < 64) return;
      const currentAngle = computePointerAngleDeg(e.clientX, e.clientY, centerX, centerY);
      const delta = shortestAngleDeltaDeg(lastAngle, currentAngle);
      rotateStateRef.current.lastAngle = currentAngle;
      rotateStateRef.current.moved = true;
      setRotationDeg((prev) => {
        const next = prev + delta;
        setTranslate((t) => clampTranslate(t.x, t.y, scale, next));
        return next;
      });
      return;
    }

    if (!panStateRef.current.active) return;
    const dx = e.clientX - panStateRef.current.startX;
    const dy = e.clientY - panStateRef.current.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      panStateRef.current.moved = true;
    }
    setTranslate(
      clampTranslate(
        panStateRef.current.originX + dx,
        panStateRef.current.originY + dy,
        scale
      )
    );
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragPinRef.current) {
      dragPinRef.current = null;
      return;
    }
    if (rotateStateRef.current.active) {
      rotateStateRef.current.active = false;
      setIsRotating(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      return;
    }
    if (panStateRef.current.active) {
      panStateRef.current.active = false;
      setIsPanning(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const getPinColors = (lot: MergedLot) => {
    if (colorBy === 'fase') {
      const sw = phaseColorMap.get(lot.phase);
      if (sw) return { bg: sw.bg, border: sw.border, text: sw.text };
    }
    if (colorBy === 'financiamento' && hasSheetData) {
      const key = lot.financing.trim();
      if (!lot.unit || !key) {
        return {
          bg: STATUS_VISUALS.sem_vinculo.pinBg,
          border: STATUS_VISUALS.sem_vinculo.pinBorder,
          text: STATUS_VISUALS.sem_vinculo.pinText,
        };
      }
      const sw = financingColorMap.get(key);
      if (sw) return { bg: sw.bg, border: sw.border, text: sw.text };
    }
    const vis = STATUS_VISUALS[lot.status];
    return { bg: vis.pinBg, border: vis.pinBorder, text: vis.pinText };
  };

  const legendItems: Array<{
    label: string;
    color: string;
    count: number;
    dashed?: boolean;
  }> = (() => {
    if (colorBy === 'fase') {
      return Array.from(phaseColorMap.entries()).map(([label, sw]) => ({
        label,
        color: sw.bg,
        count: lots.filter((l) => l.phase === label).length,
        dashed: false,
      }));
    }
    if (colorBy === 'financiamento' && hasSheetData) {
      return Array.from(financingColorMap.entries()).map(([label, sw]) => ({
        label,
        color: sw.bg,
        count: lots.filter(
          (l) => l.unit && l.financing.trim() === label
        ).length,
        dashed: false,
      }));
    }
    const coreKeys = ['vendida', 'disponivel', 'bloqueada'] as const;
    const allKeys = ['vendida', 'disponivel', 'bloqueada', 'reservada', 'sem_vinculo'] as const;
    return allKeys
      .map((key) => ({
        key,
        label: STATUS_VISUALS[key].label,
        color: STATUS_VISUALS[key].dotColor,
        dashed: key === 'sem_vinculo',
        count: lots.filter((l) => l.status === key).length,
      }))
      .filter((item) => coreKeys.includes(item.key as (typeof coreKeys)[number]) || item.count > 0)
      .map(({ key: _key, ...rest }) => rest);
  })();

  return (
    <div className="flex flex-col h-full bg-white rounded-xl border border-slate-200 overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
          {legendItems.map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{
                  backgroundColor: item.dashed ? '#FFFFFF' : item.color,
                  border: item.dashed ? '1.5px dashed #64748B' : '1px solid rgba(15,23,42,0.2)',
                }}
                aria-hidden="true"
              />
              <span>{item.label}</span>
              <span className="font-mono tabular-nums text-slate-400">{item.count}</span>
            </span>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {calibrationMode && (
            <>
              <button
                type="button"
                onClick={onToggleAddPinMode}
                className={`inline-flex items-center gap-1 text-xs font-medium rounded-md px-2.5 py-1 border transition-colors cursor-pointer whitespace-nowrap ${
                  addPinMode
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                {addPinMode ? 'Clique no mapa para adicionar' : 'Adicionar pino'}
              </button>
              {!addPinMode && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1 mr-1 whitespace-nowrap">
                  <Move className="w-3.5 h-3.5" aria-hidden="true" />
                  Arraste para ajustar
                </span>
              )}
            </>
          )}

          {/* 360-degree rotation controls */}
          <div className="inline-flex items-center gap-1.5 pr-2 mr-1 border-r border-slate-200">
            <button
              type="button"
              onClick={() => rotateBy(-90)}
              aria-label="Girar 90° à esquerda"
              title="Girar 90° à esquerda"
              className="p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <input
              type="range"
              min={0}
              max={360}
              step={1}
              value={
                rotationDeg >= 0 && rotationDeg <= 360
                  ? rotationDeg
                  : normalizeAngleDeg(rotationDeg)
              }
              onPointerDown={() => setIsRotating(true)}
              onPointerUp={() => setIsRotating(false)}
              onPointerCancel={() => setIsRotating(false)}
              onBlur={() => setIsRotating(false)}
              onChange={(e) => setSliderRotation(Number(e.target.value))}
              aria-label="Girar implantação em graus (0° a 360°)"
              className="w-20 sm:w-24 accent-slate-900 cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setSliderRotation(0)}
              title="Clique para zerar a rotação"
              aria-label={`Rotação ${normalizeAngleDeg(rotationDeg)}°. Clique para zerar`}
              className="font-mono text-xs tabular-nums text-slate-600 hover:text-slate-900 w-9 text-right cursor-pointer"
            >
              {normalizeAngleDeg(rotationDeg)}°
            </button>
            <button
              type="button"
              onClick={() => rotateBy(90)}
              aria-label="Girar 90° à direita"
              title="Girar 90° à direita"
              className="p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMouseRotateMode((prev) => !prev)}
              aria-pressed={mouseRotateMode}
              title="Ativar giro 360° ao arrastar com o mouse (ou use botão direito / Shift + arraste)"
              className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                mouseRotateMode
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              Mouse 360°
            </button>
          </div>

          <span className="font-mono text-xs tabular-nums text-slate-500 w-11 text-right mr-1">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => zoomBy(-0.5)}
            disabled={scale <= MIN_SCALE}
            aria-label="Diminuir zoom"
            className="p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(0.5)}
            disabled={scale >= MAX_SCALE}
            aria-label="Aumentar zoom"
            className="p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={resetView}
            aria-label="Ajustar mapa à tela"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            Ajustar
          </button>
        </div>
      </div>

      {/* Pan/Zoom/Rotate Viewport */}
      <div
        ref={containerRef}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerLeave={handleStagePointerUp}
        className={`relative flex-1 min-h-[320px] lg:min-h-[420px] bg-slate-50/40 overflow-hidden select-none flex items-center justify-center ${
          calibrationMode
            ? 'cursor-crosshair'
            : isPanning || isRotating
            ? 'cursor-grabbing'
            : 'cursor-grab'
        }`}
      >
        <div
          ref={stageRef}
          data-testid="site-plan-stage"
          data-rotation={normalizeAngleDeg(rotationDeg)}
          className="relative max-w-full"
          style={{
            width: `min(100%, calc(58vh * ${imageWidth} / ${imageHeight}))`,
            aspectRatio: `${imageWidth} / ${imageHeight}`,
            transform: `translate3d(${translate.x}px, ${translate.y}px, 0) scale(${scale}) rotate(${rotationDeg}deg)`,
            transformOrigin: 'center center',
            transition:
              isPanning || dragPinRef.current || isRotating
                ? 'none'
                : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <img
            src={imageUrl}
            alt={imageAlt}
            draggable={false}
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain block pointer-events-none"
          />

          {/* Interactive Pin Layer */}
          <div className="absolute inset-0">
            {lots.map((lot) => {
              const isMatched = matchedIds.has(lot.pin.id);
              const isSelected = selectedId === lot.pin.id;
              const colors = getPinColors(lot);
              const pinLabel = getShortUnitNumber(lot);
              const displayId = getUnitDisplayId(lot);
              const pinWidthPct =
                lot.pin.size === 'md'
                  ? '1.85%'
                  : lot.pin.size === 'sm'
                  ? '1.65%'
                  : '1.4%';
              const isUnlinked =
                lot.status === 'sem_vinculo' && colorBy === 'disponibilidade';
              const isTransparentInFinancing =
                colorBy === 'financiamento' &&
                hasSheetData &&
                (lot.status === 'disponivel' || lot.status === 'bloqueada');
              const pinOpacity = isTransparentInFinancing
                ? isSelected
                  ? 0.9
                  : 0
                : isMatched
                ? 1
                : 0.16;

              return (
                <button
                  key={lot.pin.id}
                  type="button"
                  data-pin="true"
                  aria-label={`Unidade ${displayId}${
                    displayId !== lot.pin.id ? ` (${lot.pin.id})` : ''
                  } — ${statusLabel(lot.status)}${lot.phase ? ` — ${lot.phase}` : ''}`}
                  onPointerDown={(e) => {
                    if (calibrationMode) {
                      e.stopPropagation();
                      dragPinRef.current = { pinId: lot.pin.id };
                      onSelectLot(lot.pin.id);
                    }
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectLot(lot.pin.id);
                  }}
                  onMouseEnter={(e) => {
                    setHoveredLot({
                      lot,
                      clientX: e.clientX,
                      clientY: e.clientY,
                    });
                  }}
                  onMouseMove={(e) => {
                    setHoveredLot({
                      lot,
                      clientX: e.clientX,
                      clientY: e.clientY,
                    });
                  }}
                  onMouseLeave={() => setHoveredLot(null)}
                  style={{
                    left: `${lot.pin.xPct}%`,
                    top: `${lot.pin.yPct}%`,
                    width: pinWidthPct,
                    aspectRatio: '1 / 1',
                    backgroundColor: isTransparentInFinancing
                      ? isSelected
                        ? 'rgba(255,255,255,0.9)'
                        : 'transparent'
                      : isUnlinked
                      ? 'rgba(255,255,255,0.92)'
                      : colors.bg,
                    borderColor: isSelected
                      ? '#0F172A'
                      : isTransparentInFinancing
                      ? 'transparent'
                      : isUnlinked
                      ? '#A1A1AA'
                      : colors.border,
                    opacity: pinOpacity,
                    transform: isSelected
                      ? `translate(-50%, -50%) rotate(${-rotationDeg}deg) scale(1.45)`
                      : `translate(-50%, -50%) rotate(${-rotationDeg}deg)`,
                    transition: isRotating
                      ? 'opacity 150ms'
                      : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1), opacity 150ms',
                    zIndex: isSelected ? 30 : isTransparentInFinancing ? 2 : isMatched ? 10 : 1,
                  }}
                  className={`absolute rounded-full border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 cursor-pointer flex items-center justify-center overflow-hidden p-0 ${
                    isTransparentInFinancing && !isSelected ? 'shadow-none' : 'shadow-xs'
                  } ${
                    isSelected ? 'ring-2 ring-white ring-offset-1 ring-offset-slate-900' : ''
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="w-full h-full block pointer-events-none select-none"
                    aria-hidden="true"
                  >
                    <text
                      x="12"
                      y="12.8"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill={
                        isTransparentInFinancing && !isSelected
                          ? 'transparent'
                          : isUnlinked || isTransparentInFinancing
                          ? '#0F172A'
                          : colors.text
                      }
                      fontSize={pinLabel.length >= 3 ? '10.5' : '12.5'}
                      fontWeight="700"
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    >
                      {pinLabel}
                    </text>
                  </svg>
                </button>
              );
            })}
          </div>
        </div>

        {/* Hover Tooltip (viewport-anchored) */}
        {hoveredLot && (
          <div
            role="tooltip"
            className="fixed z-50 pointer-events-none rounded-lg border border-slate-200 bg-white/95 backdrop-blur-sm shadow-lg px-3 py-2 text-xs text-slate-800 max-w-[240px]"
            style={{
              left: Math.min(window.innerWidth - 260, hoveredLot.clientX + 14),
              top: Math.max(12, hoveredLot.clientY - 12),
            }}
          >
            <div className="flex items-center justify-between gap-3 mb-1">
              <div className="min-w-0">
                <span className="font-display font-semibold text-slate-900 font-mono">
                  {/^\d+$/.test(getUnitDisplayId(hoveredLot.lot))
                    ? `Unidade ${getUnitDisplayId(hoveredLot.lot)}`
                    : getUnitDisplayId(hoveredLot.lot)}
                </span>
                {getUnitDisplayId(hoveredLot.lot) !== hoveredLot.lot.pin.id && (
                  <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                    ({hoveredLot.lot.pin.id})
                  </span>
                )}
              </div>
              <span
                className="font-medium shrink-0"
                style={{ color: STATUS_VISUALS[hoveredLot.lot.status].textColor }}
              >
                {hoveredLot.lot.unit?.statusRaw || statusLabel(hoveredLot.lot.status)}
              </span>
            </div>
            <div className="space-y-0.5 text-[11px] text-slate-600">
              <div className="flex justify-between gap-3">
                <span>Fase</span>
                <span className="font-medium text-slate-900">{hoveredLot.lot.phase || '—'}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span>Financiamento</span>
                <span className="font-medium text-slate-900 truncate max-w-[130px]">
                  {hoveredLot.lot.financing || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span>Entrega prevista</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {hoveredLot.lot.deliveryDateDisplay}
                </span>
              </div>
              {Object.entries(hoveredLot.lot.unit?.extras ?? {})
                .slice(0, 4)
                .map(([key, value]) => (
                  <div key={key} className="flex justify-between gap-3">
                    <span className="truncate max-w-[95px]">{key}</span>
                    <span className="font-medium text-slate-900 truncate max-w-[130px]">
                      {value}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>

      <div className="px-4 py-2 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>Arraste para mover, segure o botão direito (ou Mouse 360° / Shift + arraste) para girar e use a roda para ampliar.</span>
        <span className="font-mono tabular-nums">
          {matchedIds.size} de {lots.length} unidades visíveis
        </span>
      </div>
    </div>
  );
}
