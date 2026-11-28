import {
  computeAnchor,
  type AnchorMode,
  type CountSummary,
  type EntryDirection,
  type Point,
  type TrackDetection,
} from '../counter/lineCounter';
import type { SimAgent } from './pedestrianSim';

export interface RenderFrameOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  agents: SimAgent[];
  detections: TrackDetection[];
  lineStart: Point;
  lineEnd: Point;
  entryDirection: EntryDirection;
  anchorMode: AnchorMode;
  summary: CountSummary;
  fps: number;
  avgConfidence: number;
  flashEvent: 'entry' | 'exit' | null;
}

function getDirectionVector(entryDirection: EntryDirection, length = 34): Point {
  switch (entryDirection) {
    case 'top_to_bottom':
      return [0, length];
    case 'bottom_to_top':
      return [0, -length];
    case 'left_to_right':
      return [length, 0];
    case 'right_to_left':
      return [-length, 0];
  }
}

export function renderAnnotatedScene({
  ctx,
  width,
  height,
  agents,
  detections,
  lineStart,
  lineEnd,
  entryDirection,
  anchorMode,
  summary,
  fps,
  avgConfidence,
  flashEvent,
}: RenderFrameOptions): void {
  // 1. Corridor floor & architectural backdrop
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(0, 0, width, height);

  // Subtle floor grid tiles
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  const tileSize = 48;
  for (let gx = 0; gx <= width; gx += tileSize) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  for (let gy = 0; gy <= height; gy += tileSize) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }

  // Subtle side walls / doorway frame markers
  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(0, 0, 14, height);
  ctx.fillRect(width - 14, 0, 14, height);

  // 2. Pedestrian silhouettes (sorted by foot Y for natural depth overlap)
  const sortedAgents = [...agents].sort((a, b) => a.y - b.y);
  for (const agent of sortedAgents) {
    const stride = Math.sin(agent.stridePhase) * 5;
    const footY = agent.y;
    const bodyTop = footY - agent.height;
    const headRadius = agent.width * 0.24;
    const centerX = agent.x;

    // Ground shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.beginPath();
    ctx.ellipse(centerX, footY - 2, agent.width * 0.36, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Legs
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(centerX - 6, footY - agent.height * 0.36);
    ctx.lineTo(centerX - 7 - stride * 0.5, footY - 3);
    ctx.moveTo(centerX + 6, footY - agent.height * 0.36);
    ctx.lineTo(centerX + 7 + stride * 0.5, footY - 3);
    ctx.stroke();

    // Torso / jacket
    ctx.fillStyle = agent.coatColor;
    ctx.beginPath();
    ctx.roundRect(
      centerX - agent.width * 0.32,
      bodyTop + headRadius * 2.1,
      agent.width * 0.64,
      agent.height * 0.46,
      7,
    );
    ctx.fill();

    // Head
    ctx.fillStyle = '#E2A87C';
    ctx.beginPath();
    ctx.arc(centerX, bodyTop + headRadius + 3, headRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Virtual Counting Line & IN Directional Arrow
  const lineColor =
    flashEvent === 'entry'
      ? '#16A34A'
      : flashEvent === 'exit'
        ? '#DC2626'
        : '#2563EB';

  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(lineStart[0], lineStart[1]);
  ctx.lineTo(lineEnd[0], lineEnd[1]);
  ctx.stroke();

  // Line endpoints
  ctx.fillStyle = lineColor;
  for (const pt of [lineStart, lineEnd]) {
    ctx.beginPath();
    ctx.arc(pt[0], pt[1], 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Directional IN arrow at midpoint
  const midX = (lineStart[0] + lineEnd[0]) / 2;
  const midY = (lineStart[1] + lineEnd[1]) / 2;
  const [dx, dy] = getDirectionVector(entryDirection, 36);
  const ax1 = midX - dx / 2;
  const ay1 = midY - dy / 2;
  const ax2 = midX + dx / 2;
  const ay2 = midY + dy / 2;

  ctx.strokeStyle = '#D97706';
  ctx.fillStyle = '#D97706';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(ax1, ay1);
  ctx.lineTo(ax2, ay2);
  ctx.stroke();

  const angle = Math.atan2(dy, dx);
  const headLen = 9;
  ctx.beginPath();
  ctx.moveTo(ax2, ay2);
  ctx.lineTo(
    ax2 - headLen * Math.cos(angle - Math.PI / 6),
    ay2 - headLen * Math.sin(angle - Math.PI / 6),
  );
  ctx.lineTo(
    ax2 - headLen * Math.cos(angle + Math.PI / 6),
    ay2 - headLen * Math.sin(angle + Math.PI / 6),
  );
  ctx.closePath();
  ctx.fill();

  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.fillStyle = '#B45309';
  ctx.fillText('IN', ax2 + 8, ay2 + 4);

  // 4. Bounding Boxes, Tracking IDs & Anchor Dots
  for (const det of detections) {
    const [x1, y1, x2, y2] = det.bbox;
    const boxW = x2 - x1;
    const boxH = y2 - y1;

    ctx.strokeStyle = '#16A34A';
    ctx.lineWidth = 2;
    ctx.strokeRect(x1, y1, boxW, boxH);

    // Anchor dot (bottom-center or center)
    const [ax, ay] = computeAnchor(det.bbox, anchorMode);
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(ax, ay, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Label tag matching OpenCV output: ID N (0.91)
    const label = `ID ${det.trackId} (${det.confidence.toFixed(2)})`;
    ctx.font = '600 11px "JetBrains Mono", monospace';
    const textWidth = ctx.measureText(label).width;
    const tagY = Math.max(20, y1);
    ctx.fillStyle = '#16A34A';
    ctx.fillRect(x1, tagY - 19, textWidth + 10, 19);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(label, x1 + 5, tagY - 5);
  }

  // 5. Compact Top-Left HUD Overlay
  const hudText = `IN: ${summary.entered}  |  OUT: ${summary.exited}  |  OCCUPANCY: ${summary.occupancy}  |  FPS: ${fps.toFixed(1)}  |  CONF: ${avgConfidence.toFixed(2)}`;
  ctx.font = '500 12px "JetBrains Mono", monospace';
  const hudWidth = Math.min(width - 20, ctx.measureText(hudText).width + 20);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.beginPath();
  ctx.roundRect(10, 10, hudWidth, 28, 6);
  ctx.fill();
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(hudText, 20, 28);
}
