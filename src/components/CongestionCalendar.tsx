import type { CongestionLevel, ForecastDay } from '../types'
import { DOW_LABEL } from '../lib/date'
import { manCount } from '../lib/format'
import { EmptyState } from './Placeholders'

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
              }`}
            >
              <span className="calendar__day">
                {Number(cell.d.slice(4, 6))}/{Number(cell.d.slice(6, 8))}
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
          큰 숫자 — 그날 <strong>예상 방문객</strong> / 아래 백분율 — <strong>혼잡도</strong>
        </li>
        <li>혼잡도 100% = 과거 2년간 이 지역이 실제로 감당해 본 최대 방문 규모(상위 1%)</li>
        <li>100% 초과 = 전례 없는 규모</li>
        <li>테두리가 굵은 칸이 축제 기간 · 옅게 표시된 날은 기간 밖</li>
      </ul>
    </>
  )
}
