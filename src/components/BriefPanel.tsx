import type { Brief, BriefLine } from '../lib/report'

const KIND_LABEL: Record<BriefLine['kind'], string> = {
  risk: '위험',
  action: '조치',
  advice: '권고',
}

function KindIcon({ kind }: { kind: BriefLine['kind'] }) {
  if (kind === 'risk') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M10 2.8L18 16.8H2L10 2.8z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M10 8v3.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="10" cy="14" r="0.95" fill="currentColor" />
      </svg>
    )
  }
  if (kind === 'action') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <circle cx="10" cy="10" r="7.4" stroke="currentColor" strokeWidth="1.7" />
        <path d="M6.6 10.2l2.4 2.4 4.5-5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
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

export function BriefPanel({ brief, onOpenSources }: { brief: Brief; onOpenSources: () => void }) {
  return (
    <section className={`brief brief--${brief.level}`} id="brief">
      <div className="brief__head">
        <div className="brief__eyebrow-row">
          <span className="brief__eyebrow">
            {brief.generated ? '자동 생성 브리핑' : '핵심 브리핑'}
          </span>
          <button type="button" className="brief__sources-btn" onClick={onOpenSources}>
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <circle cx="10" cy="10" r="7.4" stroke="currentColor" strokeWidth="1.6" />
              <path d="M10 9.2v4.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              <circle cx="10" cy="6.4" r="0.95" fill="currentColor" />
            </svg>
            산출 근거
          </button>
        </div>
        <h2 className="brief__verdict">{brief.verdict}</h2>
      </div>
      <ol className="brief__lines">
        {brief.lines.map((l) => (
          <li key={l.kind} className={`brief__line brief__line--${l.kind}`}>
            <span className="brief__icon">
              <KindIcon kind={l.kind} />
            </span>
            <span className="brief__tag">{KIND_LABEL[l.kind]}</span>
            <span className="brief__text">{l.text}</span>
          </li>
        ))}
      </ol>
      <p className="brief__source">
        {brief.generated
          ? '예측 결과를 근거로 언어모델이 작성한 요약입니다. 수치는 모두 아래 분석에서 산출된 값이며, 모델이 새로 만들어낸 숫자는 없습니다.'
          : '아래 예측·혼잡·예산 분석에서 산출된 수치를 규칙에 따라 요약했습니다.'}{' '}
        <button type="button" className="brief__inline-link" onClick={onOpenSources}>
          각 수치의 출처 보기
        </button>
      </p>
    </section>
  )
}
