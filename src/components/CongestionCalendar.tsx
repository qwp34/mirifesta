import type { CongestionLevel, ForecastDay } from '../types'
import { DOW_LABEL } from '../lib/date'

const LEVEL_LABEL: Record<CongestionLevel, string> = {
  low: '여유',
  normal: '보통',
  high: '혼잡',
  critical: '한계 초과',
}

export function CongestionCalendar({ days }: { days: ForecastDay[] }) {
  if (days.length === 0) return null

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
              className={`calendar__cell calendar__cell--${cell.level}${
                cell.isFestival ? '' : ' calendar__cell--outside'
              }`}
            >
              <span className="calendar__day">
                {Number(cell.d.slice(4, 6))}/{Number(cell.d.slice(6, 8))}
              </span>
              <span className="calendar__value">{cell.congestion}</span>
              <span className="calendar__level">{LEVEL_LABEL[cell.level]}</span>
            </div>
          ),
        )}
      </div>
      <p className="method">
        숫자는 <strong>혼잡 지수</strong>입니다. 과거 2년간 해당 시군구가 실제로 겪은 최대 부하(상위
        1% 방문 규모)를 100으로 두고, 예측 방문객이 그 수준의 몇 %인지를 나타냅니다. 100을 넘으면
        이 지역이 겪어본 적 없는 부하라는 뜻입니다. 옅게 표시된 날은 축제 기간 밖입니다.
      </p>
    </>
  )
}
