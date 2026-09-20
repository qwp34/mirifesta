import type { CongestionLevel, ForecastDay } from '../types'
import { DOW_LABEL } from '../lib/date'
import { manCount } from '../lib/format'
import { dateTone, holidayName } from '../lib/holidays'
import { EmptyState } from './Placeholders'

/**
 * 축제 기간 칸 위쪽 띠의 색 — 혼잡도에 따라 초록(여유) → 노랑(보통) → 주황(주의) → 빨강(위험)으로
 * 연속해서 바뀐다. 칩이 4단계로 끊어 말한다면, 띠는 "같은 보통이라도 89%는 71%보다 붉다"를 보여 준다.
 * 색 정지점은 등급 경계(70·90·100%)와 같다. 색만으로 뜻을 전하지 않도록 칩 글자와 백분율은 그대로 둔다.
 */
const BAND_STOPS: [number, [number, number, number]][] = [
  [0, [12, 163, 12]], // --good
  [69, [12, 163, 12]],
  [70, [242, 183, 5]], // 노랑
  [90, [236, 111, 43]], // 주황
  [100, [208, 59, 59]], // --critical
  [130, [140, 26, 26]], // 초과가 커질수록 더 짙게
]

function bandRgb(congestion: number): [number, number, number] {
  const c = Math.max(0, Math.min(130, congestion))
  for (let i = 1; i < BAND_STOPS.length; i++) {
    const [c0, a] = BAND_STOPS[i - 1]
    const [c1, b] = BAND_STOPS[i]
    if (c <= c1) {
      const t = c1 === c0 ? 0 : (c - c0) / (c1 - c0)
      return [0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * t)) as [number, number, number]
    }
  }
  return BAND_STOPS[BAND_STOPS.length - 1][1]
}

/** 왼쪽은 흰색을 섞은 옅은 톤, 오른쪽은 원색 — 한 칸 안에서도 방향이 있는 띠 */
function bandGradient(congestion: number): string {
  const [r, g, b] = bandRgb(congestion)
  const tint = (v: number) => Math.round(v + (255 - v) * 0.45)
  return `linear-gradient(90deg, rgb(${tint(r)}, ${tint(g)}, ${tint(b)}), rgb(${r}, ${g}, ${b}))`
}

const LEVEL_LABEL: Record<CongestionLevel, string> = {
  low: '여유',
  normal: '보통',
  high: '주의',
  critical: '위험',
}

export function CongestionCalendar({ days }: { days: ForecastDay[] }) {
  if (days.length === 0) {
    return <EmptyState title="표시할 일자가 없어 혼잡도 달력을 제공할 수 없습니다." />
  }

  // 첫 주 앞쪽 빈칸
  const lead = days[0].dow
  const cells: (ForecastDay | null)[] = [...Array(lead).fill(null), ...days]
  while (cells.length % 7 !== 0) cells.push(null)

  return (
    <>
      <div className="calendar" aria-hidden="true">
        {DOW_LABEL.map((d) => (
          <div key={d} className="calendar__dow">
            {d}
          </div>
        ))}
      </div>
      <div className="calendar" style={{ marginTop: 2 }}>
        {cells.map((cell, i) =>
          cell == null ? (
            <div key={`e${i}`} className="calendar__cell calendar__cell--empty" />
          ) : (
            <div
              key={cell.d}
              className={`calendar__cell calendar__cell--${cell.level} ${
                cell.isFestival ? 'calendar__cell--festival' : 'calendar__cell--outside'
              }${dateTone(cell.d) ? ` calendar__cell--${dateTone(cell.d)}` : ''}`}
              style={
                cell.isFestival
                  ? { ['--band' as string]: bandGradient(cell.congestion) }
                  : undefined
              }
            >
              {/* 공휴일은 날짜를 붉게, 이름을 함께 적는다. 방문객이 그날 튀는 이유를
                  숫자를 보기 전에 알아야 한다 — "10/6 월요일인데 왜 피크지?" 를 없앤다. */}
              <span className="calendar__day">
                {Number(cell.d.slice(4, 6))}/{Number(cell.d.slice(6, 8))}
                {holidayName(cell.d) && (
                  <span className="calendar__holiday">{holidayName(cell.d)}</span>
                )}
              </span>
              {/* 칩은 색과 글자를 함께 쓴다. 색만으로 뜻을 전하면 색각 이상 사용자가 읽지 못한다. */}
              <span className="calendar__chip">{LEVEL_LABEL[cell.level]}</span>
              {/* 실무자가 먼저 찾는 숫자는 '몇 명 오는가'다. */}
              <span className="calendar__value">
                {manCount(cell.predicted)}
                <span className="calendar__unit"> 명</span>
              </span>
              {/* 혼잡도는 버리지 않는다. 칩의 색을 정한 근거이자
                  '수용 한계 대비 어디쯤인가'를 말하는 유일한 수치다. */}
              <span className="calendar__ratio">한계 대비 {cell.congestion}%</span>
            </div>
          ),
        )}
      </div>
      <ul className="method method__list">
        <li>
          큰 숫자 — 그날 <strong>예상 방문객</strong> / 아래 백분율 —{' '}
          <strong>수용 한계 대비 혼잡도</strong>
        </li>
        <li>
          ※ 혼잡도 100% 기준: 직접 입력한 일 최대 수용 인원 (미입력 시 과거 2년 실적 상위 1% 규모
          적용)
        </li>
        <li>
          등급 기준 — <strong>여유</strong> 70% 미만 · <strong>보통</strong> 70~89% ·{' '}
          <strong>주의</strong> 90~100% (인력·주차 여유 확보) · <strong>위험</strong> 100% 초과
          (전례 없는 규모 — 사전 예약·입장 분산·셔틀 증차 검토)
        </li>
        <li>
          위에 색 띠가 있는 칸이 축제 기간 — 띠 색은 그날 혼잡도 (초록 여유 → 노랑 보통 → 주황 주의
          → 빨강 위험) · 옅게 표시된 날은 기간 밖 · 붉은 날짜는 공휴일·일요일, 푸른 날짜는 토요일
        </li>
      </ul>
    </>
  )
}
