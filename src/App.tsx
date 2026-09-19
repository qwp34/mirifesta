import { useEffect, useMemo, useState } from 'react'
import type { DataBundle, Forecast } from './types'
import { buildForecast, isUpliftDetected } from './lib/forecast'
import { buildReport } from './lib/report'
import { formatKoreanFull } from './lib/date'
import { FestivalPicker } from './components/FestivalPicker'
import { KpiRow } from './components/KpiRow'
import { ForecastChart } from './components/ForecastChart'
import { CongestionCalendar } from './components/CongestionCalendar'
import { ActionReport } from './components/ActionReport'

const DEFAULT_BUDGET = 300_000_000

export default function App() {
  const [bundle, setBundle] = useState<DataBundle | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [budgetEok, setBudgetEok] = useState(DEFAULT_BUDGET / 100_000_000)
  const [theme, setTheme] = useState<'auto' | 'light' | 'dark'>('auto')

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/bundle.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`데이터를 불러오지 못했습니다 (${r.status})`)
        return r.json()
      })
      .then((b: DataBundle) => setBundle(b))
      .catch((e: Error) => setError(e.message))
  }, [])

  useEffect(() => {
    if (theme === 'auto') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  // 모든 축제의 예측을 한 번에 만들어 둔다 — 목록에 증폭 배수를 띄우고,
  // 효과가 가장 뚜렷한 축제를 기본으로 열기 위해서.
  const forecasts = useMemo(() => {
    const m = new Map<string, Forecast>()
    if (!bundle) return m
    for (const f of bundle.festivals) {
      const s = bundle.visitors[f.signguCd]
      if (!s || s.daily.length < 100) continue
      m.set(f.id, buildForecast(f, s, bundle.concentration[f.signguCd]))
    }
    return m
  }, [bundle])

  // 기본 선택: 축제 순증이 가장 큰 축제
  useEffect(() => {
    if (selectedId || forecasts.size === 0) return
    const best = [...forecasts.values()].sort((a, b) => b.upliftVisitors - a.upliftVisitors)[0]
    if (best) setSelectedId(best.festival.id)
  }, [forecasts, selectedId])

  const selected = bundle?.festivals.find((f) => f.id === selectedId) ?? null
  const series = selected ? bundle?.visitors[selected.signguCd] : undefined
  const forecast = selectedId ? (forecasts.get(selectedId) ?? null) : null

  const report = useMemo(() => {
    if (!forecast || !series) return null
    return buildReport(forecast, series, budgetEok * 100_000_000)
  }, [forecast, series, budgetEok])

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

  if (!bundle) return <div className="loading">데이터를 불러오는 중…</div>

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand__mark">
            미리<em>페스타</em>
          </span>
          <span className="brand__tag">지자체 축제 수요 예측 · 예산 배분 대시보드</span>
        </div>
        <div className="topbar__meta">
          <span
            className={`badge ${bundle.source === 'live' ? 'badge--live' : 'badge--mock'}`}
            title={
              bundle.source === 'live'
                ? '한국관광공사 OpenAPI 실데이터'
                : '개발용 합성 데이터 — 제출 전 실데이터로 교체 필요'
            }
          >
            {bundle.source === 'live' ? '실데이터' : '합성 데이터'}
          </span>
          <span>수집 {new Date(bundle.generatedAt).toLocaleDateString('ko-KR')}</span>
          <button
            type="button"
            className="toggle"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? '라이트' : '다크'}
          </button>
        </div>
      </header>

      <div className="layout">
        <FestivalPicker
          festivals={bundle.festivals}
          forecasts={forecasts}
          selectedId={selectedId}
          onSelect={setSelectedId}
        />

        <div className="stack">
          {!selected || !forecast || !report ? (
            <div className="card">
              <div className="card__body">
                <p style={{ color: 'var(--text-muted)' }}>
                  선택한 축제의 방문자 데이터가 없어 예측을 만들 수 없습니다.
                </p>
              </div>
            </div>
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
                    <span className="badge">{selected.signguNm}</span>
                  </div>
                </div>
              </section>

              <KpiRow forecast={forecast} />

              {!isUpliftDetected(forecast) && (
                <div className="notice">
                  <svg className="notice__icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M10 9.4v4.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    <circle cx="10" cy="6.2" r="1" fill="currentColor" />
                  </svg>
                  <div>
                    <p className="notice__title">이 축제는 증폭이 검출되지 않았습니다</p>
                    <p className="notice__body">
                      공사가 제공하는 방문자 데이터는 <strong>시군구 단위</strong>입니다.{' '}
                      {selected.signguNm}처럼 평상시 방문 규모가 큰 지역에서는 중소규모 축제의
                      유입이 일별 변동폭 안에 묻혀 통계적으로 분리되지 않습니다. 근거 없는 숫자를
                      만들어내는 대신 검출되지 않았다는 사실을 그대로 표시합니다. 축제장 단위 해상도는
                      티맵 관심지점 데이터 연계로 확보할 수 있으며 발전 과제로 두고 있습니다.
                    </p>
                  </div>
                </div>
              )}

              <section className="card">
                <div className="card__head">
                  <h2 className="card__title">일별 방문객 예측</h2>
                  <p className="card__sub">
                    공사가 제공하는 집중률 예측은 요일 주기만 반영해 축제 기간에도 거의 평탄합니다.
                    미리페스타는 여기에 과거 동일 축제의 증폭 실적을 얹어 보정합니다.
                  </p>
                </div>
                <div className="card__body">
                  <ForecastChart forecast={forecast} />
                  <p className="method">
                    예측 = 평상시 기대값(수준 × 요일지수 × 월지수 × 연추세) × (1 + (증폭배수 − 1) ×
                    기간가중). 증폭배수 <strong>{forecast.upliftFactor.toFixed(2)}배</strong> —{' '}
                    {forecast.upliftBasis}
                  </p>
                </div>
              </section>

              <section className="card">
                <div className="card__head">
                  <h2 className="card__title">일자별 혼잡도</h2>
                  <p className="card__sub">
                    수용 여력 대비 예상 방문 규모. 쏠림이 발생하는 날을 먼저 찾습니다.
                  </p>
                </div>
                <div className="card__body">
                  <CongestionCalendar days={forecast.days} />
                </div>
              </section>

              <section className="card">
                <div className="card__head">
                  <div className="festival-head">
                    <div>
                      <h2 className="card__title">예산 · 인프라 배분 리포트</h2>
                      <p className="card__sub">
                        예측치를 실무 의사결정 단위로 옮깁니다.
                      </p>
                    </div>
                    <label className="budget-input">
                      확정 예산
                      <input
                        type="number"
                        min={0.1}
                        step={0.1}
                        value={budgetEok}
                        onChange={(e) => setBudgetEok(Math.max(0.1, Number(e.target.value) || 0.1))}
                      />
                      억 원
                    </label>
                  </div>
                </div>
                <div className="card__body">
                  <ActionReport report={report} />
                </div>
              </section>

              <section className="card">
                <div className="card__body">
                  <p className="subhead">데이터 출처</p>
                  <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>
                    한국관광공사 OpenAPI — 국문 관광정보 서비스(<code>searchFestival2</code>),
                    관광 빅데이터 정보 서비스(<code>locgoRegnVisitrDDList</code>),
                    관광지 집중률 방문자 추이 예측 정보 서비스(<code>tatsCnctrRateList</code>).
                    {bundle.source === 'mock' && (
                      <strong style={{ color: 'var(--critical)' }}>
                        {' '}
                        현재 화면은 개발용 합성 데이터로 동작 중입니다.
                      </strong>
                    )}
                  </p>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
