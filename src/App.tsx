import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LineCounter,
  resolveEntrySides,
  type AnchorMode,
  type EntryDirection,
  type LineOrientation,
  type Point,
} from './counter/lineCounter';
import {
  AnalyticsPanel,
  type CrossingLogEntry,
  type HistorySample,
} from './components/AnalyticsPanel';
import { SidebarControls } from './components/SidebarControls';
import { renderAnnotatedScene } from './demo/canvasRenderer';
import {
  PedestrianSimulator,
  type AgentBehavior,
  type DemoScenario,
} from './demo/pedestrianSim';

const CANVAS_WIDTH = 720;
const CANVAS_HEIGHT = 440;

function computeLineSegment(
  orientation: LineOrientation,
  linePosPct: number,
  spanStartPct: number,
  spanEndPct: number,
): [Point, Point] {
  const s = spanStartPct / 100;
  const e = spanEndPct / 100;
  const p = linePosPct / 100;

  if (orientation === 'vertical') {
    return [
      [CANVAS_WIDTH * p, CANVAS_HEIGHT * s],
      [CANVAS_WIDTH * p, CANVAS_HEIGHT * e],
    ];
  }
  if (orientation === 'custom') {
    const offset = 0.08;
    return [
      [CANVAS_WIDTH * s, CANVAS_HEIGHT * Math.min(0.9, p + offset)],
      [CANVAS_WIDTH * e, CANVAS_HEIGHT * Math.max(0.1, p - offset)],
    ];
  }
  return [
    [CANVAS_WIDTH * s, CANVAS_HEIGHT * p],
    [CANVAS_WIDTH * e, CANVAS_HEIGHT * p],
  ];
}

export default function App() {
  const [running, setRunning] = useState(true);
  const [scenario, setScenario] = useState<DemoScenario>('corridor');
  const [speedMultiplier, setSpeedMultiplier] = useState(1);
  const [orientation, setOrientation] = useState<LineOrientation>('horizontal');
  const [linePosPct, setLinePosPct] = useState(55);
  const [spanStartPct, setSpanStartPct] = useState(8);
  const [spanEndPct, setSpanEndPct] = useState(92);
  const [entryDirection, setEntryDirection] = useState<EntryDirection>('top_to_bottom');
  const [anchorMode, setAnchorMode] = useState<AnchorMode>('bottom_center');
  const [confidenceThreshold, setConfidenceThreshold] = useState(0.4);
  const [cooldownFrames, setCooldownFrames] = useState(15);

  const [entered, setEntered] = useState(0);
  const [exited, setExited] = useState(0);
  const [occupancy, setOccupancy] = useState(0);
  const [fps, setFps] = useState(24);
  const [avgConfidence, setAvgConfidence] = useState(0.88);
  const [activeTracks, setActiveTracks] = useState(0);
  const [history, setHistory] = useState<HistorySample[]>([]);
  const [recentEvents, setRecentEvents] = useState<CrossingLogEntry[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simulatorRef = useRef(new PedestrianSimulator(CANVAS_WIDTH, CANVAS_HEIGHT));
  const [initialStart, initialEnd] = computeLineSegment(
    orientation,
    linePosPct,
    spanStartPct,
    spanEndPct,
  );
  const counterRef = useRef(
    new LineCounter({
      lineStart: initialStart,
      lineEnd: initialEnd,
      entryTransition: resolveEntrySides(entryDirection),
      anchorMode,
      cooldownFrames,
    }),
  );

  const frameNumberRef = useRef(0);
  const flashRef = useRef<{ event: 'entry' | 'exit' | null; framesLeft: number }>({
    event: null,
    framesLeft: 0,
  });

  // Sync line geometry & counter config whenever controls change
  useEffect(() => {
    const [p1, p2] = computeLineSegment(orientation, linePosPct, spanStartPct, spanEndPct);
    counterRef.current.anchorMode = anchorMode;
    counterRef.current.cooldownFrames = cooldownFrames;
    counterRef.current.updateLine(p1, p2, resolveEntrySides(entryDirection));
  }, [orientation, linePosPct, spanStartPct, spanEndPct, entryDirection, anchorMode, cooldownFrames]);

  const drawCurrentState = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const [p1, p2] = computeLineSegment(orientation, linePosPct, spanStartPct, spanEndPct);
    const detections = simulatorRef.current.agents
      .filter((a) => a.dropoutRemaining === 0 && a.confidence >= confidenceThreshold)
      .map((a) => ({
        trackId: a.id,
        bbox: [a.x - a.width / 2, a.y - a.height, a.x + a.width / 2, a.y] as [
          number,
          number,
          number,
          number,
        ],
        confidence: a.confidence,
      }));

    renderAnnotatedScene({
      ctx,
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      agents: simulatorRef.current.agents,
      detections,
      lineStart: p1,
      lineEnd: p2,
      entryDirection,
      anchorMode,
      summary: {
        entered: counterRef.current.entered,
        exited: counterRef.current.exited,
        occupancy: counterRef.current.occupancy,
        activeTracks: detections.length,
        newEvents: [],
      },
      fps,
      avgConfidence,
      flashEvent: flashRef.current.event,
    });
  }, [
    orientation,
    linePosPct,
    spanStartPct,
    spanEndPct,
    entryDirection,
    anchorMode,
    confidenceThreshold,
    fps,
    avgConfidence,
  ]);

  // Main simulation + LineCounter loop
  useEffect(() => {
    if (!running) {
      drawCurrentState();
      return;
    }

    const intervalMs = Math.max(16, Math.round(40 / speedMultiplier));
    let lastTick = performance.now();

    const timer = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.max(1, now - lastTick);
      lastTick = now;
      const measuredFps = Math.min(60, 1000 / dt);

      frameNumberRef.current += 1;
      const frameIdx = frameNumberRef.current;
      const detections = simulatorRef.current.step(
        scenario,
        orientation,
        confidenceThreshold,
      );
      const summary = counterRef.current.update(detections, frameIdx);

      if (summary.newEvents.length > 0) {
        flashRef.current = {
          event: summary.newEvents[summary.newEvents.length - 1].direction,
          framesLeft: 7,
        };
        setRecentEvents((prev) => [
          ...prev.slice(-30),
          ...summary.newEvents.map((ev, i) => ({
            id: `${ev.frameIndex}-${ev.trackId}-${i}`,
            frame: ev.frameIndex,
            trackId: ev.trackId,
            direction: ev.direction,
          })),
        ]);
      } else if (flashRef.current.framesLeft > 0) {
        flashRef.current.framesLeft -= 1;
        if (flashRef.current.framesLeft === 0) {
          flashRef.current.event = null;
        }
      }

      const meanConf =
        detections.length > 0
          ? detections.reduce((acc, d) => acc + d.confidence, 0) / detections.length
          : 0;

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const [p1, p2] = computeLineSegment(
            orientation,
            linePosPct,
            spanStartPct,
            spanEndPct,
          );
          renderAnnotatedScene({
            ctx,
            width: CANVAS_WIDTH,
            height: CANVAS_HEIGHT,
            agents: simulatorRef.current.agents,
            detections,
            lineStart: p1,
            lineEnd: p2,
            entryDirection,
            anchorMode,
            summary,
            fps: measuredFps,
            avgConfidence: meanConf,
            flashEvent: flashRef.current.event,
          });
        }
      }

      setEntered(summary.entered);
      setExited(summary.exited);
      setOccupancy(summary.occupancy);
      setActiveTracks(summary.activeTracks);
      setFps(measuredFps);
      setAvgConfidence(meanConf);

      if (frameIdx === 1 || frameIdx % 8 === 0 || summary.newEvents.length > 0) {
        setHistory((prev) => [
          ...prev.slice(-45),
          {
            frame: frameIdx,
            entered: summary.entered,
            exited: summary.exited,
            occupancy: summary.occupancy,
          },
        ]);
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [
    running,
    scenario,
    speedMultiplier,
    orientation,
    linePosPct,
    spanStartPct,
    spanEndPct,
    entryDirection,
    anchorMode,
    confidenceThreshold,
    drawCurrentState,
  ]);

  const handleReset = () => {
    counterRef.current.reset();
    simulatorRef.current.reset(scenario, orientation);
    frameNumberRef.current = 0;
    flashRef.current = { event: null, framesLeft: 0 };
    setEntered(0);
    setExited(0);
    setOccupancy(0);
    setHistory([]);
    setRecentEvents([]);
    drawCurrentState();
  };

  const handleOrientationChange = (nextOrientation: LineOrientation) => {
    setOrientation(nextOrientation);
    if (nextOrientation === 'vertical') {
      setEntryDirection('left_to_right');
      setLinePosPct(50);
    } else {
      setEntryDirection('top_to_bottom');
      setLinePosPct(55);
    }
    simulatorRef.current.reset(scenario, nextOrientation);
  };

  const handleScenarioChange = (nextScenario: DemoScenario) => {
    setScenario(nextScenario);
    counterRef.current.reset();
    simulatorRef.current.reset(nextScenario, orientation);
    frameNumberRef.current = 0;
    setEntered(0);
    setExited(0);
    setOccupancy(0);
    setHistory([]);
    setRecentEvents([]);
  };

  const handleSpawnAgent = (behavior: AgentBehavior) => {
    simulatorRef.current.spawnAgent(behavior, orientation, scenario, false);
    if (!running) {
      drawCurrentState();
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-3.5">
        <div className="flex items-center gap-6">
          <h1 className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Smart People Counter
          </h1>
          <span className="hidden text-xs text-slate-500 sm:inline">
            Interactive Demo · Virtual Line Crossing & Occupancy Tracker
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            className="rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-blue-700"
          >
            {running ? 'Pause Stream' : 'Start Stream'}
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50"
          >
            Reset Counters
          </button>
        </div>
      </header>

      <div className="flex flex-col lg:flex-row">
        <SidebarControls
          scenario={scenario}
          onScenarioChange={handleScenarioChange}
          speedMultiplier={speedMultiplier}
          onSpeedChange={setSpeedMultiplier}
          orientation={orientation}
          onOrientationChange={handleOrientationChange}
          linePosPct={linePosPct}
          onLinePosChange={setLinePosPct}
          spanStartPct={spanStartPct}
          spanEndPct={spanEndPct}
          onSpanChange={(s, e) => {
            setSpanStartPct(s);
            setSpanEndPct(e);
          }}
          entryDirection={entryDirection}
          onEntryDirectionChange={setEntryDirection}
          anchorMode={anchorMode}
          onAnchorModeChange={setAnchorMode}
          confidenceThreshold={confidenceThreshold}
          onConfidenceChange={setConfidenceThreshold}
          cooldownFrames={cooldownFrames}
          onCooldownChange={setCooldownFrames}
          onSpawnAgent={handleSpawnAgent}
        />

        <main className="flex-1 p-5 lg:p-6">
          {/* 4-Column KPI Strip */}
          <div className="mb-5 grid grid-cols-2 gap-4 xl:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Entered</p>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-emerald-700">
                {entered}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Exited</p>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-red-700">
                {exited}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Current Occupancy</p>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-slate-900">
                {occupancy}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Throughput & Confidence</p>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-slate-900">
                {fps.toFixed(0)} FPS
              </p>
              <p className="font-mono-tabular mt-0.5 text-xs text-slate-500">
                Active IDs: {activeTracks} · Conf {avgConfidence.toFixed(2)}
              </p>
            </div>
          </div>

          {/* 2-Column Workspace: Live Feed + Analytics */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <section className="rounded-lg border border-slate-200 bg-white p-4 xl:col-span-7">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Live Annotated Feed
                </h2>
                <span className="text-xs text-slate-500">
                  {running ? 'Running' : 'Paused'} · Anchor: {anchorMode.replace('_', ' ')}
                </span>
              </div>
              <div className="overflow-hidden rounded-md border border-slate-200 bg-slate-100">
                <canvas
                  ref={canvasRef}
                  width={CANVAS_WIDTH}
                  height={CANVAS_HEIGHT}
                  data-testid="live-counter-canvas"
                  className="block h-auto w-full"
                />
              </div>
              <p className="mt-2.5 text-xs text-slate-500">
                Green boxes show tracked person IDs and detection confidence; amber dots mark the counting anchor; the blue line flashes green on entry and red on exit.
              </p>
            </section>

            <div className="xl:col-span-5">
              <AnalyticsPanel
                entered={entered}
                exited={exited}
                occupancy={occupancy}
                history={history}
                recentEvents={recentEvents}
              />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
