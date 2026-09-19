/**
 * 예측 모델 회귀 테스트.
 *
 * 여기 있는 항목은 전부 개발 중에 실제로 터졌던 버그다.
 * 손으로 발견해 손으로 고쳤으므로, 같은 자리가 다시 깨져도 알아차릴 방법이 없었다.
 * 외부 의존성 없이 node:test 로 돌린다 — 심사 환경에서 npm install 없이 재현되어야 한다.
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { buildForecast, buildBaseline, pastFestivalWindows, UPLIFT_DETECTION_THRESHOLD } from '../src/lib/forecast'
import { buildRidgeBaseline } from '../src/lib/model-ridge'
import { dayType, isHoliday, DAY_TYPE_HOLIDAY, DAY_TYPE_LONG_BREAK } from '../src/lib/holidays'
import { buildReport, buildBrief, briefLevel } from '../src/lib/report'
import { addDays, rangeYmd, dayOfWeek } from '../src/lib/date'
import { manCount, manTick } from '../src/lib/format'
import type { Festival, VisitorSeries } from '../src/types'

/** 날짜 유형별 방문 배수 — 일~토(0~6), 공휴일(7), 연휴(8) */
const TYPE_FACTOR = [1.4, 0.8, 0.8, 0.8, 0.85, 1.0, 1.5, 1.3, 1.6]

/* ── 합성 데이터 ─────────────────────────────────────────
   요일 주기 + 연간 추세가 든 3년치를 만들고, 매년 같은 시기에 축제 증폭을 심는다.
   심은 값을 모델이 되찾아내는지 보는 것이 이 테스트의 뼈대다. */
function makeSeries(
  opts: { uplift?: number; festMonthDay?: string; years?: number; holidayBoost?: number; festSpan?: number } = {},
): VisitorSeries {
  const { uplift = 1.8, festMonthDay = '1003', years = 3, holidayBoost = 1, festSpan = 5 } = opts
  // 모델이 쓰는 '날짜 유형'과 같은 축으로 만든다.
  // 요일만으로 만들면 추석·대체공휴일이 평일 취급되어, 정답 쪽이 오히려 현실과 어긋난다.
  const dowFactor = TYPE_FACTOR
  const daily: VisitorSeries['daily'] = []
  const end = '20260918'
  const start = addDays(end, -(years * 365))
  for (const d of rangeYmd(start, end)) {
    let v = 10_000 * dowFactor[dayType(d)]
    if (isHoliday(d)) v *= holidayBoost
    const md = d.slice(4)
    const festStart = festMonthDay
    const festEnd = addDays(`${d.slice(0, 4)}${festStart}`, festSpan).slice(4)
    if (md >= festStart && md <= festEnd) v *= uplift
    daily.push({ d, outside: Math.round(v), local: Math.round(v * 2), foreign: Math.round(v * 0.03) })
  }
  return { signguCd: '99999', signguNm: '테스트시', daily }
}

const festival: Festival = {
  id: 'T1', title: '테스트축제', start: '20261003', end: '20261008',
  addr: '테스트', lat: 36, lng: 127, regnCd: '99', signguCd: '99999', signguNm: '테스트시',
}

describe('공휴일·날짜 유형', () => {
  test('2025 추석 연휴는 연휴 유형으로 분류된다', () => {
    // 10/3 개천절(금) ~ 10/9 한글날(목) 이 통으로 이어진다
    for (const d of ['20251003', '20251005', '20251006', '20251007', '20251008', '20251009']) {
      assert.equal(dayType(d), DAY_TYPE_LONG_BREAK, `${d} 는 연휴여야 한다`)
    }
  })

  test('평범한 월요일은 요일 유형 그대로다', () => {
    assert.equal(dayType('20260914'), 1) // 월요일, 공휴일 아님
  })

  test('낀 하루짜리 공휴일은 연휴가 아니라 공휴일 유형이다', () => {
    // 2026-05-05 어린이날(화) — 앞뒤가 평일이라 단일 공휴일
    assert.equal(isHoliday('20260505'), true)
    assert.equal(dayType('20260505'), DAY_TYPE_HOLIDAY)
  })

  test('보통 주말은 연휴로 분류되지 않는다', () => {
    assert.equal(dayType('20260912'), 6) // 토
    assert.equal(dayType('20260913'), 0) // 일
  })
})

describe('증폭 배수 추정', () => {
  test('심어둔 증폭을 되찾는다 — 1.00배로 붕괴하지 않는다', () => {
    // 과거에 발견된 버그: 월 지수가 축제 효과를 흡수해 증폭이 1.00배가 되었다
    const fc = buildForecast(festival, makeSeries({ uplift: 1.8 }), undefined)
    assert.ok(fc.upliftFactor > 1.3, `증폭이 ${fc.upliftFactor.toFixed(2)}배로 붕괴했다`)
    assert.ok(fc.upliftFactor < 2.6, `증폭 ${fc.upliftFactor.toFixed(2)}배는 과대 추정이다`)
  })

  test('축제 효과가 없으면 증폭을 만들어내지 않는다', () => {
    const fc = buildForecast(festival, makeSeries({ uplift: 1.0 }), undefined)
    assert.ok(fc.upliftFactor < UPLIFT_DETECTION_THRESHOLD, `없는 증폭 ${fc.upliftFactor.toFixed(2)}배를 만들어냈다`)
  })

  test('합성 데이터의 정답을 재현한다 — 평상시 기대값이 부풀지 않는다', () => {
    /* 이 테스트가 노리는 것 —
       합성 데이터는 우리가 만들었으므로 정답을 안다. 축제일 방문객 = 기본 10,000 × 요일계수 × 증폭.
       매년 같은 달에 열리는 긴 축제를 계절성 학습에서 빼지 않으면 그 달의 '평상시'가 통째로 부풀고,
       예측치도 같이 부푼다. 정답과 대조하면 그 부풀음이 바로 드러난다.
       실제로 백제문화제에서 터졌던 버그의 뿌리다. */
    const UPLIFT = 2.0
    const longFest: Festival = { ...festival, start: '20261005', end: '20261024' }
    const series = makeSeries({ uplift: UPLIFT, festMonthDay: '1005', festSpan: 19 })
    const fc = buildForecast(longFest, series, undefined)

    for (const d of fc.days.filter((x) => x.isFestival)) {
      const truth = 10_000 * TYPE_FACTOR[dayType(d.d)] * UPLIFT
      const err = Math.abs(d.predicted - truth) / truth
      assert.ok(
        err < 0.25,
        `${d.d} 예측 ${d.predicted.toLocaleString()} vs 정답 ${Math.round(truth).toLocaleString()} (오차 ${(err * 100).toFixed(0)}%)`,
      )
    }
  })

  test('과거 축제 기간은 계절성 학습에서 빠진다', () => {
    const series = makeSeries({ uplift: 2.0 })
    const excl = new Set(pastFestivalWindows(festival).flat())
    const withExcl = buildBaseline(series, excl)
    const withoutExcl = buildBaseline(series)
    // 축제일을 빼고 배운 기준선이 더 낮아야 한다
    assert.ok(withExcl.expected('20261005') < withoutExcl.expected('20261005'))
  })
})

describe('혼잡도 등급 경계', () => {
  test('화면에 쓰는 혼잡도와 등급이 같은 값에서 나온다', () => {
    // 과거에 발견된 버그: 100.4 를 등급에 넣고 화면엔 100 을 찍어
    // "100%인데 위험" 인 칸이 생겼다
    const fc = buildForecast(festival, makeSeries({ uplift: 1.8 }), undefined)
    for (const d of fc.days) {
      assert.equal(Number.isInteger(d.congestion), true, `${d.d} 혼잡도가 정수가 아니다`)
      if (d.congestion > 100) assert.equal(d.level, 'critical', `${d.d} ${d.congestion}% 인데 ${d.level}`)
      if (d.congestion <= 100 && d.congestion >= 90) assert.equal(d.level, 'high')
      if (d.congestion < 70) assert.equal(d.level, 'low')
    }
  })

  test('100% 초과 일수와 위험 등급 일수가 일치한다', () => {
    const fc = buildForecast(festival, makeSeries({ uplift: 2.2 }), undefined)
    const over = fc.days.filter((d) => d.congestion > 100).length
    const crit = fc.days.filter((d) => d.level === 'critical').length
    assert.equal(over, crit, `초과 ${over}일 / 위험 ${crit}일 불일치`)
  })
})

describe('수용 한계 직접 입력', () => {
  test('입력값이 100%의 기준이 된다', () => {
    const series = makeSeries({ uplift: 1.8 })
    const auto = buildForecast(festival, series, undefined)
    const manual = buildForecast(festival, series, undefined, 50_000)
    assert.equal(manual.capacity, 50_000)
    assert.equal(manual.capacitySource, 'manual')
    assert.equal(auto.capacitySource, 'estimated')
    // 같은 예측치에 한계만 달라지므로 혼잡도는 반비례해야 한다
    const ratio = (auto.capacity / manual.capacity)
    assert.ok(Math.abs(manual.peak.congestion / auto.peak.congestion - ratio) < 0.05)
  })

  test('0 이나 음수는 무시하고 자동 추정으로 돌아간다', () => {
    const series = makeSeries()
    assert.equal(buildForecast(festival, series, undefined, 0).capacitySource, 'estimated')
  })
})

describe('릿지 회귀', () => {
  test('표본이 모자라면 스스로 물러선다', () => {
    const tiny: VisitorSeries = { signguCd: '1', signguNm: 't', daily: makeSeries().daily.slice(0, 50) }
    assert.equal(buildRidgeBaseline(tiny).degenerate, true)
  })

  test('연휴를 평일로 깔지 않는다', () => {
    // 공휴일에 2배가 몰린 데이터를 주면 연휴 예측이 평일보다 높아야 한다
    const series = makeSeries({ uplift: 1.0, holidayBoost: 2.0 })
    const r = buildRidgeBaseline(series)
    assert.equal(r.degenerate, false)
    const 연휴월요일 = r.expected('20251006') // 추석 당일(월)
    const 보통월요일 = r.expected('20260914')
    assert.ok(연휴월요일 > 보통월요일, `연휴 ${Math.round(연휴월요일)} <= 평일 ${Math.round(보통월요일)}`)
  })

  test('예측값이 항상 유한한 양수다', () => {
    const r = buildRidgeBaseline(makeSeries())
    for (const d of rangeYmd('20260901', '20261130')) {
      const v = r.expected(d)
      assert.ok(Number.isFinite(v) && v > 0, `${d} → ${v}`)
    }
  })
})

describe('리포트·브리핑', () => {
  const series = makeSeries({ uplift: 1.8 })
  const fc = buildForecast(festival, series, undefined)

  test('예산 0 에서도 NaN 이 새지 않는다', () => {
    const rep = buildReport(fc, series, 0, 3)
    const text = JSON.stringify(rep)
    assert.equal(text.includes('NaN'), false, 'NaN 이 리포트에 섞였다')
    for (const l of rep.budgetLines) assert.ok(Number.isFinite(l.amount))
  })

  test('예산 배분 비율의 합이 100%다', () => {
    const rep = buildReport(fc, series, 300_000_000, 3)
    const sum = rep.budgetLines.reduce((a, b) => a + b.ratio, 0)
    assert.ok(Math.abs(sum - 1) < 0.005, `비율 합계 ${(sum * 100).toFixed(1)}%`)
  })

  test('안전요원은 평소 수요가 아닌 추가 방문객에만 붙는다', () => {
    const rep = buildReport(fc, series, 300_000_000, 3)
    for (const s of rep.staffDays) {
      const day = fc.days.find((d) => d.d === s.d)!
      assert.equal(s.attributable, day.attributable)
      assert.ok(s.attributable <= day.predicted)
    }
  })

  test('브리핑 등급은 100%를 기준으로 갈린다', () => {
    assert.equal(briefLevel({ peak: { congestion: 111 } } as never), 'critical')
    assert.equal(briefLevel({ peak: { congestion: 101 } } as never), 'serious')
    assert.equal(briefLevel({ peak: { congestion: 100 } } as never), 'warning')
    assert.equal(briefLevel({ peak: { congestion: 69 } } as never), 'good')
  })

  test('규칙 기반 브리핑은 세 줄을 낸다', () => {
    const rep = buildReport(fc, series, 300_000_000, 3)
    const brief = buildBrief(fc, rep)
    assert.equal(brief.lines.length, 3)
    assert.deepEqual(brief.lines.map((l) => l.kind), ['risk', 'action', 'advice'])
    assert.equal(brief.generated, false)
  })
})

describe('숫자 표기', () => {
  test('만 단위가 자릿수를 잃지 않는다', () => {
    // 과거에 발견된 버그: 16.8만이 17만으로 접혀 2천 명이 사라졌다
    assert.equal(manCount(168_024), '16.8만')
    assert.equal(manCount(68_216), '6.8만')
    assert.equal(manCount(9_999), '9,999')
    assert.equal(manTick(50_000), '5만')
    assert.equal(manTick(0), '0')
  })
})
