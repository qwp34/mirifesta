import type { Forecast, VisitorSeries } from '../types'
import { addDays, formatKorean, formatKoreanFull, isWeekend } from './date'

/* ────────────────────────────────────────────────────────────
   예산·인프라 배분 리포트

   예측치를 그대로 던지면 실무자는 여전히 "그래서 얼마를 어디에?"에서 막힌다.
   총예산은 이미 확정되어 내려오는 경우가 대부분이므로,
   이 모듈은 총액을 만들어내지 않고 **배분**과 **일자별 배치**를 계산한다.
   ──────────────────────────────────────────────────────────── */

/** 안전요원 배치 기준: 방문객 1,000명당 3명 (지자체 행사 안전관리 실무 관행 근사) */
const STAFF_PER_1000 = 3

export type AdvisoryLevel = 'critical' | 'serious' | 'warning' | 'good'

export interface Advisory {
  level: AdvisoryLevel
  title: string
  body: string
}

export interface StaffDay {
  d: string
  /** 축제에 기인한 순증 방문객 — 배치 산정의 기준 */
  attributable: number
  share: number
  staff: number
  level: Forecast['days'][number]['level']
}

export interface BudgetLine {
  item: string
  ratio: number
  amount: number
  note: string
}

export interface ActionReport {
  headline: string
  summary: string
  staffPeak: number
  staffDays: StaffDay[]
  budgetLines: BudgetLine[]
  advisories: Advisory[]
}

function won(n: number): string {
  if (n >= 100_000_000) return `${(n / 100_000_000).toFixed(1)}억 원`
  if (n >= 10_000) return `${Math.round(n / 10_000).toLocaleString('ko-KR')}만 원`
  return `${Math.round(n).toLocaleString('ko-KR')}원`
}

export function buildReport(
  forecast: Forecast,
  series: VisitorSeries,
  totalBudget: number,
): ActionReport {
  const festivalDays = forecast.days.filter((d) => d.isFestival)
  // 배치는 시군구 전체 방문자가 아니라 "축제에 기인한 순증분"을 기준으로 잡는다.
  // 평상시 방문 인구는 이미 기존 행정 인력이 감당하고 있기 때문.
  const total = festivalDays.reduce((a, b) => a + b.attributable, 0) || 1

  const staffDays: StaffDay[] = festivalDays.map((d) => ({
    d: d.d,
    attributable: d.attributable,
    share: d.attributable / total,
    staff: Math.max(4, Math.ceil((d.attributable / 1000) * STAFF_PER_1000)),
    level: d.level,
  }))

  const staffPeak = Math.max(...staffDays.map((s) => s.staff))
  const riskDays = festivalDays.filter((d) => d.level === 'critical' || d.level === 'high')
  const criticalDays = festivalDays.filter((d) => d.level === 'critical')

  // 혼잡 위험이 클수록 안전·인력 비중을 올리고 홍보를 줄인다
  const riskShare = riskDays.length / (festivalDays.length || 1)
  const safetyRatio = 0.32 + riskShare * 0.1
  const promoRatio = Math.max(0.06, 0.14 - riskShare * 0.08)
  const infraRatio = 0.24
  const operationRatio = 0.2
  const reserveRatio = Math.max(0.05, 1 - safetyRatio - promoRatio - infraRatio - operationRatio)

  const budgetLines: BudgetLine[] = [
    {
      item: '안전관리 · 인력',
      ratio: safetyRatio,
      amount: totalBudget * safetyRatio,
      note: `피크일 기준 안전요원 ${staffPeak}명 배치 기준`,
    },
    {
      item: '시설 · 인프라',
      ratio: infraRatio,
      amount: totalBudget * infraRatio,
      note: '주차·화장실·셔틀 등 수용 인프라',
    },
    {
      item: '행사 운영',
      ratio: operationRatio,
      amount: totalBudget * operationRatio,
      note: '프로그램 진행 및 부스 운영',
    },
    {
      item: '홍보',
      ratio: promoRatio,
      amount: totalBudget * promoRatio,
      note:
        riskShare > 0.4
          ? '수요가 이미 충분해 집객 홍보 대신 분산 안내로 전환 권고'
          : '집객을 위한 사전 홍보',
    },
    {
      item: '예비비',
      ratio: reserveRatio,
      amount: totalBudget * reserveRatio,
      note: '돌발 상황 대응',
    },
  ]

  const advisories: Advisory[] = []

  if (criticalDays.length > 0) {
    const shown = criticalDays.slice(0, 4).map((d) => formatKorean(d.d)).join(', ')
    const more = criticalDays.length > 4 ? ` 외 ${criticalDays.length - 4}일` : ''
    advisories.push({
      level: 'critical',
      title: `${shown}${more} 수용 한계 초과 예상`,
      body: `해당 일자 예상 방문객이 과거 2년간 이 지역이 실제로 겪은 최대 부하(일 ${forecast.capacity.toLocaleString('ko-KR')}명)를 넘어섭니다. 시간대별 사전 예약제 도입, 입장 인원 구간 분산, 인근 주차장 연계 셔틀 증차를 함께 검토해야 합니다.`,
    })
  } else if (riskDays.length > 0) {
    const list = riskDays.map((d) => formatKorean(d.d)).join(', ')
    advisories.push({
      level: 'serious',
      title: `${list} 혼잡 주의 구간`,
      body: `수용 한계의 90%를 넘는 날입니다. 안전요원을 평일 대비 상향 배치하고 우회 동선 안내를 준비하십시오.`,
    })
  }

  // 주말 쏠림
  const weekendAvg = avg(festivalDays.filter((d) => isWeekend(d.d)).map((d) => d.predicted))
  const weekdayAvg = avg(festivalDays.filter((d) => !isWeekend(d.d)).map((d) => d.predicted))
  if (weekdayAvg > 0 && weekendAvg / weekdayAvg >= 1.5) {
    advisories.push({
      level: 'warning',
      title: `주말 쏠림 ${(weekendAvg / weekdayAvg).toFixed(1)}배`,
      body: `주말에 방문객이 집중됩니다. 평일 한정 프로그램이나 할인 혜택으로 수요를 옮기면 주말 혼잡과 평일 유휴 인력을 동시에 줄일 수 있습니다.`,
    })
  }

  // 외국인 비중
  const recent = series.daily.slice(-90)
  const foreignShare =
    sum(recent.map((r) => r.foreign)) / (sum(recent.map((r) => r.foreign + r.outside)) || 1)
  if (foreignShare >= 0.03) {
    advisories.push({
      level: 'warning',
      title: `외국인 방문 비중 ${(foreignShare * 100).toFixed(1)}%`,
      body: `최근 90일 기준 외국인 비중이 낮지 않습니다. 다국어 안내판과 통역 자원봉사 배치를 예산에 반영하십시오.`,
    })
  }

  // 준비 기간 여유
  const leadDays = festivalDays.length
    ? Math.max(0, daysUntil(forecast.days[0].d, forecast.festival.start))
    : 0
  if (leadDays >= 7) {
    advisories.push({
      level: 'good',
      title: '사전 준비 기간 확보',
      body: `개막 ${leadDays}일 전부터의 방문 추이를 함께 보고 있습니다. 준비 기간 중 인력 투입은 최소로 두고 개막 직전에 집중시키는 편이 효율적입니다.`,
    })
  }

  const peakLabel = formatKoreanFull(forecast.peak.d)
  const headline = `${forecast.festival.title} — 축제 순증 방문객 ${forecast.upliftVisitors.toLocaleString('ko-KR')}명`
  const summary =
    `${forecast.festival.signguNm}의 평상시 방문 수요 위에 축제로 ${forecast.upliftFactor.toFixed(2)}배의 ` +
    `증폭이 예상됩니다. 최대 혼잡일은 ${peakLabel}로, 이날 시군구 전체 외지인 방문은 ` +
    `${forecast.peak.predicted.toLocaleString('ko-KR')}명(이 중 축제 기인 ` +
    `${forecast.peak.attributable.toLocaleString('ko-KR')}명)이며 과거 2년 최대 부하 대비 ` +
    `${forecast.peak.congestion}% 수준입니다. ` +
    `확정 예산 ${won(totalBudget)}을 아래 비율로 배분할 것을 권고합니다.`

  return { headline, summary, staffPeak, staffDays, budgetLines, advisories }
}

function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0)
}

function avg(xs: number[]): number {
  return xs.length ? sum(xs) / xs.length : 0
}

function daysUntil(from: string, to: string): number {
  let n = 0
  let cur = from
  while (cur < to && n < 400) {
    cur = addDays(cur, 1)
    n++
  }
  return n
}

export { won }
