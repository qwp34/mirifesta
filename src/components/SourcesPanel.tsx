/** 근거가 적용되는 화면 영역 */
export type SourceScope = 'brief' | 'forecast' | 'trend' | 'congestion' | 'budget'

interface Source {
  label: string
  detail: string
  /** legal = 법령, api = 공공 API, internal = 서비스 내부 산정 기준 */
  kind: 'legal' | 'api' | 'internal'
  /** 이 근거가 뒷받침하는 패널들 */
  scopes: SourceScope[]
  href?: string
}

/**
 * 산출 근거.
 *
 * 예산 편성 자료로 쓰이려면 모든 수치가 어디서 왔는지 밝혀져 있어야 한다.
 * 특히 법령이 정한 기준과 이 서비스가 제안하는 기준을 섞어 적지 않는 것이 중요하다.
 * 섞어 적는 순간 결재 라인에서 신뢰를 잃는다.
 *
 * 패널마다 필요한 근거만 보여주기 위해 항목별로 적용 범위를 달아 두었다.
 */
const SOURCES: Source[] = [
  {
    kind: 'api',
    label: '일별 방문자 수',
    scopes: ['brief', 'forecast', 'congestion', 'budget'],
    detail:
      '관광 빅데이터 정보 서비스 · locgoRegnVisitrDDList\n이동통신 기반 추정치. 현지인·외지인·외국인 구분 제공.\n본 서비스는 외지인을 관광 수요의 대리지표로 사용.',
    href: 'https://www.data.go.kr/data/15101972/openapi.do',
  },
  {
    kind: 'api',
    label: '비교 기준선 (집중률 예측)',
    scopes: ['brief', 'forecast'],
    detail:
      '관광지 집중률 예측 정보 서비스 · tatsCnctrRatedList\n공사의 향후 30일 예측을 가공 없이 비교 기준으로 사용.',
  },
  {
    kind: 'api',
    label: '축제 기간 · 개최지',
    scopes: ['brief', 'forecast', 'trend'],
    detail:
      '국문 관광정보 서비스 · searchFestival2\n개최 기간·법정동 시군구 코드를 방문자 데이터 결합 키로 사용.',
    href: 'https://www.data.go.kr/data/15101578/openapi.do',
  },
  {
    kind: 'api',
    label: '검색 관심도',
    scopes: ['trend'],
    detail:
      '네이버 데이터랩 통합 검색어 트렌드\n조회 구간 최대값 100 기준 상대 지수 · 방문객 수로 환산하지 않음.\n개최일이 해마다 바뀌므로 작년 곡선은 검색 정점 기준 정렬.',
  },
  {
    kind: 'api',
    label: '검색 건수 환산 기준',
    scopes: ['trend'],
    detail:
      '네이버 검색광고 API 키워드도구 (키워드별 최근 30일 PC·모바일 검색수)\n데이터랩 상대 지수를 실제 검색 건수로 환산하기 위한 기준 데이터.\n환산 계수 = 월간 검색수 ÷ 같은 30일간 지수 합 · 축제별 산출.\n월간 100건 미만이거나 최근 지수 표본이 부족한 축제는 환산하지 않고 지수로 표시.',
  },
  {
    kind: 'internal',
    label: '예측 산출식',
    scopes: ['brief', 'forecast'],
    detail:
      '예측 = 평소 예상 방문(요일 × 월 × 연간 추세) × 평소 대비 배수\n배수는 과거 축제 기간 ↔ 그 전후 21일 대조 · 계절 효과 상쇄.\n계절성 학습에서 과거 축제 기간 제외 — 기준선 오염 방지.',
  },
  {
    kind: 'legal',
    label: '안전관리계획 수립 의무 기준',
    scopes: ['brief', 'congestion', 'budget'],
    detail:
      '「재난 및 안전관리 기본법 시행령」 제73조의9 제1항\n순간 최대 관람객 1천명 이상 예상 시 안전관리계획 수립 의무.\n일별 방문객 예측은 이 판단의 기초 자료.',
    href: 'https://www.law.go.kr/LSW/lumLsLinkPop.do?lspttninfSeq=146372&chrClsCd=010202',
  },
  {
    kind: 'internal',
    label: '안전요원 배치 비율',
    scopes: ['brief', 'budget'],
    detail:
      '법정 배치 비율 없음 — 축제 형태·장소·위험요소별 개별 산정 사항.\n초기값 추가 방문객 1,000명당 3명 · 화면에서 조정 가능.\n평소 방문 인구 제외, 축제로 인한 추가 방문객에만 적용.',
  },
  {
    kind: 'internal',
    label: '예산 배분 비율',
    scopes: ['brief', 'budget'],
    detail:
      '법정 기준 아님 · 본 서비스 제안값.\n혼잡 위험일 비중↑ → 안전관리 비중↑, 집객 홍보 비중↓.\n총액은 입력한 확정 예산 · 비율은 검토 출발점.',
  },
  {
    kind: 'internal',
    label: '수용 한계 (혼잡도 100%)',
    scopes: ['brief', 'forecast', 'congestion'],
    detail:
      '※ 혼잡도 100% 기준: 직접 입력한 일 최대 수용 인원 (미입력 시 과거 2년 실적 상위 1% 규모 적용)\n상위 1% 규모는 물리적 수용력이 아니라 해당 시군구가 실제로 감당한 최대 방문 실적.\n100% 초과 = 전례 없는 규모.\n수용 인원을 직접 입력한 경우 혼잡도는 해당 지자체의 자체 기준으로 산출.',
  },
  {
    kind: 'internal',
    label: '데이터 갱신 주기',
    scopes: ['brief', 'forecast', 'congestion', 'budget'],
    detail:
      '방문자 수 데이터는 약 한 달 시차를 두고 공개.\n실시간 관측이 아닌, 공개된 과거 실적 기반 사전 추정.',
  },
]

const KIND_LABEL: Record<Source['kind'], string> = {
  legal: '법령',
  api: '공공 데이터',
  internal: '서비스 산정 기준',
}

export function SourcesPanel({ scope }: { scope?: SourceScope }) {
  const items = scope ? SOURCES.filter((s) => s.scopes.includes(scope)) : SOURCES

  return (
    <div className="sources">
      {items.map((s) => (
        <div className="source" key={s.label}>
          <div className="source__head">
            <span className={`source__kind source__kind--${s.kind}`}>{KIND_LABEL[s.kind]}</span>
            <span className="source__label">{s.label}</span>
          </div>
          <p className="source__detail source__detail--lines">
            {s.detail}
            {s.href && (
              <>
                {' '}
                <a href={s.href} target="_blank" rel="noreferrer noopener">
                  원문 보기
                </a>
              </>
            )}
          </p>
        </div>
      ))}
    </div>
  )
}
