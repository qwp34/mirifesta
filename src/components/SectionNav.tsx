import { useEffect, useRef } from 'react'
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
const EDITABLE = /^(INPUT|TEXTAREA|SELECT)$/

export function SectionNav({ sections }: { sections: Section[] }) {
  const listRef = useRef<HTMLUListElement>(null)

  function go(e: React.MouseEvent<HTMLAnchorElement>, id: string) {
    e.preventDefault()
    const el = document.getElementById(id)
    if (!el) return
    el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
    // 해시는 남기되 점프는 막는다
    history.replaceState(null, '', `#${id}`)
  }

  /* 키보드 규약 — 정부24·KOSIS 같은 공공 사이트와 같은 브라우저 기본 방식을 따른다.
       Tab / Shift+Tab : 조작 요소 사이 이동 (본문 ↔ 목차 포함)
       ↑↓ (본문)       : 브라우저 기본 = 페이지 스크롤. 가로채지 않는다
       ↑↓ (목차 안)    : 이웃 항목으로 — 목록 위젯 안에서만 화살표를 쓰는 WAI-ARIA 관행
       Enter 또는 →    : 그 섹션으로 이동해 제목에 초점
     본문에서 목차로 가는 지름길은 페이지 첫 요소인 "본문 바로가기" 옆의 "목차 바로가기" 링크다. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null
      if (!active || EDITABLE.test(active.tagName) || active.isContentEditable) return
      const links = Array.from(listRef.current?.querySelectorAll<HTMLAnchorElement>('a') ?? [])
      const inNav = links.includes(active as HTMLAnchorElement)

      if (inNav) {
        const i = links.indexOf(active as HTMLAnchorElement)
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          links[(i + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length]?.focus()
        } else if (e.key === 'ArrowRight') {
          e.preventDefault()
          const id = links[i].getAttribute('href')?.slice(1)
          const sec = id ? document.getElementById(id) : null
          if (!sec) return
          sec.scrollIntoView({
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
            block: 'start',
          })
          const heading = sec.querySelector<HTMLElement>('h2')
          if (heading) {
            heading.tabIndex = -1
            heading.focus({ preventScroll: true })
          }
        }
        return
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sections])

  return (
    <nav className="card section-nav" id="section-nav" aria-label="화면 내 이동" tabIndex={-1}>
      <div className="card__head">
        <h2 className="card__title">목차</h2>
      </div>
      <div className="card__body">
        <ul className="section-nav__list" ref={listRef}>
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
