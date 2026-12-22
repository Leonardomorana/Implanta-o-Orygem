export interface StagePointInput {
  clientX: number;
  clientY: number;
  stageCenterX: number;
  stageCenterY: number;
  stageWidth: number;
  stageHeight: number;
  scale: number;
  rotationDeg: number;
}

export function normalizeAngleDeg(deg: number): number {
  const mod = ((deg % 360) + 360) % 360;
  return mod === 0 ? 0 : Math.round(mod);
}

export function computePointerAngleDeg(
  clientX: number,
  clientY: number,
  centerX: number,
  centerY: number
): number {
  return (Math.atan2(clientY - centerY, clientX - centerX) * 180) / Math.PI;
}

export function shortestAngleDeltaDeg(fromDeg: number, toDeg: number): number {
  let delta = ((toDeg - fromDeg + 180) % 360 + 360) % 360 - 180;
  if (delta <= -180) delta += 360;
  return delta;
}

export function computeRotatedBounds(
  width: number,
  height: number,
  rotationDeg: number
): { width: number; height: number } {
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  return {
    width: width * cos + height * sin,
    height: width * sin + height * cos,
  };
}

export function clampStageTranslate(params: {
  nx: number;
  ny: number;
  containerWidth: number;
  containerHeight: number;
  stageWidth: number;
  stageHeight: number;
  scale: number;
  rotationDeg: number;
}): { x: number; y: number } {
  const {
    nx,
    ny,
    containerWidth,
    containerHeight,
    stageWidth,
    stageHeight,
    scale,
    rotationDeg,
  } = params;

  const scaledW = stageWidth * scale;
  const scaledH = stageHeight * scale;
  const rotated = computeRotatedBounds(scaledW, scaledH, rotationDeg);

  if (scale <= 1 && rotated.width <= containerWidth && rotated.height <= containerHeight) {
    return { x: 0, y: 0 };
  }

  const extraMargin = scale > 1 ? 120 : 40;
  const maxX = Math.max(0, (rotated.width - containerWidth) / 2) + (scale > 1 || rotated.width > containerWidth ? extraMargin : 0);
  const maxY = Math.max(0, (rotated.height - containerHeight) / 2) + (scale > 1 || rotated.height > containerHeight ? extraMargin : 0);

  return {
    x: Math.max(-maxX, Math.min(maxX, nx)),
    y: Math.max(-maxY, Math.min(maxY, ny)),
  };
}

export function clientPointToStagePercent(input: StagePointInput): {
  xPct: number;
  yPct: number;
} {
  const {
    clientX,
    clientY,
    stageCenterX,
    stageCenterY,
    stageWidth,
    stageHeight,
    scale,
    rotationDeg,
  } = input;

  if (stageWidth <= 0 || stageHeight <= 0 || scale <= 0) {
    return { xPct: 50, yPct: 50 };
  }

  const dx = clientX - stageCenterX;
  const dy = clientY - stageCenterY;
  const rad = (-rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const localX = dx * cos - dy * sin;
  const localY = dx * sin + dy * cos;

  const scaledW = stageWidth * scale;
  const scaledH = stageHeight * scale;

  const rawX = ((localX + scaledW / 2) / scaledW) * 100;
  const rawY = ((localY + scaledH / 2) / scaledH) * 100;

  return {
    xPct: +Math.max(0, Math.min(100, rawX)).toFixed(2),
    yPct: +Math.max(0, Math.min(100, rawY)).toFixed(2),
  };
}
