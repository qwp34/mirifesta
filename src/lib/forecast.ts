import type {
  CongestionLevel,
  ConcentrationSeries,
  Festival,
  Forecast,
  ForecastDay,
  VisitorSeries,
} from '../types'
import { addDays, dayOfWeek, daysBetween, isWeekend, month, rangeYmd } from './date'
import { dayType, DAY_TYPE_COUNT, DAY_TYPE_HOLIDAY } from './holidays'
import { buildRidgeBaseline } from './model-ridge'

/* ────────────────────────────────────────────────────────────
   미리페스타 예측 모델

   설계 원칙: 블랙박스를 만들지 않는다.
   지자체 실무자가 "왜 이 숫자냐"고 물었을 때 한 문장으로 답할 수 있어야
   예산 편성 근거로 쓸 수 있기 때문에, 모든 단계를 분해 가능하게 둔다.

     ① 평상시 기대값  = 수준 × 요일지수 × 월지수 × 연추세
     ② 축제 증폭 배수  = 과거 동일 축제 기간 실적 ÷ 같은 기간 평상시 기대값
     ③ 기간 내 분포    = 주말·개막·폐막 가중 (합은 보존)
     ④ 최종 예측      = ① × (1 + (② − 1) × ③)
     ⑤ 혼잡 지수      = ④ ÷ 수용 한계 × 100
   ──────────────────────────────────────────────────────────── */

const DEFAULT_UPLIFT = 1.35

/**
 * 증폭 배수 축소(shrinkage).
 *
 * 표본 1개로 잰 증폭은 그 해의 날씨·연휴·프로그램이 통째로 섞인 값이다.
 * 그대로 믿으면 한 해의 우연을 내년의 예측으로 옮긴다.
 * 표본 수 n 에 대해 가중치 n/(n+K) 만큼만 믿고 나머지는 1.0(효과 없음)으로 당긴다.
 * K 가 클수록 보수적이다. K=0 이면 축소하지 않는다.
 * 실제 값은 scripts/tune.ts 의 백테스트 격자 탐색으로 정한다.
 */
export const DEFAULT_SHRINK_K = 0

function shrinkUplift(factor: number, samples: number, k: number): number {
  if (k <= 0 || samples <= 0) return factor
  const w = samples / (samples + k)
  return 1 + (factor - 1) * w
}
const UPLIFT_MIN = 1.0
const UPLIFT_MAX = 4.0

/**
 * 이 배수 아래는 "검출됨"으로 취급하지 않는다.
 * 시군구 단위 방문자 데이터의 일별 변동폭을 감안하면 3% 미만의 차이는 노이즈와 구분되지 않는다.
 * 근거가 약한 숫자를 그럴듯하게 내놓는 것보다, 검출되지 않았다고 말하는 편이 실무에 안전하다.
 */
export const UPLIFT_DETECTION_THRESHOLD = 1.03

export function isUpliftDetected(forecast: { upliftFactor: number }): boolean {
  return forecast.upliftFactor >= UPLIFT_DETECTION_THRESHOLD
}

function mean(xs: number[]): number {
  if (xs.length === 0) return 0
  return xs.reduce((a, b) => a + b, 0) / xs.length
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

function quantile(xs: number[], q: number): number {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  const pos = (s.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return s[lo]
  return s[lo] + (s[hi] - s[lo]) * (pos - lo)
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x))
}

interface BaselineModel {
  /** 계절성을 제거한 기준 수준 */
  level: number
  dowIndex: number[]
  monthIndex: number[]
  trend: number
  /** 관측 구간의 마지막 날짜 */
  lastObserved: string
  expected(ymd: string): number
}

/**
 * ① 평상시 기대값 모델 — 요일·월 계절성과 연추세를 분해해 학습
 *
 * `excludeDates` 는 과거에 같은 축제가 열렸던 날들이다. 이 날들을 빼고 계절성을 학습하지 않으면,
 * 매년 같은 달에 열리는 축제의 효과가 그 달의 월 지수에 그대로 흡수되어
 * "평상시 기대값"이 이미 축제를 포함한 값이 되어 버린다. 그러면 증폭 배수가 1.00배로 붕괴한다.
 */
export function buildBaseline(series: VisitorSeries, excludeDates?: Set<string>): BaselineModel {
  const daily = [...series.daily].sort((a, b) => a.d.localeCompare(b.d))
  // 계절성 학습에만 쓰는 표본 — 과거 축제 기간 제외
  const clean = excludeDates ? daily.filter((r) => !excludeDates.has(r.d)) : daily
  const learn = clean.length > daily.length * 0.5 ? clean : daily
  const overall = mean(learn.map((r) => r.outside)) || 1

  // 날짜 유형 지수 — 요일 7종 + 공휴일 + 연휴
  // 표본이 너무 적은 유형(연휴는 한 해에 몇 번뿐)은 억지로 쓰지 않고 요일 평균으로 물러선다.
  const MIN_SAMPLE = 6
  const dowIndex = Array.from({ length: DAY_TYPE_COUNT }, (_, t) => {
    const xs = learn.filter((r) => dayType(r.d) === t).map((r) => r.outside)
    if (xs.length >= MIN_SAMPLE) return clamp(mean(xs) / overall, 0.5, 3.0)
    // 공휴일·연휴 표본이 모자라면 일요일 지수로 대신한다(가장 가까운 성질).
    if (t >= DAY_TYPE_HOLIDAY) {
      const sun = learn.filter((r) => dayOfWeek(r.d) === 0).map((r) => r.outside)
      return sun.length ? clamp(mean(sun) / overall, 0.5, 3.0) : 1
    }
    return xs.length ? clamp(mean(xs) / overall, 0.5, 3.0) : 1
  })

  // 월 지수
  const monthIndex = Array.from({ length: 13 }, (_, m) => {
    if (m === 0) return 1
    const xs = learn.filter((r) => month(r.d) === m).map((r) => r.outside)
    return xs.length ? clamp(mean(xs) / overall, 0.5, 2.0) : 1
  })

  // 계절성을 나눈 잔차 = 수준 (수준·추세도 축제 없는 날만으로 학습)
  const deseasonalized = learn.map((r) => ({
    d: r.d,
    v: r.outside / (dowIndex[dayType(r.d)] * monthIndex[month(r.d)]),
  }))

  const lastObserved = daily.length ? daily[daily.length - 1].d : '20250101'

  // 최근 180일 수준
  const recentCut = addDays(lastObserved, -180)
  const recent = deseasonalized.filter((r) => r.d >= recentCut).map((r) => r.v)
  const level = mean(recent.length ? recent : deseasonalized.map((r) => r.v)) || 1

  // 연추세: 최근 365일 vs 직전 365일
  const y1Cut = addDays(lastObserved, -365)
  const y2Cut = addDays(lastObserved, -730)
  const y1 = deseasonalized.filter((r) => r.d > y1Cut).map((r) => r.v)
  const y2 = deseasonalized.filter((r) => r.d > y2Cut && r.d <= y1Cut).map((r) => r.v)
  const trend = y1.length && y2.length ? clamp(mean(y1) / mean(y2), 0.8, 1.3) : 1

  return {
    level,
    dowIndex,
    monthIndex,
    trend,
    lastObserved,
    expected(ymd: string) {
      const yearsAhead = Math.max(0, daysBetween(lastObserved, ymd) / 365)
      return level * dowIndex[dayType(ymd)] * monthIndex[month(ymd)] * Math.pow(trend, yearsAhead)
    },
  }
}

const LOOKBACK_YEARS = 3
/** 축제 전후로 비교 기준을 잡을 기간(일) */
const REFERENCE_SPAN = 21

/** 과거에 같은 축제가 열렸던 날짜들 (연도별 창) */
export function pastFestivalWindows(festival: Festival): string[][] {
  const span = daysBetween(festival.start, festival.end)
  const out: string[][] = []
  for (let back = 1; back <= LOOKBACK_YEARS; back++) {
    const year = Number(festival.start.slice(0, 4)) - back
    const from = `${year}${festival.start.slice(4)}`
    out.push(rangeYmd(from, addDays(from, span)))
  }
  return out
}

/**
 * ② 축제 증폭 배수
 *
 * 과거 축제 기간의 방문자를 **바로 그 축제 전후 3주**와 비교한다.
 * 연간 계절성이나 월 지수를 거치지 않고 바로 옆 기간과 견주므로,
 * 해당 시기의 계절 효과가 분자·분모에 함께 들어가 서로 상쇄된다.
 * 남는 것은 축제 그 자체의 기여분이다. 요일 구성 차이만 요일 지수로 보정한다.
 */
function estimateUplift(
  festival: Festival,
  series: VisitorSeries,
  model: BaselineModel,
  shrinkK: number = DEFAULT_SHRINK_K,
): { factor: number; basis: string; profile: number[] | null } {
  const byDate = new Map(series.daily.map((r) => [r.d, r.outside]))
  const span = daysBetween(festival.start, festival.end)
  const ratios: number[] = []
  const yearsUsed: string[] = []
  /* 축제 기간 안에서 증폭이 '어느 날에 몰리는가'도 과거 개최분에서 배운다.
     평균 증폭 1.2배인 축제도 피크일은 2배가 흔하다 — 평균만 쓰면 피크를 절반으로 잡는다.
     날짜 인덱스 k(개막일=0)별로 (그날/전후 평균 − 1) 을 모아 둔다. */
  const excessByK: number[][] = Array.from({ length: span + 1 }, () => [])

  /** 요일 효과만 제거한 값 */
  const normalized = (d: string): number | null => {
    const v = byDate.get(d)
    if (v == null) return null
    return v / (model.dowIndex[dayType(d)] || 1)
  }

  for (let back = 1; back <= LOOKBACK_YEARS; back++) {
    const year = Number(festival.start.slice(0, 4)) - back
    const from = `${year}${festival.start.slice(4)}`
    const to = addDays(from, span)

    const festWindow = rangeYmd(from, to)
    const refWindow = [
      ...rangeYmd(addDays(from, -REFERENCE_SPAN), addDays(from, -1)),
      ...rangeYmd(addDays(to, 1), addDays(to, REFERENCE_SPAN)),
    ]

    const fv = festWindow.map(normalized).filter((v): v is number => v != null)
    const rv = refWindow.map(normalized).filter((v): v is number => v != null)
    if (fv.length < festWindow.length * 0.6) continue
    if (rv.length < refWindow.length * 0.4) continue

    const r = mean(fv) / (mean(rv) || 1)
    if (Number.isFinite(r) && r > 0) {
      ratios.push(clamp(r, UPLIFT_MIN, UPLIFT_MAX))
      yearsUsed.push(String(year))
      const refMean = mean(rv) || 1
      festWindow.forEach((d, k) => {
        const v = normalized(d)
        if (v != null) excessByK[k].push(v / refMean - 1)
      })
    }
  }

  // 날짜별 초과분 프로필 — 평균 1로 정규화해 총량(factor)은 그대로 두고 분포만 빌린다
  let profile: number[] | null = null
  if (ratios.length > 0) {
    const ex = excessByK.map((xs) => (xs.length ? clamp(mean(xs), 0, 6) : NaN))
    const known = ex.filter((v) => Number.isFinite(v))
    const m = known.length ? mean(known) : 0
    if (known.length >= (span + 1) * 0.6 && m > 0.02) {
      profile = ex.map((v) => (Number.isFinite(v) ? v / m : 1))
    }
  }

  if (ratios.length === 0) {
    return {
      factor: DEFAULT_UPLIFT,
      basis: '과거 동기간 방문자 데이터가 부족해 전국 지역축제 평균 증폭률을 적용했습니다.',
      profile: null,
    }
  }

  const raw = median(ratios)
  const factor = shrinkUplift(raw, ratios.length, shrinkK)
  if (factor < UPLIFT_DETECTION_THRESHOLD) {
    return {
      factor,
      basis: `${yearsUsed.join('·')}년 실적에서는 축제 전후 ${REFERENCE_SPAN}일 대비 뚜렷한 방문 증가가 관측되지 않았습니다. 시군구 전체 방문 규모가 커서 축제 효과가 통계적으로 묻히는 경우입니다.`,
      profile: null,
    }
  }

  return {
    factor,
    basis: `${yearsUsed.join('·')}년 축제 기간을 각각 그 전후 ${REFERENCE_SPAN}일과 대조해 산출했습니다 (표본 ${ratios.length}개). 계절 효과는 분자·분모에서 상쇄됩니다.${profile ? ' 기간 내 날짜별 분포(어느 날 몰리는가)도 같은 실적에서 가져왔습니다.' : ''}`,
    profile,
  }
}

/** ③ 축제 기간 내 분포 가중 — 합이 보존되도록 평균 1로 정규화.
 *  과거 개최분에서 배운 프로필이 있으면 그것을 7, 요일 규칙을 3으로 섞는다.
 *  (표본이 한 해뿐일 때 그 해의 우연한 튐을 그대로 믿지 않기 위한 완충) */
function periodWeights(
  days: string[],
  start: string,
  end: string,
  learned: number[] | null = null,
): number[] {
  const rule = days.map((d) => {
    let w = 1
    if (isWeekend(d)) w += 0.45
    if (d === start) w += 0.2
    if (d === end) w += 0.1
    return w
  })
  const rm = mean(rule) || 1
  const ruleN = rule.map((w) => w / rm)
  if (!learned || learned.length !== days.length) return ruleN
  const mixed = ruleN.map((w, i) => 0.3 * w + 0.7 * learned[i])
  const mm = mean(mixed) || 1
  return mixed.map((w) => w / mm)
}

function levelOf(congestion: number): CongestionLevel {
  // 100% = 이 지역이 과거 2년간 실제로 감당해 본 최대 방문 규모.
  // 경계를 110 에 두면 106% 인 날이 '주의'로 표시되면서,
  // "기간 중 1일 한계 초과"라고 쓴 브리핑과 달력이 서로 어긋난다.
  // 넘었는가 아닌가가 곧 경고의 근거이므로 100 에서 자른다.
  if (congestion < 70) return 'low'
  if (congestion < 90) return 'normal'
  if (congestion <= 100) return 'high'
  return 'critical'
}

export function buildForecast(
  festival: Festival,
  series: VisitorSeries,
  concentration: ConcentrationSeries | undefined,
  /**
   * 담당자가 직접 아는 일 최대 수용 인원(명).
   *
   * 지정하지 않으면 과거 실적에서 추정하지만, 그 값은 "이 지역이 겪어본 최대 부하"일 뿐
   * 주차면·화장실·셔틀 같은 실제 수용력과는 관계가 없다.
   * 담당자가 자기 숫자를 넣으면 혼잡도 100% 가 비로소 '우리 한계'를 뜻하게 된다.
   */
  capacityOverride?: number,
  /**
   * 평상시 수요 모델 선택.
   * 기본은 릿지 회귀 — 백테스트에서 분해 모형 대비 평균 오차 16.1% → 11.3% 로 줄었다.
   * 'decomposition' 은 비교 검증용으로만 남겨 둔다.
   */
  baselineKind: 'ridge' | 'decomposition' = 'ridge',
  /** 튜닝용 — 기본값은 scripts/tune.ts 가 고른 값이다 */
  tuning?: { lambda?: number; shrinkK?: number },
): Forecast {
  // 과거 축제 기간을 계절성 학습에서 빼야 "축제가 없었다면"의 기준선이 나온다
  const excludeDates = new Set(pastFestivalWindows(festival).flat())
  // 분해 모형은 항상 만든다 — 증폭 추정에 요일·공휴일 지수가 필요하고,
  // 릿지가 적합에 실패했을 때 물러설 자리이기도 하다.
  const model = buildBaseline(series, excludeDates)
  const ridge =
    baselineKind === 'ridge' ? buildRidgeBaseline(series, excludeDates, tuning?.lambda) : null
  const expectedOf = (d: string) =>
    ridge && !ridge.degenerate ? ridge.expected(d) : model.expected(d)
  const {
    factor: upliftFactor,
    basis: upliftBasis,
    profile: upliftProfile,
  } = estimateUplift(festival, series, model, tuning?.shrinkK)

  // 축제 전후 7일을 포함해 준비·정리 기간까지 보여준다
  const from = addDays(festival.start, -7)
  const to = addDays(festival.end, 7)
  const allDays = rangeYmd(from, to)
  const festivalDays = rangeYmd(festival.start, festival.end)
  const weights = periodWeights(festivalDays, festival.start, festival.end, upliftProfile)
  const weightOf = new Map(festivalDays.map((d, i) => [d, weights[i]]))

  // 수용 한계: 과거 2년간 실제로 감당해본 최대 수준(상위 1%)
  // — 과거 축제일이 포함된 값이므로 "이 지역이 실제로 겪어본 최대 부하"를 뜻한다
  const recent2y = series.daily
    .filter((r) => r.d > addDays(model.lastObserved, -730))
    .map((r) => r.outside)
  const estimatedCapacity = Math.max(
    1,
    quantile(recent2y.length ? recent2y : series.daily.map((r) => r.outside), 0.99),
  )
  const capacity =
    capacityOverride != null && capacityOverride > 0 ? capacityOverride : estimatedCapacity

  // 공사 집중률 → 방문자 규모로 환산 (형태만 빌려온다)
  const rateByDate = new Map(concentration?.points.map((p) => [p.d, p.rate]) ?? [])
  const rateMean = mean([...rateByDate.values()]) || 1

  const days: ForecastDay[] = allDays.map((d) => {
    const expected = expectedOf(d)
    const isFestival = d >= festival.start && d <= festival.end
    const w = weightOf.get(d) ?? 0
    const predicted = expected * (isFestival ? 1 + (upliftFactor - 1) * w : 1)

    const rate = rateByDate.get(d)
    const baseline = rate != null ? Math.round(model.level * (rate / rateMean)) : null

    // 화면에 쓰는 값과 등급을 정하는 값은 반드시 같아야 한다.
    // 100.4 를 그대로 등급에 넣으면 화면에는 "100%"라고 쓰고 칩은 '위험'이 붙는다.
    const congestion = Math.round((predicted / capacity) * 100)
    return {
      d,
      dow: dayOfWeek(d),
      baseline,
      predicted: Math.round(predicted),
      attributable: Math.max(0, Math.round(predicted - expected)),
      isFestival,
      congestion,
      level: levelOf(congestion),
    }
  })

  const festivalOnly = days.filter((x) => x.isFestival)
  const totalVisitors = festivalOnly.reduce((a, b) => a + b.predicted, 0)
  const baseTotal = festivalOnly.reduce((a, b) => a + expectedOf(b.d), 0)
  const peak = festivalOnly.reduce(
    (a, b) => (b.predicted > a.predicted ? b : a),
    festivalOnly[0] ?? days[0],
  )

  return {
    festival,
    days,
    totalVisitors: Math.round(totalVisitors),
    upliftVisitors: Math.round(totalVisitors - baseTotal),
    upliftFactor,
    upliftBasis,
    peak,
    capacity: Math.round(capacity),
    estimatedCapacity: Math.round(estimatedCapacity),
    capacitySource: capacityOverride != null && capacityOverride > 0 ? 'manual' : 'estimated',
  }
}
