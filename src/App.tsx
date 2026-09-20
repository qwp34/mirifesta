import { useEffect, useMemo, useRef, useState } from 'react'
import { prefersReducedMotion } from './lib/motion'
import { haversineKm, locate, type LatLng } from './lib/geo'
import type { Backtest, DataBundle, VisitorSeries } from './types'
import { buildForecast, isUpliftDetected } from './lib/forecast'
import type { Brief } from './lib/report'
import { buildReport, buildBrief, briefLevel, DEFAULT_STAFF_PER_1000 } from './lib/report'
import { BriefPanel } from './components/BriefPanel'
import { SourcesPanel } from './components/SourcesPanel'
import { SourcesDialog, SourcesButton, type SourcesRequest } from './components/SourcesDialog'
import { SectionNav } from './components/SectionNav'
import { analyzeTrend } from './lib/trends'
import { manCount } from './lib/format'
import { TrendPanel } from './components/TrendPanel'
import { formatKoreanFull } from './lib/date'
import { FestivalPicker } from './components/FestivalPicker'
import { KpiRow } from './components/KpiRow'
import { ForecastChart } from './components/ForecastChart'
import { CongestionCalendar } from './components/CongestionCalendar'
import { ActionReport } from './components/ActionReport'
import { DashboardSkeleton, EmptyState } from './components/Placeholders'
import { AccuracyPanel } from './components/AccuracyPanel'
import { FestivalMap } from './components/FestivalMap'
import { SectionIcon } from './components/SectionIcon'
import { PrintDialog } from './components/PrintDialog'
import { useReveal } from './lib/reveal'

const DEFAULT_BUDGET = 300_000_000

export default function App() {
  const [bundle, setBundle] = useState<DataBundle | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState('')
  // 사용자가 직접 고른 뒤에는 위치가 늦게 도착해도 선택을 바꾸지 않는다
  const userPicked = useRef(false)
  const pickFestival = (id: string) => {
    userPicked.current = true
    setSelectedId(id)
  }
  // 접속 위치. 첫 화면에서 한 번 묻고, 허용되면 가장 가까운 축제를 기본 선택한다.
  // 거부·미지원이면 null 로 남고 아래 기본 선택(추가 방문객 순)이 그대로 쓰인다.
  const [origin, setOrigin] = useState<LatLng | null>(null)
  // 브라우저 권한 창이 떠 있는 동안 '왜 묻는지' 한 줄을 사이드바에 보여 준다 — 응답이 오면 사라진다
  const [geoAsking, setGeoAsking] = useState(true)
  useEffect(() => {
    let alive = true
    locate().then((r) => {
      if (!alive) return
      if (r.ok) setOrigin(r.at)
      setGeoAsking(false)
    })
    return () => {
      alive = false
    }
  }, [])
  // 입력 필드는 문자열로 들고 있는다. 숫자로 강제하면 지우는 순간 기본값이 되살아나
  // 사용자가 값을 비울 수 없다. 계산에 쓸 때만 숫자로 바꾼다.
  const [budgetInput, setBudgetInput] = useState(String(DEFAULT_BUDGET / 100_000_000))
  const [staffInput, setStaffInput] = useState(String(DEFAULT_STAFF_PER_1000))
  // 수용 한계(만 명). 비워두면 과거 실적으로 추정한다 — 담당자가 자기 숫자를 아는 경우에만 쓴다.
  // null = 아직 손대지 않음(추정치를 그대로 보여 줌) · '' = 지운 상태(빈 칸 유지, 계산은 추정치)
  const [capacityInput, setCapacityInput] = useState<string | null>(null)
  const [sources, setSources] = useState<SourcesRequest | null>(null)
  // 인쇄 항목 선택. printOff 에 든 섹션은 data-print="off" 가 붙어 종이에서 빠진다.
  const [printOpen, setPrintOpen] = useState(false)
  const [printOff, setPrintOff] = useState<Set<string>>(new Set())
  const [printing, setPrinting] = useState(false)
  const [printMapView, setPrintMapView] = useState<'all' | 'current'>('all')
  // 지도가 확대돼 있는지 — FestivalMap 이 알려 준다
  const [mapZoomed, setMapZoomed] = useState(false)
  const printAttr = (id: string) => (printOff.has(id) ? 'off' : undefined)
  useEffect(() => {
    const clear = () => {
      setPrintOff(new Set())
      setPrinting(false)
    }
    window.addEventListener('afterprint', clear)
    return () => window.removeEventListener('afterprint', clear)
  }, [])
  // 방문자 원자료는 시군구 1곳당 약 52KB 다. 전국을 한꺼번에 받으면 첫 화면이 몇 MB를 기다린다.
  // 그래서 선택한 축제의 시군구만 받아 캐시에 쌓는다. 한 번 받은 곳은 다시 받지 않는다.
  const [seriesCache, setSeriesCache] = useState<Record<string, VisitorSeries>>({})
  const [loadingCd, setLoadingCd] = useState<string | null>(null)
  const [seriesError, setSeriesError] = useState<string | null>(null)
  // 예측 정확도 검증 결과. 작아서(수 KB) 첫 로딩에 같이 받는다. 없으면 패널만 빠진다.
  const [backtest, setBacktest] = useState<Backtest | null>(null)

  // 빈 문자열·NaN 은 0 으로 떨어뜨려 아래 계산이 NaN 으로 번지지 않게 한다
  const toNumber = (v: string) => {
    const n = Number(v)
    return v.trim() === '' || !Number.isFinite(n) ? 0 : n
  }
  const budgetEok = toNumber(budgetInput)
  const staffPer1000 = toNumber(staffInput)
  // 0 이나 빈 값은 '입력하지 않음'으로 본다. 0명 수용은 의미가 없다.
  const capacityOverride =
    capacityInput != null && toNumber(capacityInput) > 0
      ? toNumber(capacityInput) * 10_000
      : undefined
  // 기본은 라이트. 행정 문서에 캡처해 넣는 용도가 많고,
  // OS가 다크인 실무자 환경에서 예고 없이 어두운 화면이 뜨는 것을 피한다.
  // contrast = 선명한 화면 모드 (가이드라인상 본문 명도 대비 15:1 이상)
  const [theme, setTheme] = useState<'light' | 'dark' | 'contrast'>('light')

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/bundle.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`데이터를 불러오지 못했습니다 (${r.status})`)
        return r.json()
      })
      .then((b: DataBundle) => {
        setBundle(b)
        // 분할 이전 형식(방문자가 번들 안에 들어 있는 경우)도 그대로 동작해야 한다
        if (b.visitors && Object.keys(b.visitors).length) setSeriesCache(b.visitors)
      })
      .catch((e: Error) => setError(e.message))

    fetch(`${import.meta.env.BASE_URL}data/backtest.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b: Backtest | null) => setBacktest(b))
      .catch(() => setBacktest(null))
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  // 축제를 바꾸면 '그 축제에 매인 값'은 따라가면 안 된다.
  // 공주시 축제장의 수용 한계 8만 명을 강릉 축제에 그대로 물려주면 혼잡도가 통째로 거짓말이 된다.
  // 예산도 축제별로 배정되는 돈이므로 기본값으로 되돌린다.
  // 반대로 '안전요원 1,000명당 N명'은 축제가 아니라 지자체의 배치 기준이므로 그대로 둔다.
  useEffect(() => {
    if (!selectedId) return
    setCapacityInput(null)
    setBudgetInput(String(DEFAULT_BUDGET / 100_000_000))
  }, [selectedId])

  // 목록 정렬·표시는 수집 시점에 계산해 둔 요약값을 쓴다(scripts/summarize.ts).
  const summary = bundle?.summary ?? {}

  // 기본 선택: 위치를 알면 가장 가까운 축제, 모르면 축제 순증이 가장 큰 축제.
  // 위치 허용은 몇 초 늦게 오므로, 먼저 순증 1위를 띄워 두고 위치가 오면 바꿔 준다 —
  // 단 그 사이 사용자가 직접 고른 경우는 건드리지 않는다.
  const defaultFestivalId = (): string => {
    if (!bundle || bundle.festivals.length === 0) return ''
    if (origin) {
      const nearest = bundle.festivals
        .filter((f) => Number.isFinite(f.lat) && Number.isFinite(f.lng))
        .sort((a, b) => haversineKm(origin, a) - haversineKm(origin, b))[0]
      if (nearest) return nearest.id
    }
    const ranked = [...bundle.festivals].sort(
      (a, b) => (summary[b.id]?.upliftVisitors ?? -1) - (summary[a.id]?.upliftVisitors ?? -1),
    )
    return ranked[0].id
  }
  useEffect(() => {
    if (userPicked.current) return
    const id = defaultFestivalId()
    if (id) setSelectedId(id)
    // summary 는 bundle 에서 파생되므로 의존성에 따로 넣지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundle, origin])

  const selected = bundle?.festivals.find((f) => f.id === selectedId) ?? null

  // 전국 점지도는 선택한 축제의 시군구 자료와 무관하게 bundle 만으로 그려진다.
  // 그래서 예측 화면이 못 뜨는 경우(자료 부족·불러오기 실패)에도 같이 보여 준다.
  const mapSection = bundle ? (
    <section className="card" id="map" data-print={printAttr('map')} data-reveal="">
      <div className="card__head">
        <div className="card__head-row">
          <h2 className="card__title">
            <SectionIcon name="map" />
            전국 축제 현황
          </h2>
        </div>
        <p className="card__sub">색 = 피크일 혼잡도 · 크기 = 추가 방문객 규모</p>
      </div>
      <div className="card__body">
        <FestivalMap
          festivals={bundle.festivals}
          summary={bundle.summary}
          selectedId={selectedId}
          printing={printing}
          printView={printMapView}
          onZoomChange={setMapZoomed}
          onSelect={(id) => {
            pickFestival(id)
            document.getElementById('brief')?.scrollIntoView({
              behavior: prefersReducedMotion() ? 'auto' : 'smooth',
              block: 'start',
            })
          }}
        />
      </div>
    </section>
  ) : null
  const series = selected ? seriesCache[selected.signguCd] : undefined

  // 선택한 축제의 시군구 원자료를 필요할 때 받아온다
  useEffect(() => {
    const cd = selected?.signguCd
    if (!bundle || !cd || seriesCache[cd]) return
    let cancelled = false
    setLoadingCd(cd)
    setSeriesError(null)
    fetch(`${import.meta.env.BASE_URL}data/visitors/${cd}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`방문자 데이터를 불러오지 못했습니다 (${r.status})`)
        return r.json()
      })
      .then((v: VisitorSeries) => {
        if (cancelled) return
        setSeriesCache((prev) => ({ ...prev, [cd]: v }))
      })
      .catch((e: Error) => {
        if (!cancelled) setSeriesError(e.message)
      })
      .finally(() => {
        if (!cancelled) setLoadingCd(null)
      })
    return () => {
      cancelled = true
    }
  }, [bundle, selected?.signguCd, seriesCache])

  // 예측은 선택한 축제 하나만 만든다. 목록에 필요한 값은 이미 summary 에 있다.
  const forecast = useMemo(() => {
    if (!selected || !series || series.daily.length < 100 || !bundle) return null
    return buildForecast(
      selected,
      series,
      bundle.concentration[selected.signguCd],
      capacityOverride,
    )
  }, [selected, series, bundle, capacityOverride])

  const trendRaw = selected ? bundle?.trends?.[selected.id] : undefined
  const trend = useMemo(
    () => (selected ? analyzeTrend(selected, trendRaw) : null),
    [selected, trendRaw],
  )

  const report = useMemo(() => {
    if (!forecast || !series) return null
    return buildReport(forecast, series, budgetEok * 100_000_000, staffPer1000)
  }, [forecast, series, budgetEok, staffPer1000])

  // 언어모델이 사전 생성한 브리핑이 있으면 그것을 쓰고, 없으면 규칙 기반으로 만든다.
  // 어느 쪽인지는 패널에 그대로 표기된다.
  const brief = useMemo<Brief | null>(() => {
    if (!forecast || !report || !selected) return null
    const generated = bundle?.briefs?.[selected.id]
    // 담당자가 수용 한계를 바꾸면 혼잡도가 통째로 달라진다.
    // 사전 생성된 브리핑은 옛 한계로 쓴 문장이라 그대로 두면 화면과 어긋난다.
    if (generated && generated.lines.length === 3 && forecast.capacitySource === 'estimated') {
      return {
        verdict: generated.verdict,
        level: briefLevel(forecast),
        lines: generated.lines,
        generated: true,
      }
    }
    return buildBrief(forecast, report)
  }, [forecast, report, selected, bundle])

  // 카드 등장 애니메이션. 축제·예측·트렌드가 바뀌면 새 카드가 생기므로 다시 관찰한다.
  useReveal([selectedId, forecast != null, trend != null, backtest != null])

  // 목차와 인쇄 항목 선택이 같은 목록을 쓴다
  const sectionList = [
    { id: 'brief', label: brief?.generated ? '자동 생성 브리핑' : '핵심 브리핑' },
    { id: 'forecast', label: '일별 방문객 예측' },
    ...(trend ? [{ id: 'trend', label: '검색 관심도' }] : []),
    { id: 'congestion', label: '일자별 혼잡도' },
    { id: 'budget', label: '예산 · 인프라 배분' },
    { id: 'map', label: '전국 축제 현황' },
    ...(backtest ? [{ id: 'accuracy', label: '예측 정확도 검증' }] : []),
    { id: 'sources', label: '산출 근거' },
  ]

  if (error) {
    return (
      <div className="loading">
        <p>{error}</p>
        <p style={{ fontSize: 13 }}>
          <code>npm run mock:data</code> 또는 <code>npm run fetch:data</code>를 먼저 실행하세요.
        </p>
      </div>
    )
  }

  // 번들을 받아오는 동안. 흰 화면 대신 실제 레이아웃의 뼈대를 세워
  // 데이터가 도착했을 때 화면이 튀지 않게 한다.
  if (!bundle) {
    return (
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <span className="brand__mark">
              미리<em>페스타</em>
            </span>
            <span className="brand__tag">지자체 축제 수요 예측 · 예산 배분 대시보드</span>
          </div>
        </header>
        <div className="layout">
          <div className="sidebar" aria-hidden="true">
            <span className="skel" style={{ width: '40%', height: 12 }} />
            <div style={{ marginTop: 10 }}>
              <span className="skel" style={{ width: '100%', height: 72 }} />
            </div>
            <div className="skel-lines" style={{ marginTop: 28 }}>
              <span className="skel" style={{ width: '54%', height: 13 }} />
              <span className="skel" style={{ width: '68%', height: 13 }} />
              <span className="skel" style={{ width: '48%', height: 13 }} />
            </div>
          </div>
          <DashboardSkeleton />
        </div>
        <p className="sr-only" role="status">
          데이터를 불러오는 중입니다.
        </p>
      </div>
    )
  }

  return (
    <div className="app">
      {/* 키보드 사용자가 축제 목록·목차를 매번 건너뛰지 않게 — 정부 UI/UX 가이드의 첫 요소 */}
      <a className="skip-link" href="#main">
        본문 바로가기
      </a>
      <a className="skip-link skip-link--2" href="#section-nav">
        목차 바로가기
      </a>
      <header className="topbar">
        <div className="brand">
          {/* 로고는 '처음으로' — 축제 선택을 기본값으로 되돌리고 맨 위로 */}
          <a
            className="brand__mark"
            href="/"
            onClick={(e) => {
              e.preventDefault()
              userPicked.current = false
              setSelectedId(defaultFestivalId())
              window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
            }}
            aria-label="미리페스타 처음 화면으로"
          >
            미리<em>페스타</em>
          </a>
          <span className="brand__tag">지자체 축제 수요 예측 · 예산 배분 대시보드</span>
        </div>
        <div className="topbar__meta">
          {bundle.source !== 'live' && (
            <span
              className="badge badge--mock"
              title="개발용 합성 데이터 — 제출 전 실데이터로 교체 필요"
            >
              합성 데이터
            </span>
          )}
          <span>데이터 {new Date(bundle.generatedAt).toLocaleDateString('ko-KR')} 기준</span>
          <button type="button" className="toggle print-btn" onClick={() => setPrintOpen(true)}>
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path
                d="M6 8V3.6h8V8"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path
                d="M4.4 8h11.2c.7 0 1.2.5 1.2 1.2v4.2c0 .6-.5 1.2-1.2 1.2H14V12H6v2.6H4.4c-.7 0-1.2-.6-1.2-1.2V9.2c0-.7.5-1.2 1.2-1.2z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path
                d="M6 12h8v4.4H6V12z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            </svg>
            인쇄
          </button>
          <div className="theme-switch" role="group" aria-label="화면 모드">
            {(
              [
                ['light', '밝게'],
                ['dark', '어둡게'],
                ['contrast', '선명하게'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={theme === value}
                onClick={() => setTheme(value)}
                title={
                  value === 'contrast' ? '명도 대비를 높여 시각적 접근성을 강화한 모드' : undefined
                }
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <SourcesDialog request={sources} onClose={() => setSources(null)} />
      <PrintDialog
        open={printOpen}
        sections={sectionList}
        onClose={() => setPrintOpen(false)}
        mapZoomed={mapZoomed}
        onPrint={(excluded, mapView) => {
          setPrintMapView(mapView)
          setPrintOff(new Set(excluded))
          setPrinting(true)
          setPrintOpen(false)
          // data-print 속성이 DOM 에 반영된 다음 프레임에 인쇄 대화상자를 연다
          requestAnimationFrame(() => requestAnimationFrame(() => window.print()))
        }}
      />

      <div className="layout">
        <aside className="sidebar" aria-label="축제 선택 및 목차">
          <FestivalPicker
            festivals={bundle.festivals}
            summary={summary}
            selectedId={selectedId}
            onSelect={pickFestival}
            origin={origin}
            onOriginChange={setOrigin}
          />
          {forecast && <SectionNav sections={sectionList} />}
          {/* 목차 아래 빈 자리는 억지로 채우지 않는다. 시선이 오른쪽 데이터로 가야 하므로
              가장 약한 톤으로 데이터 기준 시점만 남긴다. */}
          <p className="sidebar__stamp">
            데이터 최종 업데이트
            <time dateTime={bundle.generatedAt}>
              {new Date(bundle.generatedAt).toLocaleString('ko-KR', {
                dateStyle: 'long',
                timeStyle: 'short',
              })}
            </time>
          </p>
        </aside>

        <main className="stack" id="main" tabIndex={-1}>
          {/* 브라우저 권한 창은 왼쪽 위(사이드바)를 가리므로 안내는 본문 쪽에 둔다 */}
          {geoAsking && (
            <p className="geo-notice" role="status">
              내 주변 축제를 먼저 보여 드리려고 브라우저가 위치를 묻습니다. 거부해도 모든 기능을 쓸
              수 있습니다.
            </p>
          )}
          {/* 인쇄물은 화면을 떠나 결재판에 올라간다. 무슨 축제의 언제 기준 자료인지
              종이 자체에 남지 않으면 문서로 쓸 수 없다. */}
          {selected && forecast && (
            <div className="print-head">
              <h1>{selected.title} 수요 예측 · 예산 배분 리포트</h1>
              <p>
                {selected.signguNm} · 개최 {formatKoreanFull(selected.start)} ~{' '}
                {formatKoreanFull(selected.end)}
              </p>
              <p>
                한국관광공사 관광 빅데이터 기준{' '}
                {new Date(bundle.generatedAt).toLocaleDateString('ko-KR')} 수집 · 출력{' '}
                {new Date().toLocaleDateString('ko-KR')} · 미리페스타
              </p>
            </div>
          )}
          {loadingCd || (selected && !series && !seriesError) ? (
            // 시군구 원자료를 받아오는 동안. 화면이 비지 않게 실제 패널 모양을 세워 둔다.
            <>
              <DashboardSkeleton inline />
              <p className="sr-only" role="status">
                {selected?.signguNm ?? '선택한 지역'}의 방문자 데이터를 불러오는 중입니다.
              </p>
            </>
          ) : seriesError ? (
            <>
              <div className="card">
                <div className="card__body">
                  <EmptyState
                    title="방문자 데이터를 불러오지 못했습니다."
                    detail={`${seriesError} 잠시 후 다시 선택하거나 새로고침하십시오.`}
                  />
                </div>
              </div>
              {mapSection}
            </>
          ) : !selected || !forecast || !report || !brief ? (
            <>
              <div className="card">
                <div className="card__body">
                  <EmptyState
                    detail={
                      selected
                        ? `${selected.signguNm}의 일별 방문자 데이터가 100일 미만입니다. 계절성과 요일 주기를 학습할 표본이 모자라, 근거 없는 수치를 만들어내는 대신 예측을 제공하지 않습니다.`
                        : '좌측에서 담당 축제를 선택하십시오.'
                    }
                  />
                </div>
              </div>
              {mapSection}
            </>
          ) : (
            <>
              <section className="card">
                <div className="card__body">
                  <div className="festival-head">
                    <div>
                      <h1>{selected.title}</h1>
                      <p className="festival-head__meta">
                        {formatKoreanFull(selected.start)} — {formatKoreanFull(selected.end)} ·{' '}
                        {selected.addr || selected.signguNm}
                      </p>
                    </div>
                    <div className="festival-head__badges">
                      <span className="badge">{selected.signguNm}</span>
                      {/* 등급을 머리글에서도 보인다 — 화면 어디를 보든 지금 상태가 먼저 읽혀야 한다 */}
                      <span className={`badge badge--${brief.level}`}>
                        {brief.level === 'critical' || brief.level === 'serious'
                          ? '위험'
                          : brief.level === 'warning'
                            ? '주의'
                            : '정상'}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              <KpiRow forecast={forecast} asOf={bundle.generatedAt} />

              <BriefPanel brief={brief} printOff={printOff.has('brief')} />

              {!isUpliftDetected(forecast) && (
                <div className="notice">
                  <svg className="notice__icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
                    <path
                      d="M10 9.4v4.8"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                    <circle cx="10" cy="6.2" r="1" fill="currentColor" />
                  </svg>
                  <div>
                    <p className="notice__title">이 축제는 추가 유입이 확인되지 않았습니다</p>
                    <p className="notice__body">
                      한국관광공사가 제공하는 방문자 데이터는 <strong>시군구 단위</strong>입니다.{' '}
                      {selected.signguNm}
                      처럼 평상시 방문 규모가 큰 지역에서는 중소규모 축제의 유입이 일별 변동폭 안에
                      묻혀 통계적으로 분리되지 않습니다. 근거 없는 숫자를 만들어내는 대신 검출되지
                      않았다는 사실을 그대로 표시합니다. 축제장 단위 해상도는 티맵 관심지점 데이터
                      연계로 확보할 수 있으며 발전 과제로 두고 있습니다.
                    </p>
                  </div>
                </div>
              )}

              <section
                className="card"
                id="forecast"
                data-print={printAttr('forecast')}
                data-reveal=""
              >
                <div className="card__head">
                  <div className="card__head-row">
                    <h2 className="card__title">
                      <SectionIcon name="forecast" />
                      일별 방문객 예측
                    </h2>
                    <SourcesButton
                      onClick={() =>
                        setSources({
                          title: '일별 방문객 예측',
                          scope: 'forecast',
                        })
                      }
                    />
                  </div>
                  <p className="card__sub">
                    예년 축제 실적으로 보정한 예측과 관광공사 집중률 기준선의 대조
                  </p>
                </div>
                <div className="card__body">
                  <ForecastChart forecast={forecast} />
                  <ul className="method method__list">
                    <li>
                      산출식 — 축제가 없을 때의 예상 방문(요일·월 패턴 × 연간 추세) × (1 + (평소
                      대비 배수 − 1) × 기간 가중)
                    </li>
                    <li>
                      평소 대비 <strong>{forecast.upliftFactor.toFixed(2)}배</strong> —{' '}
                      {forecast.upliftBasis}
                    </li>
                  </ul>
                </div>
              </section>

              {trend && (
                <section className="card" id="trend" data-print={printAttr('trend')} data-reveal="">
                  <div className="card__head">
                    <div className="card__head-row">
                      <h2 className="card__title">
                        <SectionIcon name="search" />
                        검색 관심도 — 선행 지표
                      </h2>
                      <SourcesButton
                        onClick={() => setSources({ title: '검색 관심도', scope: 'trend' })}
                      />
                    </div>
                    <p className="card__sub">축제명 검색량 — 방문으로 드러나기 전의 관심</p>
                  </div>
                  <div className="card__body">
                    <div className="trend-stats">
                      {/* 첫 칸은 '올해가 작년보다 어떤가' — 실무자가 이 차트에서 가장 먼저 묻는 것 */}
                      {trend.recentIndex && (
                        <div className="trend-stat">
                          <p className="trend-stat__label">올해 관심도 · 작년 같은 시점 대비</p>
                          <p
                            className="trend-stat__value"
                            style={{
                              color:
                                trend.vsLastYear != null && trend.vsLastYear >= 1.15
                                  ? 'var(--critical)'
                                  : trend.vsLastYear != null && trend.vsLastYear <= 0.85
                                    ? 'var(--text-secondary)'
                                    : undefined,
                            }}
                          >
                            {trend.vsLastYear != null
                              ? `${trend.vsLastYear.toFixed(1)}배`
                              : trend.recentIndex.thisYear > 1
                                ? '작년엔 검색 없음'
                                : '아직 미미'}
                          </p>
                          {/* 데이터랩은 검색 '건수'를 주지 않는다 — 기간 최대를 100으로 둔 상대 지수뿐이다.
                              검색광고 월간 검색수로 환산되는 축제만 건수로, 아니면 지수 원값으로 적는다. */}
                          <p className="trend-stat__note">
                            {trend.perIndex != null
                              ? `개막 70일 전부터 오늘(D${trend.currentDday})까지 누적 검색 작년 ${Math.round(trend.recentIndex.lastYear * trend.perIndex).toLocaleString('ko-KR')}건 → 올해 ${Math.round(trend.recentIndex.thisYear * trend.perIndex).toLocaleString('ko-KR')}건`
                              : `개막 70일 전부터 오늘(D${trend.currentDday})까지 관심도 지수 합 작년 ${Math.round(trend.recentIndex.lastYear)} → 올해 ${Math.round(trend.recentIndex.thisYear)}`}
                          </p>
                        </div>
                      )}
                      {trend.liftoffDday != null && (
                        <div className="trend-stat">
                          <p className="trend-stat__label">작년 검색 급증 시점</p>
                          <p className="trend-stat__value">
                            개막 {Math.abs(trend.liftoffDday)}일 전
                          </p>
                          <p className="trend-stat__note">
                            홍보 집행은 이보다 앞선 {Math.abs(trend.liftoffDday) + 7}일 전이 적기
                          </p>
                        </div>
                      )}
                      <div className="trend-stat">
                        <p className="trend-stat__label">작년 관심도 정점</p>
                        <p className="trend-stat__value">
                          {`${Number(trend.lastAnchorDate.slice(4, 6))}월 ${Number(trend.lastAnchorDate.slice(6, 8))}일`}
                        </p>
                        <p className="trend-stat__note">
                          {trend.anchorShift === 0
                            ? '올해 개막일과 같은 시점 · 작년 곡선을 이 날에 맞춰 정렬'
                            : trend.anchorShift > 0
                              ? `올해 개막일보다 ${trend.anchorShift}일 늦음 · 작년 곡선을 이 날에 맞춰 정렬`
                              : `올해 개막일보다 ${Math.abs(trend.anchorShift)}일 이름 · 작년 곡선을 이 날에 맞춰 정렬`}
                        </p>
                      </div>
                    </div>
                    <TrendPanel analysis={trend} />
                  </div>
                </section>
              )}

              {!trend && trendRaw && (
                <div className="notice">
                  <svg className="notice__icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="1.8" />
                    <path
                      d="M13.5 13.5L18 18"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                  <div>
                    <p className="notice__title">검색 관심도를 분석할 만큼의 데이터가 없습니다</p>
                    <p className="notice__body">
                      네이버 데이터랩은 검색량이 일정 수준에 미치지 않는 날짜를 집계에서 제외합니다.{' '}
                      <strong>{selected.title}</strong>은 수집된 일수가 {trendRaw.points.length}일에
                      그쳐 작년과의 시점 비교가 성립하지 않습니다. 검색으로도 신호가 잡히지 않는다는
                      것 자체가 인지도가 낮은 축제라는 뜻이므로, 홍보 단계의 과제로 읽는 것이
                      적절합니다.
                    </p>
                  </div>
                </div>
              )}

              <section
                className="card"
                id="congestion"
                data-print={printAttr('congestion')}
                data-reveal=""
              >
                <div className="card__head">
                  <div className="card__head-row">
                    <h2 className="card__title">
                      <SectionIcon name="congestion" />
                      일자별 혼잡도
                    </h2>
                    <SourcesButton
                      onClick={() =>
                        setSources({
                          title: '일자별 혼잡도',
                          scope: 'congestion',
                        })
                      }
                    />
                  </div>
                  <p className="card__sub">
                    날짜별 예상 방문객과 혼잡도 — 100% 기준은 아래 일 최대 수용 인원
                  </p>
                  <div className="input-row input-row--inline">
                    <label className="budget-input">
                      일 최대 수용
                      {/* 빈 칸에 추정치를 placeholder 로 깔면 '이미 58.5 가 들어 있다'고 읽혀
                          같은 값을 다시 치고도 왜 안 바뀌는지 모르게 된다. 계산에 쓰는 숫자를
                          그대로 보여 주고, 화살표·타이핑 모두 그 값에서 출발하게 한다. */}
                      <input
                        type="number"
                        min={0}
                        step={0.1}
                        value={
                          capacityInput == null
                            ? (forecast.estimatedCapacity / 10_000).toFixed(1)
                            : capacityInput
                        }
                        onChange={(e) => setCapacityInput(e.target.value)}
                      />
                      <span className="budget-input__unit">만 명</span>
                    </label>
                    {capacityInput != null && (
                      <button
                        type="button"
                        className="toggle"
                        onClick={() => setCapacityInput(null)}
                      >
                        추정치로 되돌리기
                      </button>
                    )}
                    <p className="input-hint">
                      {forecast.capacitySource === 'manual' ? (
                        <>
                          입력하신 <strong>{manCount(forecast.capacity)} 명</strong>을 100%로 두고
                          계산했습니다. 과거 실적 추정치는 {manCount(forecast.estimatedCapacity)}{' '}
                          명입니다.
                        </>
                      ) : (
                        <>
                          지금은 과거 2년 실적의 상위 1%(
                          <strong>{manCount(forecast.estimatedCapacity)} 명</strong>
                          )를 100%로 씁니다. 주차·화장실·셔틀 기준 실제 수용 인원을 아신다면 이
                          숫자를 고치십시오.
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <div className="card__body">
                  <CongestionCalendar days={forecast.days} />
                </div>
              </section>

              <section className="card" id="budget" data-print={printAttr('budget')} data-reveal="">
                <div className="card__head">
                  <div className="festival-head">
                    <div>
                      <div className="card__head-row">
                        <h2 className="card__title">
                          <SectionIcon name="budget" />
                          예산 · 인프라 배분 리포트
                        </h2>
                        <SourcesButton
                          onClick={() =>
                            setSources({
                              title: '예산 · 인프라 배분',
                              scope: 'budget',
                            })
                          }
                        />
                      </div>
                      <p className="card__sub">확정 예산의 배분과 일자별 안전요원 배치</p>
                    </div>
                    <div className="input-row">
                      <label className="budget-input">
                        확정 예산
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          value={budgetInput}
                          onChange={(e) => setBudgetInput(e.target.value)}
                          onBlur={() => {
                            // 입력 중에는 비워둘 수 있게 두고, 포커스를 떠날 때만 되살린다
                            if (budgetInput.trim() === '') setBudgetInput('0')
                          }}
                        />
                        <span className="budget-input__unit">억 원</span>
                      </label>
                      <label className="budget-input">
                        안전요원 1,000명당
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={staffInput}
                          onChange={(e) => setStaffInput(e.target.value)}
                          onBlur={() => {
                            if (staffInput.trim() === '') setStaffInput('0')
                          }}
                        />
                        <span className="budget-input__unit">명</span>
                      </label>
                    </div>
                  </div>
                </div>
                <div className="card__body">
                  <ActionReport report={report} />
                </div>
              </section>

              {mapSection}

              {backtest && (
                <section
                  className="card card--plain"
                  id="accuracy"
                  data-print={printAttr('accuracy')}
                >
                  <div className="card__head">
                    <div className="card__head-row">
                      <h2 className="card__title">
                        <SectionIcon name="accuracy" />
                        예측 정확도 검증
                      </h2>
                    </div>
                    <p className="card__sub">
                      과거 축제 179건을 개막 전일 기준으로 예측해 실측과 대조
                    </p>
                  </div>
                  <div className="card__body">
                    <AccuracyPanel backtest={backtest} festivalTitle={selected?.title} />
                  </div>
                </section>
              )}

              <section
                className="card card--plain"
                id="sources"
                data-print={printAttr('sources')}
                data-reveal=""
              >
                <div className="card__head">
                  <h2 className="card__title">
                    <SectionIcon name="sources" />
                    산출 근거
                  </h2>
                  <p className="card__sub">법령 기준과 본 서비스 제안 기준을 구분해 표기</p>
                </div>
                <div className="card__body">
                  <SourcesPanel />
                  {bundle.source === 'mock' && (
                    <p className="method" style={{ color: 'var(--critical)' }}>
                      <strong>현재 화면은 개발용 합성 데이터로 동작 중입니다.</strong>
                    </p>
                  )}
                </div>
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  )
}
