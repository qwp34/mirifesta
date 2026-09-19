import { useEffect, useMemo, useState } from 'react'
import type { DataBundle, Forecast } from './types'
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

const DEFAULT_BUDGET = 300_000_000

export default function App() {
  const [bundle, setBundle] = useState<DataBundle | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState('')
  // 입력 필드는 문자열로 들고 있는다. 숫자로 강제하면 지우는 순간 기본값이 되살아나
  // 사용자가 값을 비울 수 없다. 계산에 쓸 때만 숫자로 바꾼다.
  const [budgetInput, setBudgetInput] = useState(String(DEFAULT_BUDGET / 100_000_000))
  const [staffInput, setStaffInput] = useState(String(DEFAULT_STAFF_PER_1000))
  // 수용 한계(만 명). 비워두면 과거 실적으로 추정한다 — 담당자가 자기 숫자를 아는 경우에만 쓴다.
  const [capacityInput, setCapacityInput] = useState('')
  const [sources, setSources] = useState<SourcesRequest | null>(null)

  // 빈 문자열·NaN 은 0 으로 떨어뜨려 아래 계산이 NaN 으로 번지지 않게 한다
  const toNumber = (v: string) => {
    const n = Number(v)
    return v.trim() === '' || !Number.isFinite(n) ? 0 : n
  }
  const budgetEok = toNumber(budgetInput)
  const staffPer1000 = toNumber(staffInput)
  // 0 이나 빈 값은 '입력하지 않음'으로 본다. 0명 수용은 의미가 없다.
  const capacityOverride = toNumber(capacityInput) > 0 ? toNumber(capacityInput) * 10_000 : undefined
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
      .then((b: DataBundle) => setBundle(b))
      .catch((e: Error) => setError(e.message))
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  // 모든 축제의 예측을 한 번에 만들어 둔다 — 목록에 증폭 배수를 띄우고,
  // 효과가 가장 뚜렷한 축제를 기본으로 열기 위해서.
  const forecasts = useMemo(() => {
    const m = new Map<string, Forecast>()
    if (!bundle) return m
    for (const f of bundle.festivals) {
      const s = bundle.visitors[f.signguCd]
      if (!s || s.daily.length < 100) continue
      // 수용 한계는 선택한 축제에만 적용한다. 다른 지자체의 한계까지 바꿀 근거는 없다.
      m.set(
        f.id,
        buildForecast(
          f,
          s,
          bundle.concentration[f.signguCd],
          f.id === selectedId ? capacityOverride : undefined,
        ),
      )
    }
    return m
  }, [bundle, selectedId, capacityOverride])

  // 기본 선택: 축제 순증이 가장 큰 축제
  useEffect(() => {
    if (selectedId || forecasts.size === 0) return
    const best = [...forecasts.values()].sort((a, b) => b.upliftVisitors - a.upliftVisitors)[0]
    if (best) setSelectedId(best.festival.id)
  }, [forecasts, selectedId])

  const selected = bundle?.festivals.find((f) => f.id === selectedId) ?? null
  const series = selected ? bundle?.visitors[selected.signguCd] : undefined
  const forecast = selectedId ? (forecasts.get(selectedId) ?? null) : null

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
                  value === 'contrast'
                    ? '명도 대비를 높여 시각적 접근성을 강화한 모드'
                    : undefined
                }
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <SourcesDialog request={sources} onClose={() => setSources(null)} />

      <div className="layout">
        <div className="sidebar">
          <FestivalPicker
            festivals={bundle.festivals}
            forecasts={forecasts}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
          {forecast && (
            <SectionNav
              sections={[
                { id: 'brief', label: brief?.generated ? '자동 생성 브리핑' : '핵심 브리핑' },
                { id: 'forecast', label: '일별 방문객 예측' },
                ...(trend ? [{ id: 'trend', label: '검색 관심도' }] : []),
                { id: 'congestion', label: '일자별 혼잡도' },
                { id: 'budget', label: '예산 · 인프라 배분' },
                { id: 'sources', label: '산출 근거' },
              ]}
            />
          )}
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
        </div>

        <div className="stack">
          {!selected || !forecast || !report || !brief ? (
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

              <BriefPanel brief={brief} />

              <KpiRow forecast={forecast} />

              {!isUpliftDetected(forecast) && (
                <div className="notice">
                  <svg className="notice__icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M10 9.4v4.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    <circle cx="10" cy="6.2" r="1" fill="currentColor" />
                  </svg>
                  <div>
                    <p className="notice__title">이 축제는 추가 유입이 확인되지 않았습니다</p>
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

              <section className="card" id="forecast">
                <div className="card__head">
                  <div className="card__head-row">
                    <h2 className="card__title">일별 방문객 예측</h2>
                    <SourcesButton
                      onClick={() => setSources({ title: '일별 방문객 예측', scope: 'forecast' })}
                    />
                  </div>
                  <p className="card__sub">
                    공사가 제공하는 집중률 예측은 요일 주기만 반영해 축제 기간에도 거의 평탄합니다.
                    미리페스타는 같은 축제가 예년에 실제로 방문을 얼마나 늘렸는지를 반영해
                    보정합니다.
                  </p>
                </div>
                <div className="card__body">
                  <ForecastChart forecast={forecast} />
                  <p className="method">
                    예측 = 축제가 없을 때의 예상 방문(요일·월 패턴 × 연간 추세) × (1 + (평소 대비
                    배수 − 1) × 기간 가중). 평소 대비{' '}
                    <strong>{forecast.upliftFactor.toFixed(2)}배</strong> — {forecast.upliftBasis}
                  </p>
                </div>
              </section>

              {trend && (
                <section className="card" id="trend">
                  <div className="card__head">
                    <div className="card__head-row">
                      <h2 className="card__title">검색 관심도 — 선행 지표</h2>
                      <SourcesButton
                        onClick={() => setSources({ title: '검색 관심도', scope: 'trend' })}
                      />
                    </div>
                    <p className="card__sub">
                      방문자 데이터는 시군구 단위라 큰 도시에서는 축제 신호가 묻힙니다. 축제명 검색량은
                      그 축제만의 신호라 희석되지 않아, 방문으로 드러나기 전의 관심을 먼저 보여줍니다.
                    </p>
                  </div>
                  <div className="card__body">
                    <div className="trend-stats">
                      {trend.liftoffDday != null && (
                        <div className="trend-stat">
                          <p className="trend-stat__label">작년 검색 급증 시점</p>
                          <p className="trend-stat__value">개막 {Math.abs(trend.liftoffDday)}일 전</p>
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
                            ? '올해 개막일과 같은 시점'
                            : trend.anchorShift > 0
                              ? `올해 개막일보다 ${trend.anchorShift}일 늦음`
                              : `올해 개막일보다 ${Math.abs(trend.anchorShift)}일 이름`}
                        </p>
                      </div>
                      {trend.vsLastYear != null && (
                        <div className="trend-stat">
                          <p className="trend-stat__label">작년 동시점 대비</p>
                          <p
                            className="trend-stat__value"
                            style={{
                              color:
                                trend.vsLastYear >= 1.15
                                  ? 'var(--critical)'
                                  : trend.vsLastYear <= 0.85
                                    ? 'var(--text-secondary)'
                                    : undefined,
                            }}
                          >
                            {trend.vsLastYear >= 1 ? '+' : ''}
                            {Math.round((trend.vsLastYear - 1) * 100)}%
                          </p>
                          <p className="trend-stat__note">
                            현재 D{trend.currentDday} 기준 최근 7일 관심도
                          </p>
                        </div>
                      )}
                    </div>
                    <TrendPanel analysis={trend} />
                  </div>
                </section>
              )}

              {!trend && trendRaw && (
                <div className="notice">
                  <svg className="notice__icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M13.5 13.5L18 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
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

              <section className="card" id="congestion">
                <div className="card__head">
                  <div className="card__head-row">
                    <h2 className="card__title">일자별 혼잡도</h2>
                    <SourcesButton
                      onClick={() => setSources({ title: '일자별 혼잡도', scope: 'congestion' })}
                    />
                  </div>
                  <p className="card__sub">
                    수용 여력 대비 예상 방문 규모. 쏠림이 발생하는 날을 먼저 찾습니다.
                  </p>
                  <div className="input-row input-row--inline">
                    <label className="budget-input">
                      일 최대 수용
                      <input
                        type="number"
                        min={0}
                        step={0.1}
                        value={capacityInput}
                        placeholder={(forecast.estimatedCapacity / 10_000).toFixed(1)}
                        onChange={(e) => setCapacityInput(e.target.value)}
                      />
                      <span className="budget-input__unit">만 명</span>
                    </label>
                    <p className="input-hint">
                      {forecast.capacitySource === 'manual' ? (
                        <>
                          입력하신 <strong>{manCount(forecast.capacity)} 명</strong>을 100%로 두고
                          계산했습니다. 비우면 과거 실적 추정치(
                          {manCount(forecast.estimatedCapacity)} 명)로 돌아갑니다.
                        </>
                      ) : (
                        <>
                          비워두면 과거 2년 실적의 상위 1%(
                          <strong>{manCount(forecast.estimatedCapacity)} 명</strong>)를 100%로
                          씁니다. 주차·화장실·셔틀 기준 실제 수용 인원을 아신다면 입력하십시오.
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <div className="card__body">
                  <CongestionCalendar days={forecast.days} />
                </div>
              </section>

              <section className="card" id="budget">
                <div className="card__head">
                  <div className="festival-head">
                    <div>
                      <div className="card__head-row">
                        <h2 className="card__title">예산 · 인프라 배분 리포트</h2>
                        <SourcesButton
                          onClick={() => setSources({ title: '예산 · 인프라 배분', scope: 'budget' })}
                        />
                      </div>
                      <p className="card__sub">예측치를 실무 의사결정 단위로 옮깁니다.</p>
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

              <section className="card" id="sources">
                <div className="card__head">
                  <h2 className="card__title">산출 근거</h2>
                  <p className="card__sub">
                    화면의 모든 수치가 어디서 왔는지 밝힙니다. 법령이 정한 기준과 본 서비스가
                    제안하는 기준을 구분해 표기했습니다.
                  </p>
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
        </div>
      </div>
    </div>
  )
}
