import { useMemo, useRef, useState } from 'react'
import type { Forecast } from '../types'
import { DOW_LABEL, formatKoreanFull } from '../lib/date'
import { dateTone } from '../lib/holidays'
import { manCount, manTick } from '../lib/format'
import { EmptyState } from './Placeholders'

const W = 900
const H = 330
const M = { top: 26, right: 112, bottom: 38, left: 58 }
const PLOT_W = W - M.left - M.right
const PLOT_H = H - M.top - M.bottom
/** 피크 위에 얹히는 두 줄 레이블(수치 + 혼잡 등급)이 차지하는 세로 공간 */
const PEAK_LABEL_HEADROOM = 58

/* SVG 텍스트에는 CSS text-shadow 도 background 도 적용되지 않는다.
   대신 글자 테두리를 배경색으로 먼저 칠하고(paint-order: stroke) 그 위에 글자를 얹으면
   어떤 배경 위에서도 글자가 떠오른다. 축제 기간 음영 위의 피크 레이블이 이 경우다. */
const HALO = {
  paintOrder: 'stroke fill' as const,
  stroke: 'var(--surface)',
  strokeWidth: 4,
  strokeLinejoin: 'round' as const,
}

function niceTicks(max: number, count = 4): number[] {
  const raw = max / count
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const norm = raw / mag
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag
  const out: number[] = []
  for (let v = 0; v <= max + step * 0.5; v += step) out.push(v)
  return out
}

export function ForecastChart({ forecast }: { forecast: Forecast }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)

  const days = forecast.days
  const n = days.length
  // 예측 일자가 비면 아래 Math.max(...[]) 가 -Infinity 를 만들고 차트가 통째로 깨진다.
  const usable = n > 0

  const { ticks, x, y } = useMemo(() => {
    const values = days.flatMap((d) => [d.predicted, d.baseline ?? 0])
    const dataMax = Math.max(...values)

    // 피크 위에는 "168,024명"과 "위험 111%" 두 줄이 얹힌다.
    // 축 최댓값을 데이터에 딱 맞추면 그 두 줄이 차트 천장에 머리를 박는다.
    //
    // 눈금을 한 칸 통째로 더 올리는 방식은 쓰지 않는다. 눈금 간격이 큰 데이터에서는
    // 축이 1.5배로 뛰어 곡선이 아래쪽에 납작하게 눌려 버린다.
    // 대신 축 상한만 레이블 자리만큼 들어올리고, 눈금은 그 아래까지만 그린다.
    const needed = dataMax / (1 - PEAK_LABEL_HEADROOM / PLOT_H)
    const nice = niceTicks(dataMax * 1.08)
    const yMax = Math.max(nice[nice.length - 1], needed)
    const ticks = nice.filter((t) => t <= yMax)

    return {
      yMax,
      ticks,
      x: (i: number) => M.left + (n === 1 ? PLOT_W / 2 : (i / (n - 1)) * PLOT_W),
      y: (v: number) => M.top + PLOT_H - (v / yMax) * PLOT_H,
    }
  }, [days, n])

  // 축제 기간 음영
  // 점과 점 사이가 아니라 '그 날들'을 덮어야 하므로 양쪽으로 반 칸씩 넓힌다.
  const halfStep = n > 1 ? PLOT_W / (n - 1) / 2 : PLOT_W / 2
  const festIdx = days.map((d, i) => (d.isFestival ? i : -1)).filter((i) => i >= 0)
  const bandStart = festIdx.length ? Math.max(M.left, x(festIdx[0]) - halfStep) : 0
  const bandEnd = festIdx.length
    ? Math.min(M.left + PLOT_W, x(festIdx[festIdx.length - 1]) + halfStep)
    : 0

  const predictedPath = days
    .map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d.predicted).toFixed(1)}`)
    .join(' ')

  // 공사 기준선은 데이터가 있는 구간만 이어 그린다 (향후 30일만 제공되므로)
  const baselineSegments = useMemo(() => {
    const segs: string[] = []
    let cur: string[] = []
    days.forEach((d, i) => {
      if (d.baseline == null) {
        if (cur.length > 1) segs.push(cur.join(' '))
        cur = []
        return
      }
      cur.push(`${cur.length === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d.baseline).toFixed(1)}`)
    })
    if (cur.length > 1) segs.push(cur.join(' '))
    return segs
  }, [days, x, y])

  const lastBaselineIdx = days.reduce((acc, d, i) => (d.baseline != null ? i : acc), -1)
  const peakIdx = days.reduce((acc, d, i) => (d.predicted > days[acc].predicted ? i : acc), 0)

  // x축 레이블은 5일 간격 + 축제 시작/종료
  const labelIdx = new Set<number>()
  for (let i = 0; i < n; i += 5) labelIdx.add(i)
  if (festIdx.length) {
    labelIdx.add(festIdx[0])
    labelIdx.add(festIdx[festIdx.length - 1])
  }
  labelIdx.add(n - 1)

  function handleMove(e: React.MouseEvent<SVGRectElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = (e.clientX - rect.left) / rect.width
    const i = Math.round(ratio * (n - 1))
    setHover(Math.max(0, Math.min(n - 1, i)))
  }

  const hovered = hover != null ? days[hover] : null

  if (!usable) {
    return <EmptyState title="예측 일자를 만들 수 없어 그래프를 표시하지 않습니다." />
  }

  return (
    <div className="chart-wrap" ref={wrapRef}>
      <ul className="legend">
        <li>
          <span className="legend__swatch" style={{ background: 'var(--series-mirifesta)' }} />
          미리페스타 예측
        </li>
        <li style={{ color: 'var(--series-official)' }}>
          <span className="legend__swatch legend__swatch--dashed" />
          <span style={{ color: 'var(--text-secondary)' }}>한국관광공사 집중률 기준선</span>
        </li>
      </ul>

      <svg
        className="chart"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`${forecast.festival.title} 일별 방문객 예측 추이`}
      >
        {/* 축제 기간 음영 */}
        {festIdx.length > 0 && (
          <>
            <rect
              x={bandStart}
              y={M.top}
              width={Math.max(2, bandEnd - bandStart)}
              height={PLOT_H}
              fill="var(--band-fill)"
            />
            <text
              x={(bandStart + bandEnd) / 2}
              y={M.top - 9}
              textAnchor="middle"
              fontSize="13"
              fontWeight="600"
              fill="var(--text-muted)"
              style={HALO}
            >
              축제 기간
            </text>
          </>
        )}

        {/* 그리드 */}
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={M.left}
              x2={M.left + PLOT_W}
              y1={y(t)}
              y2={y(t)}
              stroke="var(--grid)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <text
              x={M.left - 10}
              y={y(t) + 4}
              textAnchor="end"
              fontSize="12.5"
              fill="var(--text-muted)"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {manTick(t)}
            </text>
          </g>
        ))}

        {/* 기준선(축) */}
        <line
          x1={M.left}
          x2={M.left + PLOT_W}
          y1={M.top + PLOT_H}
          y2={M.top + PLOT_H}
          stroke="var(--axis)"
          strokeWidth="1"
        />

        {/* x축 레이블 */}
        {[...labelIdx]
          .sort((a, b) => a - b)
          .map((i) => (
            <text
              key={i}
              x={x(i)}
              y={M.top + PLOT_H + 19}
              textAnchor="middle"
              fontSize="12.5"
              fontWeight={dateTone(days[i].d) ? 700 : undefined}
              fill={
                dateTone(days[i].d) === 'sat'
                  ? 'var(--day-sat)'
                  : dateTone(days[i].d)
                    ? 'var(--day-sun)'
                    : 'var(--text-muted)'
              }
            >
              {`${Number(days[i].d.slice(4, 6))}/${Number(days[i].d.slice(6, 8))}`}
            </text>
          ))}

        {/* 공사 기준선 */}
        {baselineSegments.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="var(--series-official)"
            strokeWidth="1.75"
            strokeDasharray="5 4"
            strokeLinecap="round"
          />
        ))}

        {/* 미리페스타 예측 */}
        <path
          d={predictedPath}
          fill="none"
          stroke="var(--series-mirifesta)"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* 직접 레이블 — 두 선의 끝값이 비슷하면 글자가 포개지므로 최소 간격을 두고 위아래로 민다 */}
        {(() => {
          const hasBase = lastBaselineIdx >= 0 && days[lastBaselineIdx].baseline != null
          let yMine = y(days[n - 1].predicted) + 4
          let yBase = hasBase ? y(days[lastBaselineIdx].baseline!) + 4 : Number.NaN
          if (hasBase && x(lastBaselineIdx) > x(n - 1) - 60) {
            const MIN_GAP = 17
            const gap = yBase - yMine
            if (Math.abs(gap) < MIN_GAP) {
              const push = (MIN_GAP - Math.abs(gap)) / 2
              if (gap >= 0) {
                yMine -= push
                yBase += push
              } else {
                yMine += push
                yBase -= push
              }
            }
          }
          return (
            <>
              <text
                x={x(n - 1) + 8}
                y={yMine}
                fontSize="13"
                fontWeight="650"
                fill="var(--series-mirifesta)"
                style={HALO}
              >
                미리페스타
              </text>
              {hasBase && (
                <text
                  x={x(lastBaselineIdx) + 8}
                  y={yBase}
                  fontSize="13"
                  fontWeight="650"
                  fill="var(--series-official)"
                  style={HALO}
                >
                  관광공사 기준선
                </text>
              )}
            </>
          )
        })()}

        {/* 피크 표시 — 혼잡 등급을 색으로 함께 알린다 */}
        {(() => {
          const lv = days[peakIdx].level
          const tone =
            lv === 'critical'
              ? 'var(--critical)'
              : lv === 'high'
                ? 'var(--serious)'
                : lv === 'normal'
                  ? 'var(--warning)'
                  : 'var(--good)'
          return (
            <>
              <circle
                cx={x(peakIdx)}
                cy={y(days[peakIdx].predicted)}
                r="9"
                fill={tone}
                opacity="0.22"
              />
              <circle
                cx={x(peakIdx)}
                cy={y(days[peakIdx].predicted)}
                r="5"
                fill={tone}
                stroke="var(--surface)"
                strokeWidth="2"
              />
              {(() => {
                /* 텍스트에 흰 테두리를 두르는 대신, 흰 상자 안에 넣는다.
                   상자 폭은 글자 수로 어림한다 — 한글 0.95em, 숫자·기호 0.6em (13px 기준). */
                const d = days[peakIdx]
                const label =
                  lv === 'critical'
                    ? '위험'
                    : lv === 'high'
                      ? '주의'
                      : lv === 'normal'
                        ? '보통'
                        : '여유'
                const text = `${label} ${d.congestion}% · ${d.predicted.toLocaleString('ko-KR')}명`
                const em = 13
                const width =
                  [...text].reduce((a, ch) => a + (/[가-힣]/.test(ch) ? 0.95 : 0.6) * em, 0) +
                  em * 1.6 +
                  14 // 앞의 색점 자리
                const h = 24
                const cx = x(peakIdx)
                const cy = y(d.predicted) - 16 - h / 2
                // 차트 밖으로 나가지 않게 좌우로 민다
                const bx = Math.min(M.left + PLOT_W - width, Math.max(M.left, cx - width / 2))
                return (
                  <g>
                    <rect
                      x={bx}
                      y={cy - h / 2}
                      width={width}
                      height={h}
                      rx="6"
                      fill="var(--surface)"
                      stroke="var(--border)"
                      strokeWidth="1"
                    />
                    <circle cx={bx + 12} cy={cy} r="4" fill={tone} />
                    <text
                      x={bx + 21}
                      y={cy + 4.5}
                      fontSize={em}
                      fontWeight="700"
                      fill="var(--text-primary)"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {text}
                    </text>
                  </g>
                )
              })()}
            </>
          )
        })()}

        {/* 크로스헤어 */}
        {hovered && (
          <>
            <line
              x1={x(hover!)}
              x2={x(hover!)}
              y1={M.top}
              y2={M.top + PLOT_H}
              stroke="var(--axis)"
              strokeWidth="1"
            />
            <circle
              cx={x(hover!)}
              cy={y(hovered.predicted)}
              r="4.5"
              fill="var(--series-mirifesta)"
              stroke="var(--surface)"
              strokeWidth="2"
            />
            {hovered.baseline != null && (
              <circle
                cx={x(hover!)}
                cy={y(hovered.baseline)}
                r="4.5"
                fill="var(--series-official)"
                stroke="var(--surface)"
                strokeWidth="2"
              />
            )}
          </>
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

      {hovered && (
        <div
          className="tooltip"
          style={{
            left: `${((x(hover!) / W) * 100).toFixed(2)}%`,
            top: `${((y(Math.max(hovered.predicted, hovered.baseline ?? 0)) / H) * 100).toFixed(2)}%`,
            marginTop: '18px',
          }}
        >
          <div className="tooltip__date">
            {formatKoreanFull(hovered.d)}
            {hovered.isFestival && ' · 축제'}
          </div>
          <div className="tooltip__row">
            <span className="tooltip__key">
              <span className="tooltip__dot" style={{ background: 'var(--series-mirifesta)' }} />
              미리페스타
            </span>
            <b>{manCount(hovered.predicted)} 명</b>
          </div>
          {hovered.baseline != null && (
            <div className="tooltip__row">
              <span className="tooltip__key">
                <span className="tooltip__dot" style={{ background: 'var(--series-official)' }} />
                관광공사 기준선
              </span>
              <b>{manCount(hovered.baseline)} 명</b>
            </div>
          )}
          <div className="tooltip__row">
            <span className="tooltip__key">수용 한계 대비</span>
            <b>{hovered.congestion}%</b>
          </div>
        </div>
      )}

      {/* 색에만 의존하지 않도록 표 형태로도 제공 */}
      <details style={{ marginTop: 12 }}>
        <summary style={{ fontSize: 12.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
          표로 보기
        </summary>
        <div style={{ maxHeight: 260, overflowY: 'auto', marginTop: 8 }}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">날짜</th>
                <th scope="col">요일</th>
                <th scope="col">미리페스타</th>
                <th scope="col">관광공사 기준선</th>
                <th scope="col">수용 한계 대비</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.d}>
                  <td>
                    {`${Number(d.d.slice(4, 6))}/${Number(d.d.slice(6, 8))}`}
                    {d.isFestival && ' ●'}
                  </td>
                  <td>{DOW_LABEL[d.dow]}</td>
                  <td>{d.predicted.toLocaleString('ko-KR')}</td>
                  <td>{d.baseline != null ? d.baseline.toLocaleString('ko-KR') : '—'}</td>
                  <td>{d.congestion}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
