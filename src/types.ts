export interface Festival {
  id: string
  title: string
  /** YYYYMMDD */
  start: string
  /** YYYYMMDD */
  end: string
  addr: string
  lat: number
  lng: number
  /** 법정동 시도 코드 */
  regnCd: string
  /** 시군구 코드 (방문자수 API의 signguCode와 매칭) */
  signguCd: string
  signguNm: string
  image?: string
}

export interface VisitorDay {
  /** YYYYMMDD */
  d: string
  /** 외지인 (touDivCd=2) — 관광 수요의 대리지표 */
  outside: number
  /** 현지인 (touDivCd=1) */
  local: number
  /** 외국인 (touDivCd=3) */
  foreign: number
}

export interface VisitorSeries {
  signguCd: string
  signguNm: string
  daily: VisitorDay[]
}

export interface ConcentrationSeries {
  signguCd: string
  signguNm: string
  /** 대표 관광지명 */
  spot: string
  /** 공사가 제공하는 향후 30일 집중률 */
  points: { d: string; rate: number }[]
}

/** 네이버 데이터랩 검색어 트렌드 — 축제명 검색량의 상대 지수 */
export interface FestivalTrend {
  festivalId: string
  keyword: string
  keywords: string[]
  from: string
  to: string
  /** ratio 는 요청 구간 내 최대값을 100으로 둔 상대 지수 */
  points: { d: string; ratio: number }[]
}

export interface DataBundle {
  generatedAt: string
  /** live = 실제 API 수집분, mock = 개발용 합성 데이터 */
  source: 'live' | 'mock'
  festivals: Festival[]
  visitors: Record<string, VisitorSeries>
  concentration: Record<string, ConcentrationSeries>
  /** 네이버 검색 트렌드 (선택) — fetch-trends.mjs 로 수집 */
  trends?: Record<string, FestivalTrend>
  /** 언어모델이 사전 생성한 브리핑 (선택) — generate-brief.ts 로 생성 */
  briefs?: Record<string, GeneratedBrief>
}

export interface GeneratedBrief {
  verdict: string
  lines: { kind: 'risk' | 'action' | 'advice'; text: string }[]
  model: string
  generatedAt: string
}

export type CongestionLevel = 'low' | 'normal' | 'high' | 'critical'

export interface ForecastDay {
  /** YYYYMMDD */
  d: string
  /** 0=일 … 6=토 */
  dow: number
  /** 공사 집중률을 방문자 규모로 환산한 기준선 (공사 예측이 없는 날은 null) */
  baseline: number | null
  /** 미리페스타 보정 예측 (시군구 전체 외지인) */
  predicted: number
  /** 그중 축제에 기인한 순증분 — 인력·예산 산정의 기준 */
  attributable: number
  isFestival: boolean
  /** 수용 여력 대비 혼잡 지수 (100 = 수용 한계) */
  congestion: number
  level: CongestionLevel
}

export interface Forecast {
  festival: Festival
  days: ForecastDay[]
  /** 축제 기간 예상 누적 방문객 (외지인 기준) */
  totalVisitors: number
  /** 기준선 대비 추가 유입분 */
  upliftVisitors: number
  /** 과거 실적에서 추정한 축제 증폭 배수 */
  upliftFactor: number
  /** 증폭 배수 산출 근거 */
  upliftBasis: string
  peak: ForecastDay
  /** 수용 한계 (일일) */
  capacity: number
  /** 과거 실적으로 추정한 수용 한계 — 담당자가 값을 넣어도 비교용으로 남긴다 */
  estimatedCapacity: number
  /** 지금 쓰고 있는 수용 한계의 출처 */
  capacitySource: 'estimated' | 'manual'
}
