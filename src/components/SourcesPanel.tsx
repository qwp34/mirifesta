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
      '한국관광공사 관광 빅데이터 정보 서비스 — 기초지자체 지역 방문자 수 집계(locgoRegnVisitrDDList). 이동통신 기반 추정치로 현지인·외지인·외국인을 구분해 제공하며, 본 서비스는 외지인을 관광 수요의 대리지표로 사용합니다.',
    href: 'https://www.data.go.kr/data/15101972/openapi.do',
  },
  {
    kind: 'api',
    label: '비교 기준선 (집중률 예측)',
    scopes: ['brief', 'forecast'],
    detail:
      '한국관광공사 관광지 집중률 방문자 추이 예측 정보 서비스(tatsCnctrRatedList). 공사가 제공하는 향후 30일 예측을 그대로 가져와 비교 기준으로 사용합니다.',
  },
  {
    kind: 'api',
    label: '축제 기간 · 개최지',
    scopes: ['brief', 'forecast', 'trend'],
    detail:
      '한국관광공사 국문 관광정보 서비스 — 행사 정보 조회(searchFestival2). 개최 기간과 법정동 시군구 코드를 방문자 데이터와 결합하는 키로 사용합니다.',
    href: 'https://www.data.go.kr/data/15101578/openapi.do',
  },
  {
    kind: 'api',
    label: '검색 관심도',
    scopes: ['trend'],
    detail:
      '네이버 데이터랩 통합 검색어 트렌드. 조회 구간 내 최대값을 100으로 둔 상대 지수이며, 방문객 수로 환산하지 않고 관심도의 시점 변화를 읽는 보조 지표로만 사용합니다. 축제 개최일이 해마다 옮겨 다니므로 작년 곡선은 검색 정점을 개막 시점에 맞춰 정렬합니다.',
  },
  {
    kind: 'internal',
    label: '예측 산출식',
    scopes: ['brief', 'forecast'],
    detail:
      '축제가 없을 때의 예상 방문(요일 지수 × 월 지수 × 연간 추세)에 평소 대비 배수를 적용합니다. 배수는 과거 같은 축제 기간을 그 전후 21일과 대조해 산출하므로 계절 효과가 분자·분모에서 상쇄됩니다. 계절성 학습에서는 과거 축제 기간을 제외해, 매년 같은 시기에 열리는 축제의 효과가 기준선에 흡수되는 것을 막습니다.',
  },
  {
    kind: 'legal',
    label: '안전관리계획 수립 의무 기준',
    scopes: ['brief', 'congestion', 'budget'],
    detail:
      '「재난 및 안전관리 기본법 시행령」 제73조의9 제1항 — 축제기간 중 순간 최대 관람객이 1천명 이상으로 예상되는 지역축제는 안전관리계획을 수립해야 합니다. 본 서비스의 일별 방문객 예측은 이 판단의 기초 자료로 활용할 수 있습니다.',
    href: 'https://www.law.go.kr/LSW/lumLsLinkPop.do?lspttninfSeq=146372&chrClsCd=010202',
  },
  {
    kind: 'internal',
    label: '안전요원 배치 비율',
    scopes: ['brief', 'budget'],
    detail:
      '법령이 정한 일률적 배치 비율은 없습니다. 인력 수는 축제의 형태·장소·위험요소에 따라 개별 산정하도록 되어 있으므로, 본 서비스는 초기값(추가 방문객 1,000명당 3명)을 제시하되 소속 지자체 기준으로 조정할 수 있게 했습니다. 평소 방문 인구는 기존 행정 인력이 감당하고 있다고 보아 축제로 인한 추가 방문객에만 적용합니다.',
  },
  {
    kind: 'internal',
    label: '예산 배분 비율',
    scopes: ['brief', 'budget'],
    detail:
      '법정 기준이 아닌 본 서비스의 제안값입니다. 혼잡 위험일 비중이 높을수록 안전관리 비중을 올리고 집객 홍보 비중을 낮추는 규칙을 적용합니다. 총액은 실무자가 입력한 확정 예산을 그대로 사용하며, 비율은 검토 출발점으로 삼아 조정하십시오.',
  },
  {
    kind: 'internal',
    label: '수용 한계 (혼잡도 100%)',
    scopes: ['brief', 'forecast', 'congestion'],
    detail:
      '해당 시군구가 과거 2년간 실제로 기록한 일별 방문 상위 1% 수준입니다. 물리적 수용력이 아니라 "이 지역이 실제로 감당해 본 최대 규모"를 뜻하므로, 100%를 넘는다는 것은 전례 없는 규모라는 의미입니다.',
  },
  {
    kind: 'internal',
    label: '데이터 갱신 주기',
    scopes: ['brief', 'forecast', 'congestion', 'budget'],
    detail:
      '방문자 수 데이터는 공사에서 약 한 달의 시차를 두고 공개됩니다. 따라서 본 예측은 실시간 관측이 아니라 공개된 과거 실적에 기반한 사전 추정입니다.',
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
          <p className="source__detail">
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
