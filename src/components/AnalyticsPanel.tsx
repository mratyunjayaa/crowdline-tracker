import React from 'react';

export interface HistorySample {
  frame: number;
  entered: number;
  exited: number;
  occupancy: number;
}

export interface CrossingLogEntry {
  id: string;
  frame: number;
  trackId: number;
  direction: 'entry' | 'exit';
}

interface AnalyticsPanelProps {
  entered: number;
  exited: number;
  occupancy: number;
  history: HistorySample[];
  recentEvents: CrossingLogEntry[];
}

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  entered,
  exited,
  occupancy,
  history,
  recentEvents,
}) => {
  const maxTrend = Math.max(
    4,
    ...history.map((h) => Math.max(h.entered, h.exited, h.occupancy)),
  );
  const maxBar = Math.max(1, entered, exited, occupancy);

  const buildPolyline = (values: number[]) => {
    if (values.length === 0) return '';
    const w = 360;
    const h = 120;
    const padX = 28;
    const padRight = 8;
    const padY = 10;
    const usableW = w - padX - padRight;
    const usableH = h - padY * 2;

    return values
      .map((val, idx) => {
        const x =
          values.length === 1
            ? padX + usableW / 2
            : padX + (idx / (values.length - 1)) * usableW;
        const y = padY + usableH - (val / maxTrend) * usableH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Timeline Trend Chart */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Traffic Timeline</h2>
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-xs bg-emerald-600" />
              Entered
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-xs bg-red-600" />
              Exited
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-xs bg-blue-600" />
              Occupancy
            </span>
          </div>
        </div>

        {history.length > 1 ? (
          <svg
            viewBox="0 0 360 120"
            className="h-32 w-full rounded bg-slate-50"
            role="img"
            aria-label="Entry, exit, and occupancy timeline chart"
          >
            {[0.25, 0.5, 0.75].map((ratio) => (
              <line
                key={ratio}
                x1="28"
                x2="352"
                y1={10 + 100 * ratio}
                y2={10 + 100 * ratio}
                stroke="#E2E8F0"
                strokeWidth="1"
              />
            ))}
            <text x="6" y="18" fontSize="10" fill="#64748B" fontFamily="JetBrains Mono, monospace">
              {maxTrend}
            </text>
            <text x="6" y="112" fontSize="10" fill="#64748B" fontFamily="JetBrains Mono, monospace">
              0
            </text>
            <polyline
              fill="none"
              stroke="#059669"
              strokeWidth="2.2"
              points={buildPolyline(history.map((d) => d.entered))}
            />
            <polyline
              fill="none"
              stroke="#DC2626"
              strokeWidth="2.2"
              points={buildPolyline(history.map((d) => d.exited))}
            />
            <polyline
              fill="none"
              stroke="#2563EB"
              strokeWidth="2.2"
              strokeDasharray="4 3"
              points={buildPolyline(history.map((d) => d.occupancy))}
            />
          </svg>
        ) : (
          <div className="flex h-32 items-center justify-center rounded bg-slate-50 text-xs text-slate-500">
            Waiting for traffic samples to populate timeline
          </div>
        )}
      </section>

      {/* Summary Distribution Bars */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Cumulative Breakdown</h2>
        <div className="space-y-3">
          {[
            { label: 'Entered', value: entered, barClass: 'bg-emerald-600' },
            { label: 'Exited', value: exited, barClass: 'bg-red-600' },
            { label: 'Occupancy', value: occupancy, barClass: 'bg-blue-600' },
          ].map((row) => (
            <div key={row.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">{row.label}</span>
                <span className="font-mono-tabular font-semibold text-slate-900">
                  {row.value}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-150 ${row.barClass}`}
                  style={{ width: `${Math.round((row.value / maxBar) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recent Crossing Events Table */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Recent Crossings</h2>
          <span className="font-mono-tabular text-xs text-slate-500">
            Last {Math.min(8, recentEvents.length)} events
          </span>
        </div>

        {recentEvents.length > 0 ? (
          <div className="overflow-hidden rounded border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-medium">Frame</th>
                  <th className="px-3 py-2 font-medium">Track ID</th>
                  <th className="px-3 py-2 text-right font-medium">Event</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentEvents
                  .slice(-8)
                  .reverse()
                  .map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50">
                      <td className="font-mono-tabular px-3 py-1.5 text-slate-600">
                        #{ev.frame}
                      </td>
                      <td className="font-mono-tabular px-3 py-1.5 font-medium text-slate-900">
                        ID {ev.trackId}
                      </td>
                      <td
                        className={`px-3 py-1.5 text-right font-semibold ${
                          ev.direction === 'entry' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {ev.direction === 'entry' ? 'Entry' : 'Exit'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded border border-dashed border-slate-200 py-6 text-center text-xs text-slate-500">
            No line crossings recorded yet
          </div>
        )}
      </section>
    </div>
  );
};
