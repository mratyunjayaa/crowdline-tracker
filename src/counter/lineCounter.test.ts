import test from 'node:test';
import assert from 'node:assert/strict';
import { LineCounter, resolveEntrySides, type BBox } from './lineCounter';

function boxFromFoot(cx: number, footY: number, w = 40, h = 100): BBox {
  return [cx - w / 2, footY - h, cx + w / 2, footY];
}

test('entry counting increments entered and occupancy', () => {
  const counter = new LineCounter({
    lineStart: [0, 200],
    lineEnd: [600, 200],
    entryTransition: resolveEntrySides('top_to_bottom'),
  });

  counter.update([{ trackId: 1, bbox: boxFromFoot(300, 170), confidence: 0.9 }], 1);
  const summary = counter.update(
    [{ trackId: 1, bbox: boxFromFoot(300, 230), confidence: 0.9 }],
    2,
  );

  assert.equal(summary.entered, 1);
  assert.equal(summary.exited, 0);
  assert.equal(summary.occupancy, 1);
});

test('exit counting increments exited and decrements occupancy safely', () => {
  const counter = new LineCounter({
    lineStart: [0, 200],
    lineEnd: [600, 200],
    entryTransition: resolveEntrySides('top_to_bottom'),
  });

  counter.update([{ trackId: 1, bbox: boxFromFoot(200, 160), confidence: 0.9 }], 1);
  counter.update([{ trackId: 1, bbox: boxFromFoot(200, 240), confidence: 0.9 }], 2);
  counter.update([{ trackId: 2, bbox: boxFromFoot(400, 240), confidence: 0.9 }], 3);
  const summary = counter.update(
    [{ trackId: 2, bbox: boxFromFoot(400, 160), confidence: 0.9 }],
    4,
  );

  assert.equal(summary.entered, 1);
  assert.equal(summary.exited, 1);
  assert.equal(summary.occupancy, 0);
});

test('no counting when person stays on one side or outside doorway segment', () => {
  const counter = new LineCounter({
    lineStart: [200, 200],
    lineEnd: [400, 200],
    entryTransition: resolveEntrySides('top_to_bottom'),
  });

  counter.update([{ trackId: 1, bbox: boxFromFoot(300, 150), confidence: 0.9 }], 1);
  counter.update([{ trackId: 1, bbox: boxFromFoot(300, 190), confidence: 0.9 }], 2);
  // Outside horizontal span (x = 520)
  counter.update([{ trackId: 2, bbox: boxFromFoot(520, 160), confidence: 0.9 }], 3);
  const summary = counter.update(
    [{ trackId: 2, bbox: boxFromFoot(520, 240), confidence: 0.9 }],
    4,
  );

  assert.equal(summary.entered, 0);
  assert.equal(summary.exited, 0);
});

test('cooldown prevents duplicate counting on line jitter and occupancy never negative', () => {
  const counter = new LineCounter({
    lineStart: [0, 200],
    lineEnd: [600, 200],
    entryTransition: resolveEntrySides('top_to_bottom'),
    cooldownFrames: 10,
  });

  // Early exit clamps occupancy at 0
  counter.update([{ trackId: 9, bbox: boxFromFoot(200, 240), confidence: 0.9 }], 1);
  counter.update([{ trackId: 9, bbox: boxFromFoot(200, 160), confidence: 0.9 }], 2);
  assert.equal(counter.exited, 1);
  assert.equal(counter.occupancy, 0);

  // Jitter across line within cooldown
  counter.update([{ trackId: 3, bbox: boxFromFoot(300, 180), confidence: 0.9 }], 3);
  counter.update([{ trackId: 3, bbox: boxFromFoot(300, 220), confidence: 0.9 }], 4);
  counter.update([{ trackId: 3, bbox: boxFromFoot(300, 190), confidence: 0.9 }], 5);
  counter.update([{ trackId: 3, bbox: boxFromFoot(300, 220), confidence: 0.9 }], 6);

  assert.equal(counter.entered, 1);
  assert.equal(counter.exited, 1);
  assert.equal(counter.occupancy, 1);
});
