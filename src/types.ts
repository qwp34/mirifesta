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
  /**
   * 네이버 검색광고 키워드도구가 준 실제 월간 검색수(PC+모바일)와,
   * 같은 30일간 데이터랩 지수 합으로 나눈 환산 계수. perIndex 가 null 이면 환산 불가
   * (검색수가 "10건 미만"으로 뭉개졌거나 지수 표본이 모자란 경우).
   */
  volume?: {
    monthlyTotal: number | null
    perIndex: number | null
    basis: { from: string | null; to: string | null; days: number }
    fetchedAt: string
  }
}

/**
 * 축제 목록에 띄울 한 줄 요약.
 *
 * 전국 축제를 다 담으면 방문자 원자료가 수 MB가 되어 첫 화면이 늦어진다.
 * 그래서 원자료는 시군구별 파일로 쪼개 필요할 때만 받고,
 * 목록 정렬·표시에 필요한 값만 수집 시점에 미리 계산해 여기 담는다.
 */
export interface FestivalSummary {
  upliftFactor: number
  upliftVisitors: number
  peakCongestion: number
  peakLevel: CongestionLevel
}

export interface DataBundle {
  generatedAt: string
  /** live = 실제 API 수집분, mock = 개발용 합성 데이터 */
  source: 'live' | 'mock'
  festivals: Festival[]
  /**
   * 시군구별 방문자 원자료.
   * 분할 저장(data/visitors/<시군구코드>.json)일 때는 비어 있고, 선택 시 채워진다.
   */
  visitors: Record<string, VisitorSeries>
  /** 분할 저장을 쓰는 번들인지 — true 면 앱이 시군구 파일을 따로 받아온다 */
  splitVisitors?: boolean
  /** 목록 표시용 사전 계산값 (분할 저장일 때 필수) */
  summary?: Record<string, FestivalSummary>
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

/** 백테스트 한 건 — scripts/backtest.ts 가 생성 */
export interface BacktestRow {
  festival: string
  signguNm: string
  year: number
  days: number
  actualPeak: number
  actualPeakDate?: string
  predPeak: number
  peakErrPct: number
  mapeModel: number
  mapeFlat: number
  mapeLastYear: number | null
  mapeRidge: number
  upliftUsed: number
  sample: number
}

export interface Backtest {
  generatedAt: string
  method: string
  festivals: number
  mapeModel: number
  mapeFlat: number
  mapeDecomposition: number
  mapeLastYear: number | null
  /** 중앙값 — 구버전 backtest.json 에는 없을 수 있다 */
  mapeModelMedian?: number
  mapeFlatMedian?: number
  mapeLastYearMedian?: number | null
  rows: BacktestRow[]
}
