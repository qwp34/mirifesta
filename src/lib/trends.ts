import type { Festival, FestivalTrend } from '../types'
import { addDays, daysBetween, toYmd } from './date'

/* ────────────────────────────────────────────────────────────
   검색 관심도 분석

   방문자 데이터는 시군구 단위라 큰 도시에서는 축제 신호가 묻힌다.
   반면 축제명 검색량은 그 축제만의 신호라 희석되지 않는다.
   다만 네이버가 주는 값은 요청 구간 내 상대 지수(0~100)이므로
   절대 방문객 수로 환산하지 않는다. 예측치에 곱하지 않고,
   "관심이 언제부터 오르는가"를 보는 선행 지표로만 쓴다.
   ──────────────────────────────────────────────────────────── */

export interface TrendPoint {
  /** 개막일 기준 상대일. -7 이면 개막 7일 전 */
  dday: number
  d: string
  ratio: number
}

export interface TrendAnalysis {
  keyword: string
  thisYear: TrendPoint[]
  lastYear: TrendPoint[]
  /** 오늘이 개막 며칠 전인지 */
  currentDday: number
  /** 작년 같은 시점 대비 올해 관심도 배수 */
  vsLastYear: number | null
  /** 최근 7일 관심도 지수 평균 — 올해 / 작년 같은 시점. 데이터랩 지수(최대 100)라 '건수'가 아니다 */
  recentIndex: { thisYear: number; lastYear: number } | null
  /** 작년에 검색이 본격적으로 오르기 시작한 D-day */
  liftoffDday: number | null
  /** 작년 정렬 기준이 된 실제 날짜 (= 작년 검색 피크일) */
  lastAnchorDate: string
  /**
   * 지수 1점당 검색 건수 — 네이버 검색광고 키워드도구의 실제 월간 검색수로 맞춘 계수.
   * 있으면 화면은 '건'으로, 없으면 지수 그대로 보여 준다. 임의 배수가 아니다.
   */
  perIndex: number | null
  /** 계수의 근거 — 검색광고 월간 검색수와 그 기준 30일 */
  volumeBasis: { monthlyTotal: number; from: string; to: string } | null
  /** 'none' 검색광고 조회 안 함 · 'thin' 조회했으나 10건 미만이라 환산 불가 · 'ok' 환산 */
  volumeState: 'none' | 'thin' | 'ok'
  /** 작년 개최 시점이 올해 대비 며칠 밀렸는지 (+면 작년이 늦었음) */
  anchorShift: number
}

/**
 * 환산 계수를 쓸 만한가 — 월간 검색수가 100건 미만이면 "< 10" 으로 뭉개진 변형의 영향이
 * 커지고 계수가 0.0건 같은 값이 되어 의미가 없다. 그런 축제는 지수 그대로 보여 준다.
 */
const MIN_MONTHLY_TOTAL = 100
function usableVolume(
  trend: FestivalTrend,
): { perIndex: number; monthlyTotal: number; from: string; to: string } | null {
  const v = trend.volume
  if (
    v == null ||
    v.perIndex == null ||
    v.perIndex <= 0 ||
    v.monthlyTotal == null ||
    v.monthlyTotal < MIN_MONTHLY_TOTAL ||
    !v.basis.from ||
    !v.basis.to
  )
    return null
  return { perIndex: v.perIndex, monthlyTotal: v.monthlyTotal, from: v.basis.from, to: v.basis.to }
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export function analyzeTrend(
  festival: Festival,
  trend: FestivalTrend | undefined,
): TrendAnalysis | null {
  if (!trend || trend.points.length < 30) return null

  const thisStart = festival.start
  const span = daysBetween(festival.start, festival.end)
  const today = toYmd(new Date())
  const currentDday = daysBetween(thisStart, today)

  const byDate = new Map(trend.points.map((p) => [p.d, p.ratio]))

  /* 작년 기준점은 달력 날짜가 아니라 검색 피크로 잡는다.
     축제 개최일은 해마다 요일·행사 사정에 따라 옮겨 다니므로,
     작년 같은 날짜에 곡선을 맞추면 정렬이 통째로 어긋난다.
     축제 검색은 개최 시점에 정점을 찍으므로 피크가 곧 개최 시점의 대리지표다. */
  const nominal = `${Number(festival.start.slice(0, 4)) - 1}${festival.start.slice(4)}`
  const searchFrom = addDays(nominal, -45)
  const searchTo = addDays(nominal, 45)
  const candidates = trend.points.filter((p) => p.d >= searchFrom && p.d <= searchTo)
  const lastPeak = candidates.length
    ? candidates.reduce((a, b) => (b.ratio > a.ratio ? b : a), candidates[0])
    : null
  const lastStart = lastPeak && lastPeak.ratio > 5 ? lastPeak.d : nominal
  const anchorShift = daysBetween(nominal, lastStart)

  /** anchor 기준 [-70, +span+10] 구간을 D-day 로 정렬해 뽑는다 */
  const slice = (anchor: string, until?: string): TrendPoint[] => {
    const out: TrendPoint[] = []
    for (let k = -70; k <= span + 10; k++) {
      const d = addDays(anchor, k)
      if (until && d > until) break
      // 데이터랩은 검색이 0인 날을 응답에서 아예 뺀다. 수집 구간 안인데 값이 없으면 0으로 그린다 —
      // 비워 두면 새로 생긴 축제의 작년 곡선이 개막 열흘 전에서 뚝 끊긴 것처럼 보인다.
      const inRange = d >= trend.from && d <= trend.to
      const ratio = byDate.get(d) ?? (inRange ? 0 : undefined)
      if (ratio == null) continue
      out.push({ dday: k, d, ratio })
    }
    return out
  }

  const lastYear = slice(lastStart)
  const thisYear = slice(thisStart, today)

  // 진행 중인 올해 곡선은 끝점이 0으로 곤두박질치면 안 된다. 데이터랩이 아직 공표하지 않은
  // 최근 날짜가 수집 구간(trend.to) 안에 들어오면 위 slice 가 0으로 채우는데, 그건 '검색이 0'이
  // 아니라 '아직 안 나온 날'이다. 끝에서부터 실측이 없는(=0으로 조작된) 날만 걷어내
  // 실제 값이 있는 마지막 날에서 선이 끝나게 한다. 중간의 진짜 0인 날은 건드리지 않는다.
  while (thisYear.length && !byDate.has(thisYear[thisYear.length - 1].d)) thisYear.pop()

  if (lastYear.length < 20) return null

  // 작년 같은 시점 대비 — 개막 70일 전부터 오늘까지의 관심도 '누적'끼리 비교한다.
  // 최근 7일 평균은 검색이 잠잠한 주에 걸리면 0 대 0 이 되어 아무 말도 못 한다.
  let vsLastYear: number | null = null
  let recentIndex: { thisYear: number; lastYear: number } | null = null
  if (thisYear.length >= 3) {
    const until = thisYear[thisYear.length - 1].dday
    const a = thisYear.reduce((acc, p) => acc + p.ratio, 0)
    const b = lastYear.filter((p) => p.dday <= until).reduce((acc, p) => acc + p.ratio, 0)
    recentIndex = { thisYear: a, lastYear: b }
    if (b > 1) vsLastYear = a / b
  }

  // 작년 기준선: 개막 70~40일 전의 조용한 구간
  const baseline = median(
    lastYear.filter((p) => p.dday >= -70 && p.dday <= -40).map((p) => p.ratio),
  )
  let liftoffDday: number | null = null
  if (baseline > 0.3) {
    for (const p of lastYear) {
      if (p.dday > -40 && p.ratio >= baseline * 2) {
        liftoffDday = p.dday
        break
      }
    }
  }

  const vol = usableVolume(trend)
  return {
    keyword: trend.keyword,
    thisYear,
    lastYear,
    currentDday,
    vsLastYear,
    recentIndex,
    liftoffDday,
    lastAnchorDate: lastStart,
    perIndex: vol ? vol.perIndex : null,
    volumeState: !trend.volume ? 'none' : vol ? 'ok' : 'thin',
    volumeBasis: vol ? { monthlyTotal: vol.monthlyTotal, from: vol.from, to: vol.to } : null,
    anchorShift,
  }
}
