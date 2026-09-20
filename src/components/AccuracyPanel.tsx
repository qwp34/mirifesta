import { useEffect, useRef } from 'react'
import type { Backtest, BacktestRow } from '../types'
import { holidayName } from '../lib/holidays'
import { formatKorean } from '../lib/date'

/**
 * 예측 정확도 검증 패널.
 *
 * 이 서비스에서 가장 대답하기 어려운 질문은 "그래서 맞긴 하냐"다.
 * 정확도를 자랑하려고 두는 패널이 아니라, 틀리는 방향과 크기를 밝혀 두려고 두는 패널이다.
 * 담당자가 "이 모델은 이 축제의 피크를 낮게 잡는다"를 알고 보면,
 * 같은 숫자라도 안전하게 쓸 수 있다.
 */

/** backtest.json 이 중앙값을 안 실어 왔더라도 행이 있으면 여기서 구한다 */
function median(xs: number[]): number | null {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

function pct(v: number | null | undefined, digits = 1): string {
  return v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(digits)}%`
}

function BiasNote({ row }: { row: BacktestRow }) {
  const under = row.peakErrPct < 0
  const size = Math.abs(row.peakErrPct)
  if (size < 10) {
    return (
      <p className="accuracy__bias accuracy__bias--ok">
        과거 검증에서 이 축제의 피크 오차는 <strong>{pct(row.peakErrPct, 0)}</strong>로 작았습니다.
        표시된 혼잡도를 그대로 읽어도 무방합니다.
      </p>
    )
  }
  // peakErrPct = (예측 − 실제) / 실제. −45% 면 예측이 실제의 55%, 즉 실제는 예측의 1.8배였다는 뜻.
  const actualOverPred = 100 / (100 + row.peakErrPct)
  // 그해 피크가 공휴일·연휴와 겹쳤다면 편차의 큰 몫은 '축제 + 연휴' 중첩이다.
  // 올해 기간에 연휴가 없으면 같은 규모가 반복될 가능성은 낮다 — 그 사실을 말해 준다.
  const peakHoliday = row.actualPeakDate ? holidayName(row.actualPeakDate) : undefined
  return (
    <p className={`accuracy__bias accuracy__bias--${under ? 'under' : 'over'}`}>
      <strong>이 축제는 예측이 {under ? '보수적' : '낙관적'}으로 나오는 편입니다.</strong>{' '}
      {row.year}년 {row.festival}을 개막 전날 시점으로 되돌려 예측해 보니, 가장 붐빈 날의 예측이
      실제보다{' '}
      <strong>
        {pct(size, 0)} {under ? '낮았습니다' : '높았습니다'}
      </strong>{' '}
      (실제 = 예측의 {actualOverPred.toFixed(1)}배).{' '}
      {peakHoliday && row.actualPeakDate && (
        <>
          그해 피크일 {formatKorean(row.actualPeakDate)}은 <strong>{peakHoliday}</strong>과 겹친
          날이라 축제 효과에 연휴 효과가 얹힌 값입니다.{' '}
        </>
      )}
      {under
        ? `올해 화면의 피크 혼잡도도 실제보다 낮을 수 있으니, 피크일 인력·주차는 표시값의 ${actualOverPred.toFixed(1)}배까지 열어 두는 것이 안전합니다.`
        : '올해 화면의 피크 혼잡도가 실제보다 높게 나올 수 있으니, 과잉 배치가 되지 않도록 검토하십시오.'}{' '}
      모델 전체(179건)의 평균 오차는 위 카드의 수치입니다.
    </p>
  )
}

export function AccuracyPanel({
  backtest,
  festivalTitle,
}: {
  backtest: Backtest
  festivalTitle?: string
}) {
  const mine = backtest.rows.find((r) => r.festival === festivalTitle)
  const rows = [...backtest.rows].sort((a, b) => a.mapeModel - b.mapeModel)
  const medModel = backtest.mapeModelMedian ?? median(backtest.rows.map((r) => r.mapeModel))
  const medFlat = backtest.mapeFlatMedian ?? median(backtest.rows.map((r) => r.mapeFlat))
  const medPrev =
    backtest.mapeLastYearMedian ??
    median(backtest.rows.filter((r) => r.mapeLastYear != null).map((r) => r.mapeLastYear as number))
  // 표본이 몇 건 안 되면 평균과 중앙값이 거의 같아 굳이 둘 다 적을 이유가 없다
  const hasMedian = backtest.rows.length >= 20 && medModel != null

  // 표가 179행이면 선택한 축제의 행이 화면 밖에 있기 십상이다.
  // 축제를 바꿀 때마다 그 행이 보이는 위치로 표 안쪽 스크롤만 옮긴다 (페이지 전체는 건드리지 않는다).
  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = scrollRef.current
    const row = box?.querySelector<HTMLTableRowElement>('tr[aria-current="true"]')
    if (!box || !row) return
    const head = box.querySelector<HTMLElement>('thead')?.offsetHeight ?? 0
    const target = row.offsetTop - head - (box.clientHeight - row.offsetHeight) / 2
    box.scrollTop = Math.max(0, target)
  }, [festivalTitle, rows.length])

  return (
    <div>
      {mine && <BiasNote row={mine} />}

      <div className="accuracy__scores">
        <div className="accuracy__score accuracy__score--main">
          <span className="accuracy__label">미리페스타</span>
          <strong>{pct(backtest.mapeModel)}</strong>
          <span className="accuracy__sub">
            일별 평균 오차{hasMedian && ` · 중앙값 ${pct(medModel)}`}
          </span>
        </div>
        <div className="accuracy__score">
          <span className="accuracy__label">축제 효과 미반영</span>
          <strong>{pct(backtest.mapeFlat)}</strong>
          <span className="accuracy__sub">
            평소 수요만 사용{hasMedian && ` · 중앙값 ${pct(medFlat)}`}
          </span>
        </div>
        <div className="accuracy__score">
          <span className="accuracy__label">전년 실적 기반 추정</span>
          <strong>{pct(backtest.mapeLastYear)}</strong>
          <span className="accuracy__sub">
            전년 실측 그대로{hasMedian && ` · 중앙값 ${pct(medPrev)}`}
          </span>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="accuracy__scroll"
        style={{ maxHeight: 320, overflowY: 'auto', marginTop: 20 }}
      >
        <table className="table">
          <thead>
            <tr>
              <th scope="col">축제</th>
              <th scope="col">검증 연도</th>
              <th scope="col">미리페스타</th>
              <th scope="col">평소 수요</th>
              <th scope="col">전년 실적 추정</th>
              <th scope="col">피크 오차</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.festival}-${r.year}`} aria-current={r.festival === festivalTitle}>
                <td>{r.festival}</td>
                <td>{r.year}</td>
                <td>
                  <strong>{pct(r.mapeModel)}</strong>
                </td>
                <td>{pct(r.mapeFlat)}</td>
                <td>{pct(r.mapeLastYear)}</td>
                <td>
                  {r.peakErrPct > 0 ? '+' : ''}
                  {pct(r.peakErrPct, 0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="accuracy__print-note">
        ※ 인쇄본에는 현재 축제의 검증 행만 표시. 전체 179건은 화면에서 확인.
      </p>

      <ul className="method method__list">
        <li>
          검증 방법 — 축제 <strong>개막 전일</strong>에서 데이터를 잘라내고, 화면과 동일한 모델로 그
          축제를 예측한 뒤 실측과 대조 (미래 데이터 미사용)
        </li>
        <li>
          평균 오차 — 일별 예측의 평균 절대 백분율 오차(MAPE). 낮을수록 정확.
          {hasMedian &&
            ' 중앙값을 함께 적은 이유는 표본 1건짜리 축제의 큰 오차가 평균을 끌어올리기 때문'}
        </li>
        <li>
          피크 오차 — 가장 붐빈 날의 예측 대비 실측. <strong>음수는 과소예측</strong>
        </li>
        <li>
          한계 — 보유 방문자 데이터가 3년치라 축제별 과거 개최분이 1~2회입니다. 축제 증폭 배수의
          표본이 얇아 참고치로 읽어야 합니다. 검증 대상 {backtest.festivals}건
        </li>
      </ul>
    </div>
  )
}
