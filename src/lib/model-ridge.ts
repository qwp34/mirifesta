/**
 * 평상시 수요 모델 ② — 릿지 회귀 (지도학습)
 *
 * 왜 이걸 따로 만드는가 —
 * 기존 분해 모형은 요일 지수 → 월 지수 → 수준 → 추세를 **차례로** 떼어낸다.
 * 순서대로 나누면 앞 단계가 삼킨 효과를 뒤 단계가 되찾지 못한다. 예컨대 10월에
 * 공휴일이 몰려 있으면 '10월 지수'가 공휴일 효과까지 흡수해 버린다.
 *
 * 릿지 회귀는 같은 특징(요일·공휴일·연휴·월·추세)을 **동시에** 적합한다.
 * 서로 상관된 특징이 각자 제 몫만 가져가도록 계수에 벌점(λ)을 준다.
 * log 공간에서 풀기 때문에 결과는 분해 모형과 같은 곱셈 구조가 된다.
 *
 * 외부 라이브러리를 쓰지 않는다. 정규방정식 (XᵀX + λI)β = Xᵀy 를
 * 가우스 소거로 직접 푼다. 특징이 20여 개라 이 정도면 충분하고,
 * 브라우저에서 그대로 돌아가야 하기 때문이다.
 */
import type { VisitorSeries } from '../types'
import { addDays, daysBetween, month } from './date'
import { dayType, DAY_TYPE_COUNT } from './holidays'

/** 학습에 쓸 최소 표본 — 이보다 적으면 회귀가 과적합된다 */
const MIN_ROWS = 200
/** 기본 벌점. scripts/tune.ts 의 격자 탐색으로 고른 값 */
export const DEFAULT_LAMBDA = 1.0

export interface RidgeBaseline {
  expected(ymd: string): number
  /** 학습에 쓴 관측치 수 */
  rows: number
  /** 적합 실패 시 true — 호출 측이 분해 모형으로 물러서야 한다 */
  degenerate: boolean
}

/**
 * 특징 벡터.
 * 절편 + 날짜유형(9종 중 첫 칸은 기준으로 빼 8개) + 월(12개 중 첫 칸 제외 11개) + 추세(연 단위)
 */
function features(ymd: string, origin: string): number[] {
  const x = new Array(1 + (DAY_TYPE_COUNT - 1) + 11 + 1).fill(0)
  x[0] = 1
  const t = dayType(ymd)
  if (t > 0) x[t] = 1 // 유형 0(일요일)은 기준 범주
  const m = month(ymd)
  if (m > 1) x[DAY_TYPE_COUNT - 1 + (m - 1)] = 1 // 1월은 기준 범주
  x[x.length - 1] = daysBetween(origin, ymd) / 365
  return x
}

/** (XᵀX + λI)β = Xᵀy 를 가우스 소거로 푼다 */
function solveRidge(X: number[][], y: number[], lambda: number): number[] | null {
  const p = X[0].length
  const A: number[][] = Array.from({ length: p }, () => new Array(p + 1).fill(0))

  for (let i = 0; i < p; i++) {
    for (let j = 0; j < p; j++) {
      let s = 0
      for (let r = 0; r < X.length; r++) s += X[r][i] * X[r][j]
      A[i][j] = s + (i === j && i > 0 ? lambda : 0) // 절편에는 벌점을 주지 않는다
    }
    let s = 0
    for (let r = 0; r < X.length; r++) s += X[r][i] * y[r]
    A[i][p] = s
  }

  for (let c = 0; c < p; c++) {
    let pivot = c
    for (let r = c + 1; r < p; r++) if (Math.abs(A[r][c]) > Math.abs(A[pivot][c])) pivot = r
    if (Math.abs(A[pivot][c]) < 1e-10) return null
    ;[A[c], A[pivot]] = [A[pivot], A[c]]
    for (let r = 0; r < p; r++) {
      if (r === c) continue
      const f = A[r][c] / A[c][c]
      if (f === 0) continue
      for (let k = c; k <= p; k++) A[r][k] -= f * A[c][k]
    }
  }

  const beta = new Array(p).fill(0)
  for (let i = 0; i < p; i++) beta[i] = A[i][p] / A[i][i]
  return beta.every((b) => Number.isFinite(b)) ? beta : null
}

export function buildRidgeBaseline(
  series: VisitorSeries,
  excludeDates?: Set<string>,
  lambda: number = DEFAULT_LAMBDA,
): RidgeBaseline {
  const daily = [...series.daily].sort((a, b) => a.d.localeCompare(b.d))
  // 과거 축제 기간은 '평상시'가 아니므로 학습에서 뺀다 — 분해 모형과 같은 기준
  const clean = excludeDates ? daily.filter((r) => !excludeDates.has(r.d)) : daily
  const learn = (clean.length > daily.length * 0.5 ? clean : daily).filter((r) => r.outside > 0)

  const lastObserved = daily.length ? daily[daily.length - 1].d : '20250101'
  const origin = learn.length ? learn[0].d : lastObserved

  if (learn.length < MIN_ROWS) {
    return { expected: () => 0, rows: learn.length, degenerate: true }
  }

  // log 공간에서 적합한다 — 계수가 곱셈 효과가 되고, 분산이 평탄해진다
  const X = learn.map((r) => features(r.d, origin))
  const y = learn.map((r) => Math.log(r.outside))
  const beta = solveRidge(X, y, lambda)
  if (!beta) return { expected: () => 0, rows: learn.length, degenerate: true }

  // log 역변환 편의 보정 (Duan 스미어링) — exp(평균 log) 는 평균보다 작게 나온다
  const resid = y.map((v, i) => v - X[i].reduce((a, x, k) => a + x * beta[k], 0))
  const smear = resid.reduce((a, e) => a + Math.exp(e), 0) / resid.length

  return {
    rows: learn.length,
    degenerate: false,
    expected(ymd: string) {
      const x = features(ymd, origin)
      const v = Math.exp(x.reduce((a, xi, k) => a + xi * beta[k], 0)) * smear
      return Number.isFinite(v) && v > 0 ? v : 0
    },
  }
}

/** 예측 구간이 학습 구간에서 얼마나 벗어나는지 — 추세 외삽 경고용 */
export function extrapolationYears(series: VisitorSeries, ymd: string): number {
  const last = series.daily[series.daily.length - 1]?.d
  if (!last) return 0
  return Math.max(0, daysBetween(last, ymd) / 365)
}

export { addDays }
