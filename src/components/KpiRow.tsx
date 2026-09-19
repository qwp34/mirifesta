import type { Forecast } from '../types'
import { formatKoreanFull } from '../lib/date'

export function KpiRow({ forecast }: { forecast: Forecast }) {
  const peak = forecast.peak
  const peakTone =
    peak.level === 'critical' ? 'kpi--critical' : peak.level === 'high' ? 'kpi--serious' : ''

  return (
    <div className="kpis">
      <div className="kpi">
        <p className="kpi__label">축제 순증 방문객</p>
        <p className="kpi__value">
          {forecast.upliftVisitors.toLocaleString('ko-KR')}
          <span className="kpi__unit">명</span>
        </p>
        <p className="kpi__note">
          시군구 전체 {forecast.totalVisitors.toLocaleString('ko-KR')}명 중
        </p>
      </div>

      <div className="kpi">
        <p className="kpi__label">축제 증폭 배수</p>
        <p className="kpi__value">
          {forecast.upliftFactor.toFixed(2)}
          <span className="kpi__unit">배</span>
        </p>
        <p className="kpi__note">평상시 기대값 대비</p>
      </div>

      <div className={`kpi ${peakTone}`}>
        <p className="kpi__label">최대 혼잡일</p>
        <p className="kpi__value">{formatKoreanFull(peak.d).slice(5)}</p>
        <p className="kpi__note">{peak.predicted.toLocaleString('ko-KR')}명 예상</p>
      </div>

      <div className={`kpi ${peakTone}`}>
        <p className="kpi__label">피크 혼잡 지수</p>
        <p className="kpi__value">
          {peak.congestion}
          <span className="kpi__unit">%</span>
        </p>
        <p className="kpi__note">
          과거 2년 최대 부하 일 {forecast.capacity.toLocaleString('ko-KR')}명
        </p>
      </div>
    </div>
  )
}
