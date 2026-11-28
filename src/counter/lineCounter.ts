/**
 * Pure TypeScript port of smart-people-counter/counter.py.
 * Evaluates tracked person bounding boxes against a configurable virtual counting line.
 */

export type Point = [number, number];
export type BBox = [number, number, number, number]; // [x1, y1, x2, y2]
export type AnchorMode = 'bottom_center' | 'center';
export type LineOrientation = 'horizontal' | 'vertical' | 'custom';
export type EntryDirection =
  | 'top_to_bottom'
  | 'bottom_to_top'
  | 'left_to_right'
  | 'right_to_left';
export type DirectionLabel = 'entry' | 'exit';

export interface TrackDetection {
  trackId: number;
  bbox: BBox;
  confidence: number;
}

export interface CountingEvent {
  frameIndex: number;
  trackId: number;
  direction: DirectionLabel;
  anchor: Point;
}

interface TrackState {
  lastAnchor: Point;
  lastSide: number; // -1, 0, or +1
  lastSeenFrame: number;
  lastCountedFrame: number;
  lastCountedDirection: DirectionLabel | null;
}

export interface CountSummary {
  entered: number;
  exited: number;
  occupancy: number;
  activeTracks: number;
  newEvents: CountingEvent[];
}

export interface LineCounterOptions {
  lineStart: Point;
  lineEnd: Point;
  entryTransition?: [number, number];
  anchorMode?: AnchorMode;
  cooldownFrames?: number;
  maxLostFrames?: number;
  deadbandPx?: number;
  segmentMargin?: number;
}

export function computeAnchor(bbox: BBox, mode: AnchorMode = 'bottom_center'): Point {
  const [x1, y1, x2, y2] = bbox;
  const cx = (x1 + x2) / 2;
  if (mode === 'center') {
    return [cx, (y1 + y2) / 2];
  }
  return [cx, y2];
}

export function resolveEntrySides(entryDirection: EntryDirection): [number, number] {
  const mapping: Record<EntryDirection, [number, number]> = {
    top_to_bottom: [-1, 1],
    bottom_to_top: [1, -1],
    left_to_right: [1, -1],
    right_to_left: [-1, 1],
  };
  return mapping[entryDirection];
}

export class LineCounter {
  public lineStart: Point;
  public lineEnd: Point;
  public entryTransition: [number, number];
  public exitTransition: [number, number];
  public anchorMode: AnchorMode;
  public cooldownFrames: number;
  public maxLostFrames: number;
  public deadbandPx: number;
  public segmentMargin: number;

  public entered = 0;
  public exited = 0;
  public occupancy = 0;
  public events: CountingEvent[] = [];

  private frameIndex = 0;
  private tracks = new Map<number, TrackState>();

  constructor(options: LineCounterOptions) {
    const [sx, sy] = options.lineStart;
    const [ex, ey] = options.lineEnd;
    if (sx === ex && sy === ey) {
      throw new Error('lineStart and lineEnd must be distinct points.');
    }
    this.lineStart = [sx, sy];
    this.lineEnd = [ex, ey];
    this.entryTransition = options.entryTransition ?? [-1, 1];
    this.exitTransition = [this.entryTransition[1], this.entryTransition[0]];
    this.anchorMode = options.anchorMode ?? 'bottom_center';
    this.cooldownFrames = options.cooldownFrames ?? 15;
    this.maxLostFrames = options.maxLostFrames ?? 30;
    this.deadbandPx = options.deadbandPx ?? 0.5;
    this.segmentMargin = options.segmentMargin ?? 0.05;
  }

  public updateLine(
    lineStart: Point,
    lineEnd: Point,
    entryTransition?: [number, number],
  ): void {
    if (lineStart[0] === lineEnd[0] && lineStart[1] === lineEnd[1]) {
      return;
    }
    this.lineStart = [lineStart[0], lineStart[1]];
    this.lineEnd = [lineEnd[0], lineEnd[1]];
    if (entryTransition) {
      this.entryTransition = entryTransition;
      this.exitTransition = [entryTransition[1], entryTransition[0]];
    }
    for (const state of this.tracks.values()) {
      state.lastSide = this.pointSide(state.lastAnchor);
    }
  }

  public reset(): void {
    this.entered = 0;
    this.exited = 0;
    this.occupancy = 0;
    this.frameIndex = 0;
    this.tracks.clear();
    this.events = [];
  }

  private pointSide(point: Point): number {
    const [x1, y1] = this.lineStart;
    const [x2, y2] = this.lineEnd;
    const [px, py] = point;

    const cross = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
    const length = Math.hypot(x2 - x1, y2 - y1);
    if (length === 0) {
      return 0;
    }
    const perpDistance = Math.abs(cross) / length;
    if (perpDistance <= this.deadbandPx) {
      return 0;
    }
    return cross > 0 ? 1 : -1;
  }

  private crossesSegment(pPrev: Point, pCurr: Point): boolean {
    const [x1, y1] = this.lineStart;
    const [x2, y2] = this.lineEnd;
    const [x3, y3] = pPrev;
    const [x4, y4] = pCurr;

    const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
    if (Math.abs(denom) < 1e-9) {
      return false;
    }
    const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
    return t >= -this.segmentMargin && t <= 1 + this.segmentMargin;
  }

  public update(detections: TrackDetection[], frameIndex?: number): CountSummary {
    const currentFrame = frameIndex ?? ++this.frameIndex;
    if (frameIndex !== undefined) {
      this.frameIndex = frameIndex;
    }

    const newEvents: CountingEvent[] = [];

    for (const det of detections) {
      const anchor = computeAnchor(det.bbox, this.anchorMode);
      const currSide = this.pointSide(anchor);
      const state = this.tracks.get(det.trackId);

      if (!state) {
        this.tracks.set(det.trackId, {
          lastAnchor: anchor,
          lastSide: currSide,
          lastSeenFrame: currentFrame,
          lastCountedFrame: -10_000,
          lastCountedDirection: null,
        });
        continue;
      }

      const prevAnchor = state.lastAnchor;
      const prevSide = state.lastSide;

      if (
        prevSide !== 0 &&
        currSide !== 0 &&
        prevSide !== currSide &&
        this.crossesSegment(prevAnchor, anchor)
      ) {
        const framesSinceCount = currentFrame - state.lastCountedFrame;
        if (framesSinceCount >= this.cooldownFrames) {
          if (
            prevSide === this.entryTransition[0] &&
            currSide === this.entryTransition[1]
          ) {
            this.entered += 1;
            this.occupancy += 1;
            const event: CountingEvent = {
              frameIndex: currentFrame,
              trackId: det.trackId,
              direction: 'entry',
              anchor,
            };
            newEvents.push(event);
            this.events.push(event);
            state.lastCountedFrame = currentFrame;
            state.lastCountedDirection = 'entry';
          } else if (
            prevSide === this.exitTransition[0] &&
            currSide === this.exitTransition[1]
          ) {
            this.exited += 1;
            this.occupancy = Math.max(0, this.occupancy - 1);
            const event: CountingEvent = {
              frameIndex: currentFrame,
              trackId: det.trackId,
              direction: 'exit',
              anchor,
            };
            newEvents.push(event);
            this.events.push(event);
            state.lastCountedFrame = currentFrame;
            state.lastCountedDirection = 'exit';
          }
        }
      }

      state.lastAnchor = anchor;
      state.lastSeenFrame = currentFrame;
      if (currSide !== 0) {
        state.lastSide = currSide;
      }
    }

    for (const [trackId, state] of this.tracks.entries()) {
      if (currentFrame - state.lastSeenFrame > this.maxLostFrames) {
        this.tracks.delete(trackId);
      }
    }

    return {
      entered: this.entered,
      exited: this.exited,
      occupancy: this.occupancy,
      activeTracks: detections.length,
      newEvents,
    };
  }
}
