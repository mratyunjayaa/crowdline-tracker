import React from 'react';
import type {
  AnchorMode,
  EntryDirection,
  LineOrientation,
} from '../counter/lineCounter';
import type { AgentBehavior, DemoScenario } from '../demo/pedestrianSim';

interface SidebarControlsProps {
  scenario: DemoScenario;
  onScenarioChange: (scenario: DemoScenario) => void;
  speedMultiplier: number;
  onSpeedChange: (speed: number) => void;
  orientation: LineOrientation;
  onOrientationChange: (orientation: LineOrientation) => void;
  linePosPct: number;
  onLinePosChange: (pct: number) => void;
  spanStartPct: number;
  spanEndPct: number;
  onSpanChange: (start: number, end: number) => void;
  entryDirection: EntryDirection;
  onEntryDirectionChange: (dir: EntryDirection) => void;
  anchorMode: AnchorMode;
  onAnchorModeChange: (mode: AnchorMode) => void;
  confidenceThreshold: number;
  onConfidenceChange: (conf: number) => void;
  cooldownFrames: number;
  onCooldownChange: (frames: number) => void;
  onSpawnAgent: (behavior: AgentBehavior) => void;
}

export const SidebarControls: React.FC<SidebarControlsProps> = ({
  scenario,
  onScenarioChange,
  speedMultiplier,
  onSpeedChange,
  orientation,
  onOrientationChange,
  linePosPct,
  onLinePosChange,
  spanStartPct,
  spanEndPct,
  onSpanChange,
  entryDirection,
  onEntryDirectionChange,
  anchorMode,
  onAnchorModeChange,
  confidenceThreshold,
  onConfidenceChange,
  cooldownFrames,
  onCooldownChange,
  onSpawnAgent,
}) => {
  return (
    <aside className="w-full shrink-0 border-b border-slate-200 bg-white p-4 lg:w-72 lg:border-r lg:border-b-0">
      <div className="space-y-4">
        {/* Scenario & Playback */}
        <section className="space-y-2.5">
          <h2 className="text-xs font-semibold text-slate-600">
            Demo Stream
          </h2>
          <div>
            <label
              htmlFor="scenario-select"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Traffic Scenario
            </label>
            <select
              id="scenario-select"
              value={scenario}
              onChange={(e) => onScenarioChange(e.target.value as DemoScenario)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="corridor">Corridor Traffic</option>
              <option value="busy_doorway">Busy Doorway</option>
              <option value="stress_test">Occlusion & Loitering Test</option>
            </select>
          </div>

          <div>
            <span className="mb-1 block text-xs font-medium text-slate-700">
              Playback Speed
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 p-1">
              {[0.5, 1, 2].map((speed) => (
                <button
                  key={speed}
                  type="button"
                  onClick={() => onSpeedChange(speed)}
                  className={`rounded py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    speedMultiplier === speed
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {speed}x
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Interactive Pedestrian Spawner */}
        <section className="space-y-1.5 border-t border-slate-100 pt-3.5">
          <h2 className="text-xs font-semibold text-slate-600">
            Test Edge Cases
          </h2>
          <div className="grid grid-cols-1 gap-1.5">
            <button
              type="button"
              onClick={() => onSpawnAgent('entry')}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-left text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              + Spawn Entrant
            </button>
            <button
              type="button"
              onClick={() => onSpawnAgent('exit')}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-left text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              + Spawn Exiter
            </button>
            <button
              type="button"
              onClick={() => onSpawnAgent('loiterer')}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-left text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              + Spawn Loiterer (No Cross)
            </button>
          </div>
        </section>

        {/* Virtual Counting Line Configuration */}
        <section className="space-y-2.5 border-t border-slate-100 pt-3.5">
          <h2 className="text-xs font-semibold text-slate-600">
            Virtual Counting Line
          </h2>

          <div>
            <label
              htmlFor="orientation-select"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Line Orientation
            </label>
            <select
              id="orientation-select"
              value={orientation}
              onChange={(e) => onOrientationChange(e.target.value as LineOrientation)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="horizontal">Horizontal</option>
              <option value="vertical">Vertical</option>
              <option value="custom">Custom Diagonal</option>
            </select>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-xs">
              <label htmlFor="line-pos-range" className="font-medium text-slate-700">
                {orientation === 'vertical' ? 'Line X Position' : 'Line Y Position'}
              </label>
              <span className="font-mono-tabular text-slate-600">{linePosPct}%</span>
            </div>
            <input
              id="line-pos-range"
              type="range"
              min={20}
              max={80}
              value={linePosPct}
              onChange={(e) => onLinePosChange(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <label htmlFor="span-start" className="font-medium text-slate-700">
                  Start
                </label>
                <span className="font-mono-tabular text-slate-600">{spanStartPct}%</span>
              </div>
              <input
                id="span-start"
                type="range"
                min={5}
                max={45}
                value={spanStartPct}
                onChange={(e) =>
                  onSpanChange(Math.min(Number(e.target.value), spanEndPct - 15), spanEndPct)
                }
                className="w-full accent-blue-600"
              />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <label htmlFor="span-end" className="font-medium text-slate-700">
                  End
                </label>
                <span className="font-mono-tabular text-slate-600">{spanEndPct}%</span>
              </div>
              <input
                id="span-end"
                type="range"
                min={55}
                max={95}
                value={spanEndPct}
                onChange={(e) =>
                  onSpanChange(spanStartPct, Math.max(Number(e.target.value), spanStartPct + 15))
                }
                className="w-full accent-blue-600"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="direction-select"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Entry Direction
            </label>
            <select
              id="direction-select"
              value={entryDirection}
              onChange={(e) => onEntryDirectionChange(e.target.value as EntryDirection)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              {orientation === 'vertical' ? (
                <>
                  <option value="left_to_right">Left to Right</option>
                  <option value="right_to_left">Right to Left</option>
                </>
              ) : (
                <>
                  <option value="top_to_bottom">Top to Bottom</option>
                  <option value="bottom_to_top">Bottom to Top</option>
                </>
              )}
            </select>
          </div>
        </section>

        {/* Detection & Counting Parameters */}
        <section className="space-y-2.5 border-t border-slate-100 pt-3.5">
          <h2 className="text-xs font-semibold text-slate-600">
            Detector & Tracker
          </h2>

          <div>
            <span className="mb-1 block text-xs font-medium text-slate-700">
              Anchor Point
            </span>
            <div className="grid grid-cols-2 gap-1 rounded-md bg-slate-100 p-1">
              {(
                [
                  { id: 'bottom_center', label: 'Bottom Center' },
                  { id: 'center', label: 'Center' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onAnchorModeChange(opt.id)}
                  className={`rounded py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    anchorMode === opt.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1 flex justify-between text-xs">
              <label htmlFor="conf-slider" className="font-medium text-slate-700">
                Confidence Threshold
              </label>
              <span className="font-mono-tabular text-slate-600">
                {confidenceThreshold.toFixed(2)}
              </span>
            </div>
            <input
              id="conf-slider"
              type="range"
              min={0.2}
              max={0.9}
              step={0.05}
              value={confidenceThreshold}
              onChange={(e) => onConfidenceChange(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
          </div>

          <div>
            <div className="mb-1 flex justify-between text-xs">
              <label htmlFor="cooldown-slider" className="font-medium text-slate-700">
                Crossing Cooldown
              </label>
              <span className="font-mono-tabular text-slate-600">
                {cooldownFrames} frames
              </span>
            </div>
            <input
              id="cooldown-slider"
              type="range"
              min={5}
              max={40}
              step={1}
              value={cooldownFrames}
              onChange={(e) => onCooldownChange(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
          </div>
        </section>
      </div>
    </aside>
  );
};
