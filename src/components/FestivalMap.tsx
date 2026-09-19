import { useEffect, useMemo, useState } from 'react'
import type { CongestionLevel, Festival, FestivalSummary } from '../types'
import { formatKorean } from '../lib/date'
import { manCount } from '../lib/format'

/**
 * 전국 축제 혼잡도 점지도.
 *
 * '지도 히트맵'을 만들지 않은 이유 —
 * 보유한 방문자 데이터는 시군구 단위 일별 합계뿐이라 축제장 안팎의 공간 분포를 알 수 없다.
 * 면을 색으로 칠하면 그 안 어디가 붐비는지 아는 것처럼 보인다. 그래서 점만 찍는다.
 * 점 하나 = 축제 하나. 색 = 그 축제 피크일의 혼잡도(수용 한계 대비). 크기 = 축제가 끌어오는 추가 방문객.
 *
 * 외곽선은 통계청 행정구역경계(2013)를 간략화한 것으로, 지도 타일 서버를 부르지 않는다.
 * 화면이 외부 API 호출 없이 동작해야 한다는 구조를 여기서도 지킨다.
 */

interface KoreaOutline {
  source: string
  features: { name: string; code: string; polys: number[][][][] }[]
}

// 경위도 → 화면. 위도 36° 부근에서 경도 1° 는 위도 1° 의 약 0.81 배 길이다.
const LNG_MIN = 125.6
const LNG_MAX = 129.7
const LAT_MIN = 33.1
const LAT_MAX = 38.65
const COS_LAT = Math.cos((36 * Math.PI) / 180)
const W = 520
const H = Math.round((W * (LAT_MAX - LAT_MIN)) / ((LNG_MAX - LNG_MIN) * COS_LAT))
const PAD = 8

function project(lng: number, lat: number): [number, number] {
  const x = PAD + ((lng - LNG_MIN) / (LNG_MAX - LNG_MIN)) * (W - PAD * 2)
  const y = PAD + ((LAT_MAX - lat) / (LAT_MAX - LAT_MIN)) * (H - PAD * 2)
  return [x, y]
}

const LEVEL_LABEL: Record<CongestionLevel, string> = {
  low: '여유',
  normal: '보통',
  high: '주의',
  critical: '위험',
}
const LEVEL_ORDER: CongestionLevel[] = ['critical', 'high', 'normal', 'low']
// 그리는 순서 — 위험한 점이 위에 오도록 여유 → 위험 순으로 그린다
const DRAW_ORDER: Record<CongestionLevel, number> = {
  low: 0,
  normal: 1,
  high: 2,
  critical: 3,
}

/* SVG 텍스트에는 배경을 줄 수 없어 글자 테두리를 배경색으로 먼저 칠한다 */
const HALO = {
  paintOrder: 'stroke fill' as const,
  stroke: 'var(--surface)',
  strokeWidth: 4,
  strokeLinejoin: 'round' as const,
}

/** 추가 방문객 수 → 반지름. 제곱근으로 눌러 큰 축제가 지도를 덮지 않게 한다 */
function radiusOf(uplift: number | undefined): number {
  if (uplift == null || uplift <= 0) return 3.5
  return Math.min(11, 4 + Math.sqrt(uplift / 10_000) * 0.9)
}

/**
 * 같은 시군구의 축제는 좌표가 거의 같아 점이 포개진다. 포개지면 아래 점은 볼 수도 누를 수도 없다.
 * 가까운 점끼리 묶어 작은 고리 모양으로 벌려 놓는다. 위치가 몇 픽셀 어긋나지만
 * 이 지도는 '어느 시군구인가'까지만 말하면 되므로 잃는 정보가 없다.
 */
function spreadOverlaps(list: Dot[]) {
  const CELL = 9
  const groups = new Map<string, Dot[]>()
  for (const d of list) {
    const key = `${Math.round(d.x / CELL)}:${Math.round(d.y / CELL)}`
    const g = groups.get(key)
    if (g) g.push(d)
    else groups.set(key, [d])
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue
    // 원래 좌표의 무게중심을 두고, 그 둘레에 균등하게 놓는다
    const cx = g.reduce((a, d) => a + d.x, 0) / g.length
    const cy = g.reduce((a, d) => a + d.y, 0) / g.length
    const maxR = Math.max(...g.map((d) => d.r))
    const ring =
      g.length === 2 ? maxR + 1 : Math.max(maxR + 3, (g.length * (maxR * 2 + 2)) / (2 * Math.PI))
    g.sort((a, b) => a.f.title.localeCompare(b.f.title, 'ko'))
    g.forEach((d, i) => {
      const t = (i / g.length) * Math.PI * 2 - Math.PI / 2
      d.x = cx + Math.cos(t) * ring
      d.y = cy + Math.sin(t) * ring
    })
  }
}

interface Dot {
  f: Festival
  s?: FestivalSummary
  x: number
  y: number
  r: number
  level: CongestionLevel | 'none'
}

export function FestivalMap({
  festivals,
  summary,
  selectedId,
  onSelect,
}: {
  festivals: Festival[]
  summary?: Record<string, FestivalSummary>
  selectedId: string
  onSelect: (id: string) => void
}) {
  const [outline, setOutline] = useState<KoreaOutline | null>(null)
  const [outlineFailed, setOutlineFailed] = useState(false)
  const [hover, setHover] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch(`${import.meta.env.BASE_URL}data/korea.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: KoreaOutline) => alive && setOutline(j))
      .catch(() => alive && setOutlineFailed(true))
    return () => {
      alive = false
    }
  }, [])

  const dots = useMemo<Dot[]>(() => {
    const list: Dot[] = []
    for (const f of festivals) {
      if (!Number.isFinite(f.lat) || !Number.isFinite(f.lng)) continue
      if (f.lng < LNG_MIN || f.lng > LNG_MAX || f.lat < LAT_MIN || f.lat > LAT_MAX) continue
      const s = summary?.[f.id]
      const [x, y] = project(f.lng, f.lat)
      list.push({
        f,
        s,
        x,
        y,
        r: radiusOf(s?.upliftVisitors),
        level: s?.peakLevel ?? 'none',
      })
    }
    spreadOverlaps(list)
    list.sort((a, b) => {
      const da = a.level === 'none' ? -1 : DRAW_ORDER[a.level]
      const db = b.level === 'none' ? -1 : DRAW_ORDER[b.level]
      return da - db || b.r - a.r
    })
    return list
  }, [festivals, summary])

  const counts = useMemo(() => {
    const c: Record<string, number> = {
      critical: 0,
      high: 0,
      normal: 0,
      low: 0,
      none: 0,
    }
    for (const d of dots) c[d.level]++
    return c
  }, [dots])

  const outlinePath = useMemo(() => {
    if (!outline) return ''
    const parts: string[] = []
    for (const feat of outline.features) {
      for (const poly of feat.polys) {
        for (const ring of poly) {
          const seg = ring.map(([lng, lat], i) => {
            const [x, y] = project(lng, lat)
            return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
          })
          parts.push(seg.join('') + 'Z')
        }
      }
    }
    return parts.join('')
  }, [outline])

  const active = dots.find((d) => d.f.id === (hover ?? selectedId)) ?? null
  const selected = dots.find((d) => d.f.id === selectedId) ?? null

  return (
    <div className="map">
      <div className="map__stage">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="map__svg"
          role="img"
          aria-label={`전국 축제 ${dots.length}건의 위치와 피크 혼잡도. 위험 ${counts.critical}건, 주의 ${counts.high}건, 보통 ${counts.normal}건, 여유 ${counts.low}건.`}
        >
          {outlinePath && <path d={outlinePath} className="map__land" />}
          {!outline && !outlineFailed && (
            <text x={W / 2} y={H / 2} textAnchor="middle" className="map__note">
              지도 외곽선을 불러오는 중…
            </text>
          )}

          {dots.map((d) => {
            const isSel = d.f.id === selectedId
            const isHover = d.f.id === hover
            return (
              <g key={d.f.id}>
                {isSel && <circle cx={d.x} cy={d.y} r={d.r + 5} className="map__ring" />}
                <circle
                  cx={d.x}
                  cy={d.y}
                  r={isHover ? d.r + 1.5 : d.r}
                  className={`map__dot map__dot--${d.level}`}
                  tabIndex={0}
                  role="button"
                  aria-label={`${d.f.title} · ${d.f.signguNm} · ${
                    d.s
                      ? `피크 혼잡도 ${d.s.peakCongestion}% (${LEVEL_LABEL[d.s.peakLevel]})`
                      : '요약 없음'
                  }`}
                  aria-pressed={isSel}
                  onMouseEnter={() => setHover(d.f.id)}
                  onMouseLeave={() => setHover((h) => (h === d.f.id ? null : h))}
                  onFocus={() => setHover(d.f.id)}
                  onBlur={() => setHover((h) => (h === d.f.id ? null : h))}
                  onClick={() => onSelect(d.f.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelect(d.f.id)
                    }
                  }}
                />
              </g>
            )
          })}

          {/* 선택한 축제의 이름은 항상 지도 위에 남긴다 */}
          {selected && (
            <text
              x={selected.x}
              y={selected.y - selected.r - 8}
              textAnchor="middle"
              className="map__label"
              style={HALO}
            >
              {selected.f.title}
            </text>
          )}
        </svg>

        {/* 마우스를 올린(또는 선택한) 축제의 요약. 지도 안에 겹쳐 두면 가리므로 옆에 고정한다. */}
        <div className="map__side">
          <ul className="map__legend" aria-label="범례">
            {LEVEL_ORDER.map((lv) => (
              <li key={lv}>
                <span className={`map__swatch map__swatch--${lv}`} aria-hidden="true" />
                <span className="map__legend-label">{LEVEL_LABEL[lv]}</span>
                <span className="map__legend-count">{counts[lv]}</span>
              </li>
            ))}
            {counts.none > 0 && (
              <li>
                <span className="map__swatch map__swatch--none" aria-hidden="true" />
                <span className="map__legend-label">요약 없음</span>
                <span className="map__legend-count">{counts.none}</span>
              </li>
            )}
          </ul>

          {active ? (
            <div className="map__card" aria-live="polite">
              <strong className="map__card-title">{active.f.title}</strong>
              <span className="map__card-meta">
                {active.f.signguNm} · {formatKorean(active.f.start)}~{formatKorean(active.f.end)}
              </span>
              {active.s ? (
                <dl className="map__card-stats">
                  <div>
                    <dt>피크 혼잡도</dt>
                    <dd>
                      <span className={`map__chip map__chip--${active.s.peakLevel}`}>
                        {LEVEL_LABEL[active.s.peakLevel]}
                      </span>{' '}
                      {active.s.peakCongestion}%
                    </dd>
                  </div>
                  <div>
                    <dt>축제로 늘어나는 방문</dt>
                    <dd>
                      {active.s.upliftVisitors > 0
                        ? `+${manCount(active.s.upliftVisitors)} 명 (×${active.s.upliftFactor.toFixed(2)})`
                        : '감지되지 않음'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <span className="map__card-meta">방문자 데이터가 부족해 요약이 없습니다.</span>
              )}
              {active.f.id !== selectedId && (
                <button
                  type="button"
                  className="map__card-btn"
                  onClick={() => onSelect(active.f.id)}
                >
                  이 축제 보기
                </button>
              )}
            </div>
          ) : (
            <p className="map__hint">
              점 위에 마우스를 올리면 요약이, 누르면 그 축제의 예측이 열립니다.
            </p>
          )}
        </div>
      </div>

      <ul className="method method__list">
        <li>
          점 하나 = 축제 하나. <strong>색</strong> = 피크일의 혼잡도(수용 한계 대비) ·{' '}
          <strong>크기</strong> = 축제가 평소보다 더 끌어오는 방문객 규모
        </li>
        <li>
          면을 색으로 칠하는 히트맵을 쓰지 않은 이유 — 보유 데이터는 시군구 단위 일별 합계라 축제장
          안팎의 공간 분포를 알 수 없습니다. 아는 만큼만 그립니다
        </li>
        <li>
          위치는 한국관광공사 TourAPI가 제공하는 축제 좌표 · 외곽선은 통계청 행정구역경계(2013)
          간략화본으로, 지도 서버를 호출하지 않습니다
        </li>
      </ul>
    </div>
  )
}
