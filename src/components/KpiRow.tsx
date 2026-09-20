import type { CongestionLevel, Forecast } from '../types'
import { formatKoreanFull } from '../lib/date'

const SIGNAL_LABEL: Record<CongestionLevel, string> = {
  low: '여유',
  normal: '보통',
  high: '주의',
  critical: '위험',
}

export function Signal({ level }: { level: CongestionLevel }) {
  return (
    <span className={`signal signal--${level}`}>
      <span className="signal__dot" />
      {SIGNAL_LABEL[level]}
    </span>
  )
}

/**
 * 종합 수요 요약 배너.
 *
 * 국가통계포털(KOSIS) 첫 화면의 지표 배너 구조를 따른다 — 왼쪽에 제목과 기준일,
 * 오른쪽에 알약 라벨 + 큰 숫자. 흰 카드 넷을 따로 두면 눈이 네 번 멈추는데,
 * 짙은 단색 띠 하나로 묶으면 "이 축제의 핵심 숫자 넷"이 한 덩어리로 읽힌다.
 *
 * 색은 서비스 기본색(--series-mirifesta)의 짙은 계열로 두어 브랜드와 잇는다.
 * 흰 글자 대비 9.6:1. 등급 신호(여유·보통·주의·위험)는 색 이름을 글자로도 적어
 * 짙은 배경 위에서도 색만으로 뜻을 전하지 않는다.
 */
export function KpiRow({ forecast, asOf }: { forecast: Forecast; asOf?: string }) {
  const peak = forecast.peak
  const peakTone = peak.level === 'critical' || peak.level === 'high' ? ` kpi--${peak.level}` : ''

  return (
    <section className="kpis" aria-label="종합 수요 요약">
      <div className="kpis__head">
        <h2 className="kpis__title">종합 수요 요약</h2>
        <p className="kpis__asof">
          {asOf ? `${new Date(asOf).toLocaleDateString('ko-KR')} 수집 기준` : '수집 데이터 기준'}
        </p>
      </div>

      <div className="kpis__grid">
        <div className="kpi">
          <span className="kpi__label">예상 추가 방문객</span>
          <p className="kpi__value">
            {forecast.upliftVisitors.toLocaleString('ko-KR')}
            <span className="kpi__unit">명</span>
          </p>
          <p className="kpi__note">
            축제 기간 시군구 전체 {forecast.totalVisitors.toLocaleString('ko-KR')}명 중
          </p>
        </div>

        <div className="kpi">
          <span className="kpi__label">평소 대비 방문객</span>
          <p className="kpi__value">
            {forecast.upliftFactor.toFixed(2)}
            <span className="kpi__unit">배</span>
          </p>
          <p className="kpi__note">축제가 없을 때의 예상 방문 대비</p>
        </div>

        <div className={`kpi${peakTone}`}>
          <span className="kpi__label">가장 붐비는 날</span>
          <p className="kpi__value">{formatKoreanFull(peak.d).slice(5)}</p>
          <p className="kpi__note">방문객 {peak.predicted.toLocaleString('ko-KR')}명 예상</p>
        </div>

        <div className={`kpi${peakTone}`}>
          <span className="kpi__label">최대 혼잡도</span>
          <p className="kpi__value">
            {peak.congestion}
            <span className="kpi__unit">%</span>
            <Signal level={peak.level} />
          </p>
          <p className="kpi__note">
            {forecast.capacitySource === 'manual' ? '입력한' : '과거 실적 추정'} 일 최대 수용
            <br />
            {forecast.capacity.toLocaleString('ko-KR')}명 = 100%
          </p>
        </div>
      </div>
    </section>
  )
}
