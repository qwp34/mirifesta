import { useEffect, useMemo, useRef, useState } from 'react'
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
 * 외곽선은 통계청 행정구역경계 시도(2018)를 간략화한 것으로, 지도 타일 서버를 부르지 않는다.
 * 2018년 이후 시도 경계는 바뀐 적이 없다(강원·전북의 특별자치도 전환은 명칭 변경).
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
const MAX_ZOOM = 8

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
  printing = false,
  printView = 'all',
  onZoomChange,
  onSelect,
}: {
  festivals: Festival[]
  summary?: Record<string, FestivalSummary>
  selectedId: string
  /** 인쇄 중 — 확대 없이도 겹치지 않는 범위에서 최대한 많은 축제 이름을 적는다 */
  printing?: boolean
  /** 인쇄 범위 — 전국 전체(all)로 되돌릴지, 지금 확대한 범위(current)를 그대로 찍을지 */
  printView?: 'all' | 'current'
  /** 확대 여부를 바깥에 알린다(인쇄 대화상자의 선택지용) */
  onZoomChange?: (zoomed: boolean) => void
  onSelect: (id: string) => void
}) {
  const [outline, setOutline] = useState<KoreaOutline | null>(null)
  const [outlineFailed, setOutlineFailed] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  // 휠 안내 — Ctrl 없이 휠을 굴리면 페이지가 그대로 스크롤되고, 지도 위에 안내를 잠깐 띄운다.
  // 휠을 그냥 막아 두면 "줌 버튼은 있는데 휠은 왜 안 되지?" 가 된다. 막은 게 아니라 제어한 것임을 보여 준다.
  const [wheelHint, setWheelHint] = useState(false)
  // 점 180개를 전부 Tab 순서에 넣으면 지도를 지나가는 데 Tab 180번이 걸린다.
  // 한 점만 Tab 에 잡히고, 나머지는 화살표로 옮겨 다닌다 (roving tabindex).
  const [rovingId, setRovingId] = useState<string | null>(null)
  const dotRefs = useRef<Map<string, SVGCircleElement>>(new Map())
  const hintTimer = useRef<number | null>(null)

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

  // 화살표 이동 순서 — 그리기 순서(등급별)가 아니라 이름순. 예측 가능해야 길을 잃지 않는다
  const keyOrder = useMemo(
    () => [...dots].sort((a, b) => a.f.title.localeCompare(b.f.title, 'ko')).map((d) => d.f.id),
    [dots],
  )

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

  /* 이름표. 확대(×2.5 이상)하거나 인쇄할 때, 겹치지 않는 것만 골라 적는다.
     추가 방문객이 큰 축제부터 자리를 잡고, 이미 놓인 이름표·점과 부딪히면 건너뛴다.
     선택한 축제는 항상 첫 순서라 절대 빠지지 않는다. */
  const LABEL_ZOOM = 2.5

  /* ── 확대·이동 ──
     수도권처럼 점이 몰린 곳은 기본 배율에서 구분이 안 된다. 휠로 확대, 끌어서 이동, 버튼으로도 조작.
     라이브러리 없이 viewBox 만 바꾼다. 점의 반지름과 글자는 배율로 나눠 화면 크기를 유지하므로,
     확대하면 점 사이 간격만 벌어져 겹친 점이 풀린다. */
  const svgRef = useRef<SVGSVGElement>(null)
  const [view, setView] = useState({ x: 0, y: 0, w: W, h: H })
  const k = W / view.w // 배율
  const drag = useRef<{ sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(
    null,
  )

  const clampView = (v: { x: number; y: number; w: number; h: number }) => {
    const w = Math.min(W, Math.max(W / MAX_ZOOM, v.w))
    const h = (w * H) / W
    return {
      w,
      h,
      x: Math.min(W - w, Math.max(0, v.x)),
      y: Math.min(H - h, Math.max(0, v.y)),
    }
  }
  const zoomAt = (factor: number, px?: number, py?: number) =>
    setView((v) => {
      const cx = px ?? v.x + v.w / 2
      const cy = py ?? v.y + v.h / 2
      const w = v.w / factor
      const h = v.h / factor
      // 커서 아래 지점이 제자리에 남도록 원점을 옮긴다
      return clampView({ w, h, x: cx - (cx - v.x) / factor, y: cy - (cy - v.y) / factor })
    })
  const toSvgPoint = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current
    if (!svg) return null
    const r = svg.getBoundingClientRect()
    return {
      x: view.x + ((e.clientX - r.left) / r.width) * view.w,
      y: view.y + ((e.clientY - r.top) / r.height) * view.h,
    }
  }

  // React 의 onWheel 은 passive 라 preventDefault 가 안 먹는다 — 직접 건다
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (e: WheelEvent) => {
      // Ctrl(맥은 ⌘)+휠만 확대. 그 외 휠은 페이지 스크롤로 흘려보내고 안내만 띄운다 — 구글 지도 임베드와 같은 규약
      if (!e.ctrlKey && !e.metaKey) {
        setWheelHint(true)
        if (hintTimer.current) window.clearTimeout(hintTimer.current)
        hintTimer.current = window.setTimeout(() => setWheelHint(false), 1600)
        return
      }
      e.preventDefault()
      const p = toSvgPoint(e)
      if (!p) return
      zoomAt(e.deltaY < 0 ? 1.25 : 1 / 1.25, p.x, p.y)
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view])

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return
    drag.current = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current
    if (!d) return
    const r = e.currentTarget.getBoundingClientRect()
    const dx = ((e.clientX - d.sx) / r.width) * view.w
    const dy = ((e.clientY - d.sy) / r.height) * view.h
    if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 3) d.moved = true
    if (d.moved) setView((v) => clampView({ ...v, x: d.vx - dx, y: d.vy - dy }))
  }
  // pointerup 뒤에 click 이 오므로, 끌었는지 여부를 한 박자 남겨 둔다
  const lastMoved = useRef(false)
  const onPointerUp = () => {
    lastMoved.current = drag.current?.moved === true
    drag.current = null
  }
  const suppressClick = () => lastMoved.current

  // 인쇄는 전국 전체를 한 장에 — 확대해 둔 상태였어도 전체 보기로 되돌린다
  useEffect(() => {
    if (printing && printView === 'all') setView({ x: 0, y: 0, w: W, h: H })
  }, [printing, printView])
  useEffect(() => {
    onZoomChange?.(k > 1.01)
  }, [k, onZoomChange])

  const labels = useMemo(() => {
    const full = printing && printView === 'all'
    const showAll = printing || k >= LABEL_ZOOM
    // 인쇄는 글자를 조금 작게(9) — 종이가 화면보다 크고, 이름표가 많이 들어간다
    const size = printing ? 9 / k : 13 / k
    const charW = size * 0.92 // 한글 글자폭 근사 (viewBox 단위)
    const order = [...dots].sort((a, b) => {
      if (a.f.id === selectedId) return -1
      if (b.f.id === selectedId) return 1
      return (b.s?.upliftVisitors ?? 0) - (a.s?.upliftVisitors ?? 0)
    })
    const placed: { x1: number; y1: number; x2: number; y2: number }[] = []
    // 점 자체도 장애물 — 이름표가 다른 점을 덮지 않게
    const dotBoxes = dots.map((d) => ({
      x1: d.x - d.r / k,
      y1: d.y - d.r / k,
      x2: d.x + d.r / k,
      y2: d.y + d.r / k,
    }))
    const hits = (b: (typeof placed)[number]) =>
      placed.some((p) => !(b.x2 < p.x1 || b.x1 > p.x2 || b.y2 < p.y1 || b.y1 > p.y2)) ||
      dotBoxes.some((p) => !(b.x2 < p.x1 || b.x1 > p.x2 || b.y2 < p.y1 || b.y1 > p.y2))
    const out: { d: Dot; size: number }[] = []
    for (const d of order) {
      const isSel = d.f.id === selectedId
      if (!isSel && !showAll) continue
      // 화면 밖 점은 건너뛴다 (인쇄는 전체 지도라 전부 안)
      if (!full && (d.x < view.x || d.x > view.x + view.w || d.y < view.y || d.y > view.y + view.h))
        continue
      const w = d.f.title.length * charW
      const yTop = d.y - (d.r + 8) / k - size
      const box = { x1: d.x - w / 2, y1: yTop, x2: d.x + w / 2, y2: yTop + size * 1.1 }
      // 지도 밖으로 잘리는 이름표는 적지 않는다
      if (!isSel && (box.x1 < view.x || box.x2 > view.x + view.w)) continue
      if (!isSel && hits(box)) continue
      placed.push(box)
      out.push({ d, size })
    }
    return out
  }, [dots, k, view, selectedId, printing, printView])

  return (
    <div className="map">
      <div className="map__stage">
        <div className="map__frame">
          <svg
            ref={svgRef}
            viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
            className={`map__svg${k > 1 ? ' map__svg--zoomed' : ''}`}
            role="img"
            aria-label={`전국 축제 ${dots.length}건의 위치와 피크 혼잡도. 위험 ${counts.critical}건, 주의 ${counts.high}건, 보통 ${counts.normal}건, 여유 ${counts.low}건.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={(e) => {
              const p = toSvgPoint(e)
              if (p) zoomAt(1.6, p.x, p.y)
            }}
          >
            {outlinePath && (
              <path d={outlinePath} className="map__land" style={{ strokeWidth: 0.8 / k }} />
            )}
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
                  {isSel && (
                    <circle
                      cx={d.x}
                      cy={d.y}
                      r={(d.r + 5) / k}
                      className="map__ring"
                      style={{ strokeWidth: 2 / k }}
                    />
                  )}
                  <circle
                    cx={d.x}
                    cy={d.y}
                    r={(isHover ? d.r + 1.5 : d.r) / k}
                    style={{ strokeWidth: 1.2 / k }}
                    className={`map__dot map__dot--${d.level}`}
                    ref={(el) => {
                      if (el) dotRefs.current.set(d.f.id, el)
                      else dotRefs.current.delete(d.f.id)
                    }}
                    tabIndex={(rovingId ?? selectedId) === d.f.id ? 0 : -1}
                    role="button"
                    aria-label={`${d.f.title} · ${d.f.signguNm} · ${
                      d.s
                        ? `피크 혼잡도 ${d.s.peakCongestion}% (${LEVEL_LABEL[d.s.peakLevel]})`
                        : '요약 없음'
                    }`}
                    aria-pressed={isSel}
                    onMouseEnter={() => setHover(d.f.id)}
                    onMouseLeave={() => setHover((h) => (h === d.f.id ? null : h))}
                    onFocus={() => {
                      setHover(d.f.id)
                      setRovingId(d.f.id)
                    }}
                    onBlur={() => setHover((h) => (h === d.f.id ? null : h))}
                    onClick={() => {
                      if (!suppressClick()) onSelect(d.f.id)
                    }}
                    onKeyDown={(e) => {
                      // 좌우·상하 화살표로 이웃 점(이름순)으로 초점 이동. Home/End 는 처음·끝.
                      const step =
                        e.key === 'ArrowRight' || e.key === 'ArrowDown'
                          ? 1
                          : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
                            ? -1
                            : 0
                      if (step !== 0 || e.key === 'Home' || e.key === 'End') {
                        e.preventDefault()
                        const idx = keyOrder.indexOf(d.f.id)
                        const next =
                          e.key === 'Home'
                            ? 0
                            : e.key === 'End'
                              ? keyOrder.length - 1
                              : (idx + step + keyOrder.length) % keyOrder.length
                        dotRefs.current.get(keyOrder[next])?.focus()
                        return
                      }
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onSelect(d.f.id)
                      }
                    }}
                  />
                </g>
              )
            })}

            {/* 선택한 축제의 이름은 항상 지도 위에 남기고, 확대·인쇄 시엔 겹치지 않는 이웃도 적는다 */}
            {labels.map((l) => (
              <text
                key={l.d.f.id}
                x={l.d.x}
                y={l.d.y - (l.d.r + 8) / k}
                textAnchor="middle"
                className={`map__label${l.d.f.id === selectedId ? ' map__label--selected' : ''}`}
                style={{ ...HALO, fontSize: l.size, strokeWidth: 4 / k }}
              >
                {l.d.f.title}
              </text>
            ))}
          </svg>
          <div className="map__zoom" role="group" aria-label="지도 확대·축소">
            <button type="button" onClick={() => zoomAt(1.5)} aria-label="확대">
              +
            </button>
            <button type="button" onClick={() => zoomAt(1 / 1.5)} aria-label="축소">
              −
            </button>
            <button
              type="button"
              onClick={() => setView({ x: 0, y: 0, w: W, h: H })}
              aria-label="전체 보기"
              disabled={k === 1}
            >
              ⟲
            </button>
          </div>
          {k > 1 && <span className="map__zoom-badge">×{k.toFixed(1)}</span>}
          <div
            className={`map__wheel-hint${wheelHint ? ' map__wheel-hint--on' : ''}`}
            role="status"
            aria-live="polite"
            aria-hidden={!wheelHint}
          >
            {wheelHint && (
              <span>
                지도를 확대·축소하려면 <kbd>Ctrl</kbd> 키를 누른 채 스크롤하세요
              </span>
            )}
          </div>
        </div>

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
              점 위에 마우스를 올리면 요약이, 누르면 그 축제의 예측이 열립니다. 휠 또는 + 버튼으로
              확대하고 끌어서 이동할 수 있습니다.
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
          위치는 한국관광공사 TourAPI가 제공하는 축제 좌표 · 외곽선은 통계청 행정구역경계 시도(2018)
          간략화본으로, 이후 시도 경계 변동이 없어 현행과 동일 · 지도 서버를 호출하지 않습니다
        </li>
      </ul>
    </div>
  )
}
