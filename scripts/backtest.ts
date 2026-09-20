/**
 * 과거 축제로 예측 정확도를 검증한다 (백테스트).
 *
 * 방법 —
 *   작년 축제 개막 '하루 전'에서 데이터를 잘라낸다. 그 시점의 담당자가 볼 수 있었던
 *   것만 남기고, 화면에서 돌아가는 것과 똑같은 buildForecast 로 작년 축제를 예측한다.
 *   그 다음 실제로 관측된 값과 맞춰 본다. 미래 데이터가 한 줄도 섞이지 않는다.
 *
 * 비교 대상 두 가지 —
 *   ① 평소 수요 그대로  축제 효과를 아예 무시한 값 (계절·요일만 반영)
 *   ② 작년만큼 오겠지    재작년 같은 축제의 실측값을 그대로 쓰는 방식
 *   담당자가 실제로 쓰는 어림이 ②다. 모델이 ②를 못 이기면 존재할 이유가 없다.
 *
 * 사용: npx tsx scripts/backtest.ts [--year=2025]
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DataBundle, Festival, VisitorSeries } from '../src/types'
import { buildForecast, buildBaseline, pastFestivalWindows } from '../src/lib/forecast'
import { buildRidgeBaseline } from '../src/lib/model-ridge'
import { daysBetween, rangeYmd, addDays } from '../src/lib/date'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BUNDLE = join(ROOT, 'public', 'data', 'bundle.json')
const VISITOR_DIR = join(ROOT, 'public', 'data', 'visitors')
const OUT = join(ROOT, 'public', 'data', 'backtest.json')

const argStr = (n: string, d = '') =>
  process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d

if (!existsSync(BUNDLE)) {
  console.error(`✗ ${BUNDLE} 이 없습니다. 먼저 npm run fetch:data 를 실행하세요.`)
  process.exit(1)
}
const bundle: DataBundle = JSON.parse(readFileSync(BUNDLE, 'utf8'))

function loadSeries(cd: string): VisitorSeries | null {
  if (bundle.visitors?.[cd]) return bundle.visitors[cd]
  const p = join(VISITOR_DIR, `${cd}.json`)
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null
}

/** 축제 날짜를 다른 해로 옮긴 가짜 축제 */
function shiftToYear(f: Festival, year: number): Festival {
  const span = daysBetween(f.start, f.end)
  const start = `${year}${f.start.slice(4)}`
  return { ...f, start, end: addDays(start, span) }
}

function mape(pairs: { actual: number; pred: number }[]): number {
  const valid = pairs.filter((p) => p.actual > 0)
  if (valid.length === 0) return NaN
  return (
    (valid.reduce((a, p) => a + Math.abs(p.pred - p.actual) / p.actual, 0) / valid.length) * 100
  )
}

interface Row {
  festival: string
  signguNm: string
  year: number
  days: number
  actualPeak: number
  predPeak: number
  /** 실제 피크가 찍힌 날 — 연휴와 겹쳤는지 화면에서 설명하기 위해 */
  actualPeakDate: string
  peakErrPct: number
  mapeModel: number
  mapeFlat: number
  mapeLastYear: number | null
  mapeRidge: number
  upliftUsed: number
  sample: number
}

const TARGET_YEAR = Number(argStr('year', '')) || null
const rows: Row[] = []
const skipped: string[] = []

for (const f of bundle.festivals) {
  const full = loadSeries(f.signguCd)
  if (!full || full.daily.length < 200) {
    skipped.push(`${f.title} — 방문자 데이터 부족`)
    continue
  }
  const byDate = new Map(full.daily.map((r) => [r.d, r.outside]))
  const lastObserved = full.daily[full.daily.length - 1].d

  // 검증 대상 연도: 실측이 남아 있는 가장 최근의 과거 개최분
  const candidateYears = TARGET_YEAR
    ? [TARGET_YEAR]
    : [Number(f.start.slice(0, 4)) - 1, Number(f.start.slice(0, 4)) - 2]

  let done = false
  for (const year of candidateYears) {
    if (done) break
    const past = shiftToYear(f, year)
    const window = rangeYmd(past.start, past.end)
    // 그 기간의 실측이 다 있어야 채점할 수 있다
    const actuals = window.map((d) => byDate.get(d))
    if (actuals.some((v) => v == null) || past.end > lastObserved) continue

    /* 개막 하루 전에서 자른다 — 여기가 검증의 전부다.
       이 뒤로는 그때의 담당자도 볼 수 없었던 값이므로 모델에 넣지 않는다. */
    const cutoff = addDays(past.start, -1)
    const truncated: VisitorSeries = {
      ...full,
      daily: full.daily.filter((r) => r.d <= cutoff),
    }
    if (truncated.daily.length < 200) continue

    // 운영 모델(릿지) — 화면에서 돌아가는 그대로
    const fc = buildForecast(past, truncated, undefined)
    const predByDate = new Map(fc.days.map((d) => [d.d, d.predicted]))
    // 비교용 분해 모형 — 같은 증폭, 평상시 모델만 예전 방식
    const fcDecomp = buildForecast(past, truncated, undefined, undefined, 'decomposition')
    const decompByDate = new Map(fcDecomp.days.map((d) => [d.d, d.predicted]))

    // ① 평소 수요 그대로 — 축제 효과를 뺀 값
    const excl = new Set(pastFestivalWindows(past).flat())
    const flat = buildBaseline(truncated, excl)

    // ③ 릿지 회귀 — 같은 특징을 동시에 적합한 지도학습 모형
    const ridge = buildRidgeBaseline(truncated, excl)

    // ② 작년만큼 오겠지 — 한 해 더 전의 같은 축제 실측
    const prev = shiftToYear(f, year - 1)
    const prevWindow = rangeYmd(prev.start, prev.end)
    const prevVals = prevWindow.map((d) => byDate.get(d))
    const hasPrev = prevVals.every((v) => v != null) && prevVals.length === window.length

    const pairs = window.map((d) => ({
      actual: byDate.get(d)!,
      pred: predByDate.get(d) ?? 0,
    }))
    const flatPairs = window.map((d) => ({
      actual: byDate.get(d)!,
      pred: flat.expected(d),
    }))
    const prevPairs = hasPrev
      ? window.map((d, i) => ({
          actual: byDate.get(d)!,
          pred: prevVals[i] as number,
        }))
      : []

    const decompPairs = window.map((d) => ({
      actual: byDate.get(d)!,
      pred: decompByDate.get(d) ?? 0,
    }))
    void ridge

    const actualPeak = Math.max(...pairs.map((p) => p.actual))
    const actualPeakDate = window[pairs.findIndex((p) => p.actual === actualPeak)]
    const predPeak = Math.max(...pairs.map((p) => p.pred))

    rows.push({
      festival: f.title,
      signguNm: full.signguNm,
      year,
      days: window.length,
      actualPeak,
      actualPeakDate,
      predPeak: Math.round(predPeak),
      peakErrPct: ((predPeak - actualPeak) / actualPeak) * 100,
      mapeModel: mape(pairs),
      mapeFlat: mape(flatPairs),
      mapeLastYear: hasPrev ? mape(prevPairs) : null,
      mapeRidge: mape(decompPairs),
      upliftUsed: Number(fc.upliftFactor.toFixed(3)),
      sample: Number(fc.upliftBasis.match(/표본 (\d+)/)?.[1] ?? 0),
    })
    done = true
  }
  if (!done) skipped.push(`${f.title} — 채점 가능한 과거 개최분 없음`)
}

if (rows.length === 0) {
  console.error('\n✗ 채점할 수 있는 축제가 없습니다.')
  for (const s of skipped) console.error(`  · ${s}`)
  process.exit(1)
}

rows.sort((a, b) => a.mapeModel - b.mapeModel)

const pad = (s: string | number, n: number) => String(s).padEnd(n)
const num = (v: number, n = 1) => (Number.isFinite(v) ? v.toFixed(n) : '—')

console.log('\n예측 정확도 검증 — 개막 하루 전 시점의 데이터만 사용\n')
console.log(
  `${pad('축제', 24)}${pad('연도', 6)}${pad('운영(릿지)', 11)}${pad('분해모형', 10)}${pad('평소수요', 10)}${pad('작년실측', 10)}${pad('피크오차', 10)}표본`,
)
console.log('─'.repeat(88))
for (const r of rows) {
  console.log(
    pad(r.festival.slice(0, 22), 24) +
      pad(r.year, 6) +
      pad(`${num(r.mapeModel)}%`, 11) +
      pad(`${num(r.mapeRidge)}%`, 10) +
      pad(`${num(r.mapeFlat)}%`, 10) +
      pad(r.mapeLastYear == null ? '—' : `${num(r.mapeLastYear)}%`, 10) +
      pad(`${r.peakErrPct > 0 ? '+' : ''}${num(r.peakErrPct)}%`, 10) +
      `${r.sample}개`,
  )
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
/** 중앙값 — 표본 하나(계룡軍문화축제 110.8%)가 평균을 끌어올리는 것을 막는다 */
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
const withPrev = rows.filter((r) => r.mapeLastYear != null)
const summary = {
  generatedAt: new Date().toISOString(),
  method:
    '개막 전일 기준으로 데이터를 절단하고 동일한 예측 모델로 과거 축제를 예측한 뒤 실측과 대조',
  festivals: rows.length,
  mapeModel: avg(rows.map((r) => r.mapeModel)),
  mapeModelMedian: median(rows.map((r) => r.mapeModel)),
  mapeFlatMedian: median(rows.map((r) => r.mapeFlat)),
  mapeLastYearMedian: withPrev.length
    ? median(withPrev.map((r) => r.mapeLastYear as number))
    : null,
  mapeFlat: avg(rows.map((r) => r.mapeFlat)),
  mapeDecomposition: avg(rows.map((r) => r.mapeRidge)),
  mapeLastYear: withPrev.length ? avg(withPrev.map((r) => r.mapeLastYear as number)) : null,
  rows,
}

console.log('─'.repeat(88))
console.log(
  `${pad('평균', 24)}${pad('', 6)}${pad(`${num(summary.mapeModel)}%`, 11)}${pad(`${num(summary.mapeDecomposition)}%`, 10)}${pad(`${num(summary.mapeFlat)}%`, 10)}${pad(summary.mapeLastYear == null ? '—' : `${num(summary.mapeLastYear)}%`, 10)}`,
)

console.log(
  `${pad('중앙값', 24)}${pad('', 6)}${pad(`${num(summary.mapeModelMedian)}%`, 11)}${pad('', 10)}${pad(`${num(summary.mapeFlatMedian)}%`, 10)}${pad(summary.mapeLastYearMedian == null ? '—' : `${num(summary.mapeLastYearMedian)}%`, 10)}`,
)

const beatsFlat = summary.mapeModel < summary.mapeFlat
const beatsPrev = summary.mapeLastYear == null || summary.mapeModel < summary.mapeLastYear
console.log('')
console.log(`  평균오차 = 일별 예측의 평균 절대 백분율 오차(MAPE). 낮을수록 정확.`)
console.log(
  `  ${beatsFlat ? '✓' : '✗'} 축제 효과를 반영한 예측이 평소 수요만 쓴 값보다 ${beatsFlat ? '정확' : '부정확'}`,
)
console.log(
  summary.mapeLastYear == null
    ? '  · 재작년 실측이 없어 전년 실적 기반 추정과는 비교하지 못했습니다.'
    : `  ${beatsPrev ? '✓' : '✗'} 전년 실적 기반 추정(전년 실측 그대로)보다 ${beatsPrev ? '정확' : '부정확'}`,
)
if (rows.some((r) => r.sample <= 1)) {
  console.log(
    `  ! 표본이 1개 이하인 축제가 있습니다. 보유 데이터가 3년치라 과거 개최분이 적습니다 — 참고치로만 읽으십시오.`,
  )
}
for (const s of skipped) console.log(`  · 제외: ${s}`)

writeFileSync(OUT, JSON.stringify(summary, null, 2))
console.log(`\n✓ 저장 → ${OUT}`)
