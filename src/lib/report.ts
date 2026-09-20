import type { Forecast, VisitorSeries } from '../types'
import { addDays, formatKorean, formatKoreanFull, isWeekend } from './date'

/* ────────────────────────────────────────────────────────────
   예산·인프라 배분 리포트

   예측치를 그대로 던지면 실무자는 여전히 "그래서 얼마를 어디에?"에서 막힌다.
   총예산은 이미 확정되어 내려오는 경우가 대부분이므로,
   이 모듈은 총액을 만들어내지 않고 **배분**과 **일자별 배치**를 계산한다.
   ──────────────────────────────────────────────────────────── */

/**
 * 안전요원 배치 기준 (방문객 1,000명당 명수)의 기본값.
 *
 * 법령이 정한 일률적 배치 비율은 존재하지 않는다. 「재난 및 안전관리 기본법 시행령」
 * 제73조의9는 순간 최대 관람객 1천명 이상인 지역축제에 안전관리계획 수립 의무를 지울 뿐,
 * 인력 수는 축제의 형태·장소·위험요소에 따라 개별 산정하도록 하고 있다.
 * 따라서 이 값은 법정 기준이 아니라 서비스가 제시하는 초기값이며,
 * 실무자가 소속 지자체의 기준으로 바꿀 수 있어야 한다. 화면에서 조정 가능하게 둔 이유다.
 */
export const DEFAULT_STAFF_PER_1000 = 3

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

export interface BriefLine {
  kind: 'risk' | 'action' | 'advice'
  text: string
}

export interface Brief {
  /** 한 줄 판정 */
  verdict: string
  level: AdvisoryLevel
  lines: BriefLine[]
  /** LLM이 생성한 문장이면 true — 출처를 화면에 정직하게 표기하기 위함 */
  generated: boolean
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
  staffPer1000: number = DEFAULT_STAFF_PER_1000,
): ActionReport {
  const festivalDays = forecast.days.filter((d) => d.isFestival)
  // 배치는 시군구 전체 방문자가 아니라 "축제에 기인한 순증분"을 기준으로 잡는다.
  // 평상시 방문 인구는 이미 기존 행정 인력이 감당하고 있기 때문.
  const total = festivalDays.reduce((a, b) => a + b.attributable, 0) || 1

  const staffDays: StaffDay[] = festivalDays.map((d) => ({
    d: d.d,
    attributable: d.attributable,
    share: d.attributable / total,
    staff: Math.max(4, Math.ceil((d.attributable / 1000) * staffPer1000)),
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
    const shown = criticalDays
      .slice(0, 4)
      .map((d) => formatKorean(d.d))
      .join(', ')
    const more = criticalDays.length > 4 ? ` 외 ${criticalDays.length - 4}일` : ''
    advisories.push({
      level: 'critical',
      title: `${shown}${more} 수용 한계 초과 예상`,
      body: `해당 일자 예상 방문객이 과거 2년간 이 지역이 실제로 감당해 본 최대 수준(일 ${forecast.capacity.toLocaleString('ko-KR')}명)을 넘어섭니다. 시간대별 사전 예약제 도입, 입장 인원 구간 분산, 인근 주차장 연계 셔틀 증차를 함께 검토해야 합니다.`,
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
  const headline = `${forecast.festival.title} — 예상 추가 방문객 ${forecast.upliftVisitors.toLocaleString('ko-KR')}명`
  const summary =
    `${forecast.festival.signguNm}의 평소 방문 수요 위에 축제로 ${forecast.upliftFactor.toFixed(2)}배의 ` +
    `방문이 예상됩니다. 가장 붐비는 날은 ${peakLabel}로, 이날 시군구 전체 외지인 방문은 ` +
    `${forecast.peak.predicted.toLocaleString('ko-KR')}명(이 중 축제로 인한 추가 방문 ` +
    `${forecast.peak.attributable.toLocaleString('ko-KR')}명)이며 과거 최대 수용 실적 대비 ` +
    `${forecast.peak.congestion}% 수준입니다. ` +
    (totalBudget > 0
      ? `확정 예산 ${won(totalBudget)}을 아래 비율로 배분할 것을 권고합니다.`
      : '확정 예산을 입력하면 항목별 배분 금액이 계산됩니다.')

  return { headline, summary, staffPeak, staffDays, budgetLines, advisories }
}

/**
 * 실무자가 결재 문서에 그대로 옮길 수 있는 세 줄 브리핑.
 *
 * 그래프를 읽을 시간이 없는 사람에게는 이 세 줄이 서비스의 전부다.
 * 위험 → 조치 → 권고 순서로 고정해, 읽는 사람이 매번 같은 자리에서
 * 같은 종류의 정보를 찾을 수 있게 한다.
 */
/** 브리핑 패널의 색 등급 — 사전 생성 브리핑에도 같은 기준을 적용한다 */
export function briefLevel(forecast: Forecast): AdvisoryLevel {
  // 혼잡도 등급(levelOf)의 'high' 구간은 90~110% 라 수용 한계 100% 를 걸치고 있다.
  // 브리핑에서는 '넘었는가'가 곧 경고의 근거이므로 100% 에서 한 번 더 자른다.
  // 97% 짜리 축제에 '위험'을 달면, 정작 111% 축제의 경고와 구분되지 않는다.
  const c = forecast.peak.congestion
  if (c >= 110) return 'critical'
  if (c > 100) return 'serious'
  // 달력·KPI 의 '주의' 경계(90%)와 같은 값에서 자른다 — 머리글 배지가 '주의'인데 달력은 '보통'이면 안 된다
  if (c >= 90) return 'warning'
  return 'good'
}

export function buildBrief(forecast: Forecast, report: ActionReport): Brief {
  const peak = forecast.peak
  const lines: BriefLine[] = []

  const level = briefLevel(forecast)

  const verdict =
    peak.level === 'critical'
      ? `${formatKorean(peak.d)} 수용 한계 초과 — 사전 분산 대책이 필요합니다`
      : peak.level === 'high'
        ? `${formatKorean(peak.d)} 혼잡 집중 — 인력 증원이 필요합니다`
        : peak.level === 'normal'
          ? '기존 운영 규모로 대응 가능한 수준입니다'
          : '여유 있는 수요 — 집객 강화를 검토할 수 있습니다'

  // ① 현황 — 한계를 넘는 축제만 '위험'으로 말한다.
  //    여유 있는 축제에까지 경고 문장을 쓰면, 정작 넘치는 축제의 경고가 묻힌다.
  const critCount = report.staffDays.filter((s) => s.level === 'critical').length
  // 셋으로 가른다. 97%와 58%를 같은 말로 요약하면 브리핑이 아무것도 알리지 않는다.
  const overCapacity = critCount > 0 || peak.congestion > 100
  const nearCapacity = !overCapacity && peak.congestion >= 70
  const withinCapacity = !overCapacity && !nearCapacity
  lines.push({
    kind: 'risk',
    text:
      `${formatKoreanFull(peak.d)} 방문객 ${peak.predicted.toLocaleString('ko-KR')}명으로 최대치를 찍습니다. ` +
      `${forecast.capacitySource === 'manual' ? '설정하신 수용 한계' : '과거 최대 수용 실적'}` +
      `(일 ${forecast.capacity.toLocaleString('ko-KR')}명)의 ${peak.congestion}% 수준이며, ` +
      (overCapacity
        ? critCount > 0
          ? `축제 기간 중 ${critCount}일이 한계를 넘어섭니다.`
          : '한계를 넘어섭니다.'
        : nearCapacity
          ? `한계까지 여유는 ${100 - peak.congestion}% 남았습니다.`
          : '기간 중 한계를 넘는 날은 없어 수용 범위 안에서 운영할 수 있습니다.'),
  })

  // ② 조치
  const minStaff = Math.min(...report.staffDays.map((s) => s.staff))
  const safety = report.budgetLines.find((b) => b.item.includes('안전'))
  lines.push({
    kind: 'action',
    text:
      `가장 붐비는 날 안전요원 ${report.staffPeak}명을 배치하고 한산한 날은 ${minStaff}명으로 줄여 ` +
      `인력을 일자별로 차등 운용하십시오. ` +
      (safety
        ? `예산은 안전관리에 ${Math.round(safety.ratio * 100)}%(${won(safety.amount)}) 배정을 권고합니다.`
        : ''),
  })

  // ③ 권고 — 위험 줄에서 이미 다룬 혼잡 경고는 빼고, 새로운 정보를 주는 것을 고른다.
  //    수용 여력이 있는 축제에는 '분산 유도'를 권하지 않는다. 분산은 넘칠 때 쓰는 카드이고,
  //    여유 있는 축제에서는 오히려 집객을 줄여 예산만 낭비시킨다.
  const fresh = withinCapacity
    ? report.advisories.find((a) => !a.title.includes('쏠림') && a.level !== 'critical')
    : (report.advisories.find((a) => a.level === 'warning') ??
      report.advisories.find((a) => a.level === 'serious') ??
      report.advisories.find((a) => a.level === 'good'))
  lines.push({
    kind: 'advice',
    text: fresh
      ? `${fresh.title} — ${fresh.body}`
      : withinCapacity
        ? `예상 수요가 과거 최대 수용 실적의 ${peak.congestion}% 수준으로 인프라가 감당 가능한 범위입니다. ` +
          `통상적인 주말 인파에 대비한 기본 인력만 배치하고, 집객 홍보는 계획대로 유지하십시오.`
        : nearCapacity
          ? `아직 한계를 넘지는 않지만 여유가 ${100 - peak.congestion}%에 불과합니다. ` +
            `피크 시간대 우회 동선과 주차·셔틀 연계를 미리 점검해 두십시오.`
          : '이 밖에 특이 리스크는 관측되지 않았습니다. 계획대로 운영하되 개막 직전 방문 추이를 재확인하십시오.',
  })

  return { verdict, level, lines, generated: false }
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
