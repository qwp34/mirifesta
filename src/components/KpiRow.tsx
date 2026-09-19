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

export function KpiRow({ forecast }: { forecast: Forecast }) {
  const peak = forecast.peak
  const peakTone =
    peak.level === 'critical' ? 'kpi--critical' : peak.level === 'high' ? 'kpi--serious' : ''

  return (
    <div className="kpis">
      <div className="kpi">
        <p className="kpi__label">예상 추가 방문객</p>
        <p className="kpi__value">
          {forecast.upliftVisitors.toLocaleString('ko-KR')}
          <span className="kpi__unit">명</span>
        </p>
        <p className="kpi__note">
          축제 기간 시군구 전체 {forecast.totalVisitors.toLocaleString('ko-KR')}명 중
        </p>
      </div>

      <div className="kpi">
        <p className="kpi__label">평소 대비 방문객</p>
        <p className="kpi__value">
          {forecast.upliftFactor.toFixed(2)}
          <span className="kpi__unit">배</span>
        </p>
        <p className="kpi__note">축제가 없을 때의 예상 방문 대비</p>
      </div>

      <div className={`kpi ${peakTone}`}>
        <div className="kpi__head">
          <p className="kpi__label">가장 붐비는 날</p>
          <Signal level={peak.level} />
        </div>
        <p className="kpi__value">{formatKoreanFull(peak.d).slice(5)}</p>
        <p className="kpi__note">방문객 {peak.predicted.toLocaleString('ko-KR')}명 예상</p>
      </div>

      <div className={`kpi ${peakTone}`}>
        <div className="kpi__head">
          <p className="kpi__label">최대 혼잡도</p>
          <Signal level={peak.level} />
        </div>
        <p className="kpi__value">
          {peak.congestion}
          <span className="kpi__unit">%</span>
        </p>
        <p className="kpi__note">
          과거 최대 수용 실적 일 {forecast.capacity.toLocaleString('ko-KR')}명 기준
        </p>
      </div>
    </div>
  )
}
