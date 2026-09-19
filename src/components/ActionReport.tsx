import type { ActionReport as Report, AdvisoryLevel } from '../lib/report'
import { won } from '../lib/report'
import { DOW_LABEL, dayOfWeek, formatKorean } from '../lib/date'

function AdvisoryIcon({ level }: { level: AdvisoryLevel }) {
  if (level === 'good') {
    return (
      <svg className="advisory__icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
        <path d="M6.5 10.2l2.4 2.4 4.6-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
  if (level === 'critical') {
    return (
      <svg className="advisory__icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M10 2.6L18.4 17H1.6L10 2.6z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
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
                <tr key={s.d}>
                  <td>
                    {formatKorean(s.d)} ({DOW_LABEL[dayOfWeek(s.d)]})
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
          <p className="method">
            평소 방문 인구를 제외한 <strong>축제로 인한 추가 방문객</strong>에만 배치 기준을
            적용했습니다. 평소 수요는 기존 행정 인력이 이미 감당하고 있기 때문입니다. 배치 비율은
            법정 기준이 아니라 조정 가능한 제안값이며, 근거는 하단 <strong>산출 근거</strong>에
            정리했습니다.
          </p>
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
