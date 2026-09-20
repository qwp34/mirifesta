import type { Brief, BriefLine } from '../lib/report'
import { SectionIcon } from './SectionIcon'

/**
 * 세 줄의 앞 라벨은 '무슨 종류의 문장인가'를 알리는 구분자다.
 *
 * 그런데 risk 줄에 축제 상태와 무관하게 늘 '위험'이 붙으면,
 * 혼잡도 67%에 초과일수 0일인 축제에도 경고가 달려 읽는 사람을 속인다.
 * 경고를 남발하면 정작 111%짜리 축제의 '위험'이 값싸진다.
 * 그래서 risk 줄의 라벨과 아이콘만 브리핑 등급을 따라가게 한다.
 */
function kindLabel(kind: BriefLine['kind'], level: Brief['level']): string {
  if (kind === 'action') return '조치'
  if (kind === 'advice') return '권고'
  // briefLevel 이 100% 를 기준으로 갈라 두었으므로, critical·serious = 한계 초과다.
  if (level === 'critical' || level === 'serious') return '위험'
  return level === 'warning' ? '주의' : '정상'
}

function CircleCheck() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="7.4" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M6.6 10.2l2.4 2.4 4.5-5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function KindIcon({ kind, level }: { kind: BriefLine['kind']; level: Brief['level'] }) {
  if (kind === 'risk') {
    // 한계를 넘는 축제에만 삼각형 경고를 쓴다.
    if (level === 'critical' || level === 'serious') {
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M10 2.8L18 16.8H2L10 2.8z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M10 8v3.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="10" cy="14" r="0.95" fill="currentColor" />
        </svg>
      )
    }
    if (level === 'warning') {
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="7.4" stroke="currentColor" strokeWidth="1.7" />
          <path d="M10 6v4.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="10" cy="13.6" r="0.95" fill="currentColor" />
        </svg>
      )
    }
    return <CircleCheck />
  }

  if (kind === 'action') {
    // 조치는 '해야 할 일 목록'이다. 체크 동그라미는 '정상'에 넘겨준다.
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path
          d="M6.4 3.6h7.2c.6 0 1.1.5 1.1 1.1v11.6c0 .6-.5 1.1-1.1 1.1H6.4c-.6 0-1.1-.5-1.1-1.1V4.7c0-.6.5-1.1 1.1-1.1z"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <path d="M8 8.2h4M8 11.6h4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M10 2.6c-2.8 0-5 2.2-5 4.9 0 1.8 1 3 1.8 4 .5.6.7 1.1.7 1.7h5c0-.6.2-1.1.7-1.7.8-1 1.8-2.2 1.8-4 0-2.7-2.2-4.9-5-4.9z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M8.2 16.4h3.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

export function BriefPanel({ brief, printOff }: { brief: Brief; printOff?: boolean }) {
  return (
    <section
      className={`brief brief--${brief.level}`}
      id="brief"
      data-print={printOff ? 'off' : undefined}
      data-reveal=""
    >
      <div className="brief__head">
        {/* 다른 섹션 제목과 같은 급으로 맞춘다. 판정문이 그 아래에서 크게 선다 */}
        <h2 className="card__title">
          <SectionIcon name="brief" />
          {brief.generated ? '자동 생성 브리핑' : '핵심 브리핑'}
        </h2>
        <p className="brief__verdict">{brief.verdict}</p>
      </div>
      <ol className="brief__lines">
        {brief.lines.map((l) => (
          <li key={l.kind} className={`brief__line brief__line--${l.kind}`}>
            <span className="brief__icon">
              <KindIcon kind={l.kind} level={brief.level} />
            </span>
            <span className="brief__tag">{kindLabel(l.kind, brief.level)}</span>
            <span className="brief__text">{l.text}</span>
          </li>
        ))}
      </ol>
      {/* 작성 주체는 지우지 않는다. 문장을 언어모델이 썼다는 사실을 감추면
          "이 문장 누가 썼습니까"라는 질문 하나로 신뢰가 통째로 무너진다.
          대신 공문서 문투로 정리하고, 인용 수치의 출처를 앞세운다. */}
      <p className="brief__source">
        {brief.generated
          ? '▶ 본 요약은 공공데이터 기반 수요 예측 알고리즘의 산출 결과를 언어모델이 정리한 것으로, 인용된 수치는 전량 하단 분석에서 산출된 값임.'
          : '▶ 본 요약은 공공데이터 기반 수요 예측 알고리즘의 산출 결과를 규칙에 따라 자동 생성한 것임.'}
      </p>
    </section>
  )
}
