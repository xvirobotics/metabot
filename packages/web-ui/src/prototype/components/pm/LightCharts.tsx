import { useState } from 'react';

export interface ActivityPoint {
  date: string;
  pushes: number;
  kpiUpdates: number;
}

export function ActivityAreaChart({ data }: { data: ActivityPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 560;
  const height = 192;
  const pad = { top: 18, right: 16, bottom: 30, left: 32 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(2, ...data.map((d) => Math.max(d.pushes, d.kpiUpdates)));
  const yMax = Math.ceil((maxVal * 1.2) / 2) * 2;
  const yTicks = [0, Math.round(yMax / 2), yMax];

  const xOf = (i: number) =>
    data.length <= 1 ? pad.left + plotW / 2 : pad.left + (i / (data.length - 1)) * plotW;
  const yOf = (v: number) => pad.top + plotH - (v / yMax) * plotH;

  const buildPath = (key: 'pushes' | 'kpiUpdates') =>
    data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(d[key]).toFixed(1)}`).join(' ');

  const buildArea = (key: 'pushes' | 'kpiUpdates') => {
    if (data.length === 0) return '';
    const line = buildPath(key);
    const lastX = xOf(data.length - 1).toFixed(1);
    const firstX = xOf(0).toFixed(1);
    const baseY = (pad.top + plotH).toFixed(1);
    return `${line} L${lastX},${baseY} L${firstX},${baseY} Z`;
  };

  const xTickIndices =
    data.length <= 7
      ? data.map((_, i) => i)
      : data.length === 14
        ? [1, 4, 7, 10, 13]
        : [0, Math.round((data.length - 1) / 3), Math.round(((data.length - 1) * 2) / 3), data.length - 1];

  const active = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="relative h-[196px] w-full select-none">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full overflow-visible" role="img" aria-label="近 14 天团队推进节奏">
        {/* Horizontal grid lines */}
        {yTicks.map((t) => {
          const y = yOf(t);
          return (
            <g key={t}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="var(--border-subtle)"
                strokeDasharray={t === 0 ? undefined : '3 3'}
              />
              <text
                x={pad.left - 8}
                y={y + 4}
                textAnchor="end"
                fill="var(--text-1)" fillOpacity="0.78"
                fontSize="11"
              >
                {t}
              </text>
            </g>
          );
        })}

        {/* Areas & Lines */}
        {data.length > 0 && (
          <>
            <path d={buildArea('kpiUpdates')} fill="var(--chart-2)" fillOpacity="0.12" />
            <path d={buildArea('pushes')} fill="var(--chart-1)" fillOpacity="0.15" />
            <path d={buildPath('kpiUpdates')} fill="none" stroke="var(--chart-2)" strokeWidth="2" strokeDasharray="4 3" strokeLinejoin="round" />
            <path d={buildPath('pushes')} fill="none" stroke="var(--chart-1)" strokeWidth="2.2" strokeLinejoin="round" />
            {data.map((d, i) => (
              <g key={`pt-${d.date}`}>
                {d.pushes > 0 && (
                  <circle cx={xOf(i)} cy={yOf(d.pushes)} r="3" fill="var(--chart-1)" stroke="var(--bg-elev)" strokeWidth="1.5" />
                )}
                {d.kpiUpdates > 0 && (
                  <circle cx={xOf(i)} cy={yOf(d.kpiUpdates)} r="2.8" fill="var(--chart-2)" stroke="var(--bg-elev)" strokeWidth="1.5" />
                )}
              </g>
            ))}
          </>
        )}

        {/* Active points & hover guide */}
        {hoverIdx !== null && active && (
          <g>
            <line
              x1={xOf(hoverIdx)}
              x2={xOf(hoverIdx)}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="var(--border-strong)"
              strokeDasharray="2 2"
            />
            <circle cx={xOf(hoverIdx)} cy={yOf(active.pushes)} r="4" fill="var(--chart-1)" stroke="var(--bg-elev)" strokeWidth="2" />
            <circle cx={xOf(hoverIdx)} cy={yOf(active.kpiUpdates)} r="3.5" fill="var(--chart-2)" stroke="var(--bg-elev)" strokeWidth="2" />
          </g>
        )}

        {/* X ticks */}
        {xTickIndices.map((idx) => (
          <text
            key={idx}
            x={xOf(idx)}
            y={height - 8}
            textAnchor={idx === 0 ? 'start' : idx === data.length - 1 ? 'end' : 'middle'}
            fill="var(--text-1)" fillOpacity="0.78"
            fontSize="11"
          >
            {data[idx]?.date.slice(5)}
          </text>
        ))}

        {/* Invisible hover columns */}
        {data.map((d, i) => {
          const step = data.length > 1 ? plotW / (data.length - 1) : plotW;
          return (
            <rect
              key={d.date}
              x={xOf(i) - step / 2}
              y={pad.top}
              width={step}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
            />
          );
        })}
      </svg>

      {active && hoverIdx !== null && (
        <div
          className="pointer-events-none absolute top-1 z-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elev)] px-2.5 py-1.5 text-[11.5px] shadow-[var(--glow-md)]"
          style={{
            left: `${Math.min(72, Math.max(8, (hoverIdx / Math.max(1, data.length - 1)) * 100))}%`,
          }}
        >
          <div className="font-medium text-1">{active.date}</div>
          <div className="mt-0.5 flex items-center gap-2 text-2 tabular-nums">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--chart-1)]" /> 推送 {active.pushes}
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--chart-2)]" /> KPI {active.kpiUpdates}
          </div>
        </div>
      )}
    </div>
  );
}

export interface DistributionBarItem {
  key: string;
  label: string;
  count: number;
  color: string;
}

export function DistributionBarChart({ data }: { data: DistributionBarItem[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 560;
  const height = 192;
  const pad = { top: 22, right: 16, bottom: 30, left: 32 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(2, ...data.map((d) => d.count));
  const yMax = Math.ceil((maxVal * 1.25) / 2) * 2;
  const yTicks = [0, Math.round(yMax / 2), yMax];
  const slotW = data.length > 0 ? plotW / data.length : plotW;
  const barW = Math.min(44, Math.max(22, slotW * 0.42));

  const yOf = (v: number) => pad.top + plotH - (v / yMax) * plotH;

  return (
    <div className="relative h-[196px] w-full select-none">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full overflow-visible" role="img" aria-label="活跃项目健康度分布">
        {yTicks.map((t) => {
          const y = yOf(t);
          return (
            <g key={t}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="var(--border-subtle)"
                strokeDasharray={t === 0 ? undefined : '3 3'}
              />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" fill="var(--text-1)" fillOpacity="0.78" fontSize="11">
                {t}
              </text>
            </g>
          );
        })}

        {data.map((d, i) => {
          const cx = pad.left + slotW * i + slotW / 2;
          const x = cx - barW / 2;
          const barH = d.count > 0 ? Math.max(4, (d.count / yMax) * plotH) : 2;
          const y = pad.top + plotH - barH;
          const isHover = hoverIdx === i;
          return (
            <g
              key={d.key}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-default"
            >
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={5}
                fill={d.count > 0 ? d.color : 'var(--bg-3)'}
                fillOpacity={d.count > 0 ? (isHover ? 1 : 0.88) : 0.55}
              />
              <text
                x={cx}
                y={y - 6}
                textAnchor="middle"
                fill={d.count > 0 ? 'var(--text-1)' : 'var(--text-3)'}
                fontSize="11.5"
                fontWeight={d.count > 0 ? '600' : '400'}
              >
                {d.count}
              </text>
              <text x={cx} y={height - 8} textAnchor="middle" fill="var(--text-1)" fillOpacity="0.78" fontSize="11">
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function SimpleBarChart({
  data,
  height = 170,
}: {
  data: { label: string; value: number }[];
  height?: number;
}) {
  const width = 520;
  const pad = { top: 18, right: 10, bottom: 26, left: 28 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxVal = Math.max(2, ...data.map((d) => d.value));
  const yMax = Math.ceil(maxVal);
  const slotW = data.length > 0 ? plotW / data.length : plotW;
  const barW = Math.min(24, Math.max(6, slotW * 0.56));
  const yOf = (v: number) => pad.top + plotH - (v / yMax) * plotH;

  return (
    <div style={{ height }} className="w-full select-none">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full overflow-visible">
        {[0, yMax].map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={yOf(t)} y2={yOf(t)} stroke="var(--border-subtle)" strokeDasharray={t === 0 ? undefined : '3 3'} />
            <text x={pad.left - 6} y={yOf(t) + 4} textAnchor="end" fill="var(--text-1)" fillOpacity="0.78" fontSize="10.5">
              {t}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = pad.left + slotW * i + slotW / 2;
          const barH = d.value > 0 ? Math.max(3, (d.value / yMax) * plotH) : 1.5;
          const showLabel = data.length <= 7 || i % Math.ceil(data.length / 5) === 0 || i === data.length - 1;
          return (
            <g key={`${d.label}-${i}`}>
              <rect
                x={cx - barW / 2}
                y={pad.top + plotH - barH}
                width={barW}
                height={barH}
                rx={3}
                fill={d.value > 0 ? 'var(--chart-1)' : 'var(--bg-3)'}
              />
              {showLabel && (
                <text x={cx} y={height - 6} textAnchor="middle" fill="var(--text-1)" fillOpacity="0.78" fontSize="10">
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function SimpleLineChart({
  data,
  height = 150,
}: {
  data: { label: string; value: number }[];
  height?: number;
}) {
  const width = 460;
  const pad = { top: 16, right: 14, bottom: 24, left: 36 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const vals = data.map((d) => d.value);
  const minVal = Math.min(...vals, 0);
  const maxVal = Math.max(...vals, minVal + 1);
  const span = maxVal - minVal || 1;
  const xOf = (i: number) =>
    data.length <= 1 ? pad.left + plotW / 2 : pad.left + (i / (data.length - 1)) * plotW;
  const yOf = (v: number) => pad.top + plotH - ((v - minVal) / span) * plotH;
  const path = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(d.value).toFixed(1)}`).join(' ');

  return (
    <div style={{ height }} className="w-full select-none">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full overflow-visible">
        {[minVal, maxVal].map((t, idx) => (
          <g key={idx}>
            <line x1={pad.left} x2={width - pad.right} y1={yOf(t)} y2={yOf(t)} stroke="var(--border-subtle)" strokeDasharray={idx === 0 ? undefined : '3 3'} />
            <text x={pad.left - 6} y={yOf(t) + 4} textAnchor="end" fill="var(--text-1)" fillOpacity="0.78" fontSize="10">
              {Number.isInteger(t) ? t : t.toFixed(1)}
            </text>
          </g>
        ))}
        {data.length > 1 && <path d={path} fill="none" stroke="var(--chart-1)" strokeWidth="2" />}
        {data.map((d, i) => (
          <g key={`${d.label}-${i}`}>
            <circle cx={xOf(i)} cy={yOf(d.value)} r="3.2" fill="var(--chart-1)" />
            {(i === 0 || i === data.length - 1) && (
              <text x={xOf(i)} y={height - 6} textAnchor={i === 0 ? 'start' : 'end'} fill="var(--text-1)" fillOpacity="0.78" fontSize="10">
                {d.label}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}
