import { prefersReducedMotion } from '../lib/motion'

interface Section {
  id: string
  label: string
}

/**
 * 화면 내 목차.
 *
 * 축제 선택(필터)과 섹션 이동(내비게이션)은 성격이 다른 기능이라 섞으면 혼란스럽다.
 * 사이드바 위쪽은 "무엇을 볼 것인가", 아래쪽은 "어디를 볼 것인가"로 층을 나눴다.
 */
export function SectionNav({ sections }: { sections: Section[] }) {
  function go(e: React.MouseEvent<HTMLAnchorElement>, id: string) {
    e.preventDefault()
    const el = document.getElementById(id)
    if (!el) return
    el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
    // 해시는 남기되 점프는 막는다
    history.replaceState(null, '', `#${id}`)
  }

  return (
    <nav className="card section-nav" aria-label="화면 내 이동">
      <div className="card__head">
        <h2 className="card__title">목차</h2>
      </div>
      <div className="card__body">
        <ul className="section-nav__list">
          {sections.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} onClick={(e) => go(e, s.id)}>
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  )
}
