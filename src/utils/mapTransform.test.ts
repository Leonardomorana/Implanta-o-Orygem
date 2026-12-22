import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampStageTranslate,
  clientPointToStagePercent,
  computePointerAngleDeg,
  computeRotatedBounds,
  normalizeAngleDeg,
  shortestAngleDeltaDeg,
} from './mapTransform';

test('normalizeAngleDeg wraps negative and >=360 angles into 0..359', () => {
  assert.equal(normalizeAngleDeg(0), 0);
  assert.equal(normalizeAngleDeg(360), 0);
  assert.equal(normalizeAngleDeg(-90), 270);
  assert.equal(normalizeAngleDeg(450), 90);
  assert.equal(normalizeAngleDeg(-360), 0);
  assert.equal(normalizeAngleDeg(180), 180);
});

test('computePointerAngleDeg and shortestAngleDeltaDeg handle full 360 wraparound', () => {
  assert.equal(computePointerAngleDeg(110, 100, 100, 100), 0);
  assert.equal(computePointerAngleDeg(100, 110, 100, 100), 90);
  assert.equal(computePointerAngleDeg(90, 100, 100, 100), 180);
  assert.equal(computePointerAngleDeg(100, 90, 100, 100), -90);

  // Crossing the +180 / -180 branch cut smoothly
  assert.equal(shortestAngleDeltaDeg(170, -170), 20);
  assert.equal(shortestAngleDeltaDeg(-170, 170), -20);
  assert.equal(shortestAngleDeltaDeg(10, 35), 25);
});

test('computeRotatedBounds swaps width and height at 90deg and expands at 45deg', () => {
  const b90 = computeRotatedBounds(400, 600, 90);
  assert.ok(Math.abs(b90.width - 600) < 0.01);
  assert.ok(Math.abs(b90.height - 400) < 0.01);

  const b45 = computeRotatedBounds(100, 100, 45);
  assert.ok(Math.abs(b45.width - Math.SQRT2 * 100) < 0.01);
  assert.ok(Math.abs(b45.height - Math.SQRT2 * 100) < 0.01);
});

test('clientPointToStagePercent maps rotated pointer back to exact stage percentages', () => {
  // At 0 deg: top-left corner of 400x200 stage centered at (500, 300) is (300, 200) -> (0%, 0%)
  const p0 = clientPointToStagePercent({
    clientX: 300,
    clientY: 200,
    stageCenterX: 500,
    stageCenterY: 300,
    stageWidth: 400,
    stageHeight: 200,
    scale: 1,
    rotationDeg: 0,
  });
  assert.deepEqual(p0, { xPct: 0, yPct: 0 });

  // At 90 deg clockwise: local top-left (x=-200, y=-100) rotates to (dx=+100, dy=-200) -> (600, 100)
  const p90 = clientPointToStagePercent({
    clientX: 600,
    clientY: 100,
    stageCenterX: 500,
    stageCenterY: 300,
    stageWidth: 400,
    stageHeight: 200,
    scale: 1,
    rotationDeg: 90,
  });
  assert.deepEqual(p90, { xPct: 0, yPct: 0 });

  // At 180 deg with scale 2: local (75%, 25%) => localX=+100*2=+200, localY=-50*2=-100
  // rotated 180 => dx=-200, dy=+100 => client (300, 400)
  const p180 = clientPointToStagePercent({
    clientX: 300,
    clientY: 400,
    stageCenterX: 500,
    stageCenterY: 300,
    stageWidth: 400,
    stageHeight: 200,
    scale: 2,
    rotationDeg: 180,
  });
  assert.deepEqual(p180, { xPct: 75, yPct: 25 });
});

test('clampStageTranslate allows panning when rotated map exceeds container even at 1x', () => {
  const unrotated = clampStageTranslate({
    nx: 50,
    ny: 50,
    containerWidth: 800,
    containerHeight: 520,
    stageWidth: 500,
    stageHeight: 520,
    scale: 1,
    rotationDeg: 0,
  });
  assert.deepEqual(unrotated, { x: 0, y: 0 });

  const rotated45 = clampStageTranslate({
    nx: 50,
    ny: 80,
    containerWidth: 800,
    containerHeight: 520,
    stageWidth: 500,
    stageHeight: 520,
    scale: 1,
    rotationDeg: 45,
  });
  assert.equal(rotated45.x, 0);
  assert.equal(rotated45.y, 80);
});
