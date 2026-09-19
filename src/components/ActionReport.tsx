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
  high: '혼잡',
  critical: '한계 초과',
}

export function ActionReport({ report }: { report: Report }) {
  const maxRatio = Math.max(...report.budgetLines.map((b) => b.ratio))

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
                <span className="budget__bar">
                  <span
                    className="budget__fill"
                    style={{ width: `${(line.ratio / maxRatio) * 100}%` }}
                  />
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
                <th>일자</th>
                <th>축제 순증</th>
                <th>배치 비율</th>
                <th>안전요원</th>
                <th>상태</th>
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
            방문객 1,000명당 안전요원 3명의 행사 안전관리 실무 기준을, 평상시 방문 인구를 제외한{' '}
            <strong>축제 순증분</strong>에 적용했습니다. 평상시 수요는 기존 행정 인력이 이미
            감당하고 있기 때문입니다.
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
