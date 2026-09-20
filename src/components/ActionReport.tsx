import type { ActionReport as Report, AdvisoryLevel } from '../lib/report'
import { won } from '../lib/report'
import { DOW_LABEL, dayOfWeek, formatKorean } from '../lib/date'
import { dateTone, holidayName } from '../lib/holidays'
import { EmptyState } from './Placeholders'

function AdvisoryIcon({ level }: { level: AdvisoryLevel }) {
  if (level === 'good') {
    return (
      <svg className="advisory__icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
        <path
          d="M6.5 10.2l2.4 2.4 4.6-5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  if (level === 'critical') {
    return (
      <svg className="advisory__icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path
          d="M10 2.6L18.4 17H1.6L10 2.6z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M10 7.8v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="10" cy="14.4" r="1" fill="currentColor" />
      </svg>
    )
  }
  return (
    <svg className="advisory__icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
      <path d="M10 5.8v4.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="10" cy="13.6" r="1" fill="currentColor" />
    </svg>
  )
}

const LEVEL_TEXT: Record<string, string> = {
  low: '여유',
  normal: '보통',
  high: '주의',
  critical: '위험',
}

export function ActionReport({ report }: { report: Report }) {
  // 축제 기간이 비거나 예산이 0이면 배분할 항목 자체가 없다.
  if (report.budgetLines.length === 0 && report.staffDays.length === 0) {
    return (
      <EmptyState
        title="배분할 예산·인력 항목을 산출할 수 없습니다."
        detail="축제 기간의 예측 일자가 비어 있거나 확정 예산이 입력되지 않았습니다."
      />
    )
  }

  return (
    <div>
      <h2 className="report__headline">{report.headline}</h2>
      <p className="report__summary">{report.summary}</p>

      <div className="report__grid">
        <div>
          <p className="subhead">예산 배분 권고</p>
          <div className="budget">
            {report.budgetLines.map((line) => (
              <div className="budget__row" key={line.item}>
                <span className="budget__item">{line.item}</span>
                <span className="budget__amount">
                  {won(line.amount)}
                  <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                    {' '}
                    ({Math.round(line.ratio * 100)}%)
                  </span>
                </span>
                {/* 바의 길이는 표시된 비율과 정확히 같아야 한다.
                    최대값 기준으로 정규화하면 36%짜리가 꽉 찬 막대로 보여 수치를 배신한다. */}
                <span
                  className="budget__bar"
                  role="img"
                  aria-label={`전체 예산의 ${Math.round(line.ratio * 100)}퍼센트`}
                >
                  <span className="budget__fill" style={{ width: `${line.ratio * 100}%` }} />
                </span>
                <span className="budget__note">{line.note}</span>
              </div>
            ))}
          </div>
        </div>

        <div>
          <p className="subhead">일자별 안전요원 배치</p>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">일자</th>
                <th scope="col">추가 방문객</th>
                <th scope="col">배치 비율</th>
                <th scope="col">안전요원</th>
                <th scope="col">상태</th>
              </tr>
            </thead>
            <tbody>
              {report.staffDays.map((s) => (
                <tr
                  key={s.d}
                  className={s.level === 'critical' ? 'table__row--critical' : undefined}
                >
                  <td className={dateTone(s.d) ? `date--${dateTone(s.d)}` : undefined}>
                    {formatKorean(s.d)} ({DOW_LABEL[dayOfWeek(s.d)]})
                    {holidayName(s.d) && (
                      <span className="date__holiday"> · {holidayName(s.d)}</span>
                    )}
                  </td>
                  <td>{s.attributable.toLocaleString('ko-KR')}</td>
                  <td>{Math.round(s.share * 100)}%</td>
                  <td>
                    <strong>{s.staff}명</strong>
                  </td>
                  <td>{LEVEL_TEXT[s.level]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="method method__list">
            <li>
              적용 대상 — 평소 방문 인구를 제외한 <strong>축제로 인한 추가 방문객</strong>
            </li>
            <li>평소 수요는 기존 행정 인력이 이미 감당하므로 제외</li>
            <li>
              배치 비율은 법정 기준이 아닌 <strong>조정 가능한 제안값</strong> · 근거는 하단 산출
              근거 참조
            </li>
          </ul>
        </div>
      </div>

      <div className="advisories">
        {report.advisories.map((a) => (
          <div className={`advisory advisory--${a.level}`} key={a.title}>
            <AdvisoryIcon level={a.level} />
            <div>
              <p className="advisory__title">{a.title}</p>
              <p className="advisory__body">{a.body}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
