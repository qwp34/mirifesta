/**
 * 하이퍼파라미터 격자 탐색.
 *
 * 두 개를 고른다 —
 *   λ (릿지 벌점)   작을수록 데이터를 그대로 믿고, 클수록 계수를 0 쪽으로 눌러 과적합을 막는다.
 *   K (증폭 축소)   표본이 적은 증폭 배수를 1.0 쪽으로 얼마나 당길지. 0 이면 축소하지 않는다.
 *
 * 채점은 백테스트와 같은 방식이다. 축제 개막 전일에서 데이터를 자르고,
 * 그 시점에 볼 수 있던 것만으로 예측해 실측과 대조한다.
 * 미래 데이터가 섞이지 않으므로 여기서 고른 값은 '정답을 보고 맞춘 값'이 아니다.
 *
 * 다만 표본이 축제 7건뿐이라 과적합 위험이 남는다.
 * 그래서 최적값이 기본값보다 '뚜렷하게' 낫지 않으면 기본값을 유지한다.
 *
 * 사용: npx tsx scripts/tune.ts
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DataBundle, Festival, VisitorSeries } from '../src/types'
import { buildForecast } from '../src/lib/forecast'
import { daysBetween, rangeYmd, addDays } from '../src/lib/date'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BUNDLE = join(ROOT, 'public', 'data', 'bundle.json')
const VISITOR_DIR = join(ROOT, 'public', 'data', 'visitors')
const OUT = join(ROOT, 'public', 'data', 'tuning.json')

const LAMBDAS = [0.1, 0.3, 1.0, 3.0, 10.0, 30.0]
const SHRINKS = [0, 0.5, 1, 2, 4]

/** 기본값보다 이만큼(%) 이상 나아야 채택한다 — 작은 표본의 우연을 걸러낸다 */
const ADOPT_MARGIN = 3
/**
 * 피크 편향은 이만큼(%p) 이상 나빠지면 안 된다.
 * 평균오차가 조금 줄어도 피크를 더 낮게 잡게 된다면, 혼잡·안전 판단에 쓰는 도구로서는 손해다.
 * 179건 격자 탐색에서 λ=3·K=1이 평균오차를 12.77→12.15%로 줄였지만
 * 피크 편향은 −3.5→−6.0%로 커졌다. 그 조합은 채택하지 않았다.
 */
const PEAK_BIAS_TOLERANCE = 2

if (!existsSync(BUNDLE)) {
  console.error(`✗ ${BUNDLE} 이 없습니다.`)
  process.exit(1)
}
const bundle: DataBundle = JSON.parse(readFileSync(BUNDLE, 'utf8'))

function loadSeries(cd: string): VisitorSeries | null {
  if (bundle.visitors?.[cd]) return bundle.visitors[cd]
  const p = join(VISITOR_DIR, `${cd}.json`)
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null
}

function shiftToYear(f: Festival, year: number): Festival {
  const span = daysBetween(f.start, f.end)
  const start = `${year}${f.start.slice(4)}`
  return { ...f, start, end: addDays(start, span) }
}

/** 채점 가능한 (축제, 연도, 잘라낸 시계열, 실측) 묶음을 미리 만들어 둔다 */
interface Case {
  festival: Festival
  truncated: VisitorSeries
  window: string[]
  actual: number[]
  title: string
}

const cases: Case[] = []
for (const f of bundle.festivals) {
  const full = loadSeries(f.signguCd)
  if (!full || full.daily.length < 200) continue
  const byDate = new Map(full.daily.map((r) => [r.d, r.outside]))
  const last = full.daily[full.daily.length - 1].d

  for (const year of [Number(f.start.slice(0, 4)) - 1, Number(f.start.slice(0, 4)) - 2]) {
    const past = shiftToYear(f, year)
    const window = rangeYmd(past.start, past.end)
    const actual = window.map((d) => byDate.get(d))
    if (actual.some((v) => v == null) || past.end > last) continue
    const truncated: VisitorSeries = {
      ...full,
      daily: full.daily.filter((r) => r.d <= addDays(past.start, -1)),
    }
    if (truncated.daily.length < 200) continue
    cases.push({
      festival: past,
      truncated,
      window,
      actual: actual as number[],
      title: `${f.title} ${year}`,
    })
    break
  }
}

if (cases.length === 0) {
  console.error('✗ 채점할 축제가 없습니다.')
  process.exit(1)
}

console.log(`\n채점 대상 ${cases.length}건`)
console.log(
  `격자 ${LAMBDAS.length} × ${SHRINKS.length} = ${LAMBDAS.length * SHRINKS.length}개 조합\n`,
)

function score(lambda: number, shrinkK: number): { mape: number; peakBias: number } {
  let sum = 0
  let n = 0
  let biasSum = 0
  for (const c of cases) {
    const fc = buildForecast(c.festival, c.truncated, undefined, undefined, 'ridge', {
      lambda,
      shrinkK,
    })
    const byDate = new Map(fc.days.map((d) => [d.d, d.predicted]))
    let peakPred = 0
    for (let i = 0; i < c.window.length; i++) {
      const a = c.actual[i]
      const p = byDate.get(c.window[i]) ?? 0
      peakPred = Math.max(peakPred, p)
      if (a > 0) {
        sum += Math.abs(p - a) / a
        n++
      }
    }
    const peakActual = Math.max(...c.actual)
    biasSum += (peakPred - peakActual) / peakActual
  }
  return { mape: (sum / n) * 100, peakBias: (biasSum / cases.length) * 100 }
}

const results: {
  lambda: number
  shrinkK: number
  mape: number
  peakBias: number
}[] = []
for (const lambda of LAMBDAS) {
  for (const shrinkK of SHRINKS) {
    const { mape, peakBias } = score(lambda, shrinkK)
    results.push({ lambda, shrinkK, mape, peakBias })
  }
}

const pad = (s: string | number, n: number) => String(s).padEnd(n)
console.log(`${pad('λ', 8)}${pad('K', 6)}${pad('평균오차', 11)}피크 편향`)
console.log('─'.repeat(44))
for (const lambda of LAMBDAS) {
  for (const shrinkK of SHRINKS) {
    const r = results.find((x) => x.lambda === lambda && x.shrinkK === shrinkK)!
    console.log(
      pad(lambda, 8) +
        pad(shrinkK, 6) +
        pad(`${r.mape.toFixed(2)}%`, 11) +
        `${r.peakBias > 0 ? '+' : ''}${r.peakBias.toFixed(1)}%`,
    )
  }
}

const best = [...results].sort((a, b) => a.mape - b.mape)[0]
const base = results.find((r) => r.lambda === 1.0 && r.shrinkK === 0)!
const gain = ((base.mape - best.mape) / base.mape) * 100

console.log('─'.repeat(44))
console.log(`현재 기본값 λ=1.0 K=0 → ${base.mape.toFixed(2)}%`)
console.log(`격자 최적   λ=${best.lambda} K=${best.shrinkK} → ${best.mape.toFixed(2)}%`)
console.log(`개선폭 ${gain.toFixed(1)}%`)

const biasWorsened = base.peakBias - best.peakBias > PEAK_BIAS_TOLERANCE
console.log(`피크 편향 ${base.peakBias.toFixed(1)}% → ${best.peakBias.toFixed(1)}%`)

if (gain >= ADOPT_MARGIN && biasWorsened) {
  console.log(
    `\n· 기본값 유지 권고 — 평균오차는 줄지만 피크를 ${(base.peakBias - best.peakBias).toFixed(1)}%p 더 낮게 잡습니다.`,
  )
  console.log(`  혼잡·안전 판단에 쓰는 예측이라 피크 과소예측 쪽으로는 바꾸지 않습니다.`)
} else if (gain >= ADOPT_MARGIN) {
  console.log(
    `\n✓ 채택 권고 — 개선폭이 기준(${ADOPT_MARGIN}%)을 넘고 피크 편향도 나빠지지 않았습니다.`,
  )
  console.log(`  src/lib/model-ridge.ts 의 DEFAULT_LAMBDA 를 ${best.lambda} 로,`)
  console.log(`  src/lib/forecast.ts 의 DEFAULT_SHRINK_K 를 ${best.shrinkK} 로 바꾸십시오.`)
} else {
  console.log(`\n· 기본값 유지 권고 — 개선폭이 ${ADOPT_MARGIN}% 미만입니다.`)
  console.log(`  축제 ${cases.length}건짜리 표본에서 이 정도 차이는 우연일 수 있습니다.`)
}

writeFileSync(
  OUT,
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      cases: cases.length,
      base,
      best,
      results,
    },
    null,
    2,
  ),
)
console.log(`\n✓ 저장 → ${OUT}`)
