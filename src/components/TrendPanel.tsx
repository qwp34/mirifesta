import { useMemo, useState } from 'react'
import type { TrendAnalysis } from '../lib/trends'
import { formatKoreanFull } from '../lib/date'

const W = 900
const H = 260
const M = { top: 22, right: 78, bottom: 34, left: 46 }
const PLOT_W = W - M.left - M.right
const PLOT_H = H - M.top - M.bottom

/** 배경 위에 얹히는 글자를 띄우는 후광 (ForecastChart 와 같은 기법) */
const HALO = {
  paintOrder: 'stroke fill' as const,
  stroke: 'var(--surface)',
  strokeWidth: 4,
  strokeLinejoin: 'round' as const,
}

function ddayLabel(k: number): string {
  if (k === 0) return '개막'
  return k < 0 ? `D${k}` : `D+${k}`
}

export function TrendPanel({ analysis }: { analysis: TrendAnalysis }) {
  const [hover, setHover] = useState<number | null>(null)

  const { minD, maxD, x, y } = useMemo(() => {
    const all = [...analysis.lastYear, ...analysis.thisYear]
    const minD = Math.min(...all.map((p) => p.dday))
    const maxD = Math.max(...all.map((p) => p.dday))
    return {
      minD,
      maxD,
      x: (k: number) => M.left + ((k - minD) / Math.max(1, maxD - minD)) * PLOT_W,
      y: (v: number) => M.top + PLOT_H - (v / 100) * PLOT_H,
    }
  }, [analysis])

  const path = (pts: { dday: number; ratio: number }[]) =>
    pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.dday).toFixed(1)},${y(p.ratio).toFixed(1)}`)
      .join(' ')

  const lastEnd = analysis.lastYear[analysis.lastYear.length - 1]
  const thisEnd = analysis.thisYear[analysis.thisYear.length - 1]

  const ticks = [0, 25, 50, 75, 100]
  const xTicks: number[] = []
  for (let k = Math.ceil(minD / 14) * 14; k <= maxD; k += 14) xTicks.push(k)
  if (!xTicks.includes(0) && minD <= 0 && maxD >= 0) xTicks.push(0)
  xTicks.sort((a, b) => a - b)

  const hoveredThis = hover != null ? analysis.thisYear.find((p) => p.dday === hover) : null
  const hoveredLast = hover != null ? analysis.lastYear.find((p) => p.dday === hover) : null

  function handleMove(e: React.MouseEvent<SVGRectElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = (e.clientX - rect.left) / rect.width
    setHover(Math.round(minD + ratio * (maxD - minD)))
  }

  return (
    <div className="chart-wrap">
      <ul className="legend">
        <li>
          <span className="legend__swatch" style={{ background: 'var(--series-mirifesta)' }} />
          올해 (현재까지)
        </li>
        <li style={{ color: 'var(--text-muted)' }}>
          <span className="legend__swatch legend__swatch--dashed" />
          <span style={{ color: 'var(--text-secondary)' }}>작년 같은 축제</span>
        </li>
      </ul>

      <svg
        className="chart"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`${analysis.keyword} 검색 관심도 추이`}
      >
        {/* 개막일 기준선 */}
        {minD <= 0 && maxD >= 0 && (
          <>
            <line
              x1={x(0)}
              x2={x(0)}
              y1={M.top}
              y2={M.top + PLOT_H}
              stroke="var(--axis)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <text
              x={x(0)}
              y={M.top - 7}
              textAnchor="middle"
              fontSize="12.5"
              fontWeight="600"
              fill="var(--text-muted)"
            >
              개막
            </text>
          </>
        )}

        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={M.left}
              x2={M.left + PLOT_W}
              y1={y(t)}
              y2={y(t)}
              stroke="var(--grid)"
              strokeWidth="1"
            />
            <text
              x={M.left - 9}
              y={y(t) + 4}
              textAnchor="end"
              fontSize="12.5"
              fill="var(--text-muted)"
            >
              {t}
            </text>
          </g>
        ))}

        <line
          x1={M.left}
          x2={M.left + PLOT_W}
          y1={M.top + PLOT_H}
          y2={M.top + PLOT_H}
          stroke="var(--axis)"
          strokeWidth="1"
        />

        {xTicks.map((k) => (
          <text
            key={k}
            x={x(k)}
            y={M.top + PLOT_H + 18}
            textAnchor="middle"
            fontSize="12.5"
            fill="var(--text-muted)"
          >
            {ddayLabel(k)}
          </text>
        ))}

        {/* 작년 — 참조선 */}
        <path
          d={path(analysis.lastYear)}
          fill="none"
          stroke="var(--text-muted)"
          strokeWidth="2"
          strokeDasharray="5 4"
          strokeLinecap="round"
        />
        {/* 올해 */}
        {analysis.thisYear.length > 1 && (
          <path
            d={path(analysis.thisYear)}
            fill="none"
            stroke="var(--series-mirifesta)"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {lastEnd && (
          <text
            x={x(lastEnd.dday) + 8}
            y={y(lastEnd.ratio) + 4}
            fontSize="13"
            fontWeight="650"
            fill="var(--text-muted)"
            style={HALO}
          >
            작년
          </text>
        )}
        {thisEnd && (
          <>
            <circle
              cx={x(thisEnd.dday)}
              cy={y(thisEnd.ratio)}
              r="4.5"
              fill="var(--series-mirifesta)"
              stroke="var(--surface)"
              strokeWidth="2"
            />
            <text
              x={x(thisEnd.dday) + 9}
              y={y(thisEnd.ratio) - 8}
              fontSize="13"
              fontWeight="650"
              fill="var(--series-mirifesta)"
              style={HALO}
            >
              올해
            </text>
          </>
        )}

        {/* 작년 급증 시점 */}
        {analysis.liftoffDday != null && (
          <>
            <line
              x1={x(analysis.liftoffDday)}
              x2={x(analysis.liftoffDday)}
              y1={M.top}
              y2={M.top + PLOT_H}
              stroke="var(--warning)"
              strokeWidth="2"
              opacity="0.5"
            />
            <text
              x={x(analysis.liftoffDday) - 6}
              y={M.top + 11}
              textAnchor="end"
              fontSize="13"
              fontWeight="600"
              fill="var(--text-muted)"
            >
              작년 급증 시작
            </text>
          </>
        )}

        {hover != null && (hoveredThis || hoveredLast) && (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={M.top}
            y2={M.top + PLOT_H}
            stroke="var(--axis)"
            strokeWidth="1"
          />
        )}

        <rect
          x={M.left}
          y={M.top}
          width={PLOT_W}
          height={PLOT_H}
          fill="transparent"
          onMouseMove={handleMove}
          onMouseLeave={() => setHover(null)}
        />
      </svg>

      {hover != null && (hoveredThis || hoveredLast) && (
        <div
          className="tooltip"
          style={{
            left: `${((x(hover) / W) * 100).toFixed(2)}%`,
            top: `${((y(Math.max(hoveredThis?.ratio ?? 0, hoveredLast?.ratio ?? 0)) / H) * 100).toFixed(2)}%`,
            marginTop: '16px',
          }}
        >
          <div className="tooltip__date">{ddayLabel(hover)}</div>
          {hoveredThis && (
            <div className="tooltip__row">
              <span className="tooltip__key">
                <span className="tooltip__dot" style={{ background: 'var(--series-mirifesta)' }} />
                올해
              </span>
              <b>{hoveredThis.ratio}</b>
            </div>
          )}
          {hoveredLast && (
            <div className="tooltip__row">
              <span className="tooltip__key">
                <span className="tooltip__dot" style={{ background: 'var(--text-muted)' }} />
                작년
              </span>
              <b>{hoveredLast.ratio}</b>
            </div>
          )}
        </div>
      )}

      <ul className="method method__list">
        <li>
          출처 — 네이버 데이터랩 <strong>{analysis.keyword}</strong> 검색량
        </li>
        <li>
          수치는 네이버 데이터랩이 제공하는 <strong>검색 관심도 지수</strong>(기간 내 최고점 = 100)
          · 실제 검색 건수는 제공되지 않음
        </li>
        <li>
          작년 곡선은 달력 날짜가 아니라 <strong>작년 검색 정점</strong>을 개막 시점에 정렬
          (개최일이 해마다 이동)
        </li>
        {analysis.thisYear.length > 0 && (
          <li>
            올해 데이터 기준일 —{' '}
            {formatKoreanFull(analysis.thisYear[analysis.thisYear.length - 1].d)}
          </li>
        )}
      </ul>
    </div>
  )
}
