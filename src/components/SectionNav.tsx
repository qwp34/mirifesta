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

/** 지금 화면 상단에 걸려 있는 섹션 — 목차로 건너뛸 때 그 항목에 초점을 준다 */
function currentSectionId(ids: string[]): string | null {
  const line = 120
  let best: string | null = null
  for (const id of ids) {
    const el = document.getElementById(id)
    if (!el) continue
    if (el.getBoundingClientRect().top <= line) best = id
  }
  return best ?? ids[0] ?? null
}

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

  /* 키보드 길 —
       본문 어디서든 ← : 지금 보고 있는 섹션의 목차 항목으로 초점 이동
       목차에서 ↑↓   : 이웃 항목으로,  → 또는 Enter : 그 섹션으로 이동해 제목에 초점
     입력칸 안에서는 화살표가 커서 이동이므로 건드리지 않는다. */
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

      // 본문(지도 점처럼 좌우 화살표를 스스로 쓰는 요소는 제외)
      if (e.key === 'ArrowLeft' && !active.closest('.map__svg, [role="dialog"]')) {
        // 초점이 어느 섹션 안에 있으면 그 섹션, 아니면 화면 상단에 걸린 섹션
        const id =
          active.closest<HTMLElement>('section[id], [id]')?.id &&
          sections.some((s) => s.id === active.closest<HTMLElement>('section[id]')?.id)
            ? active.closest<HTMLElement>('section[id]')!.id
            : currentSectionId(sections.map((s) => s.id))
        const target = links.find((a) => a.getAttribute('href') === `#${id}`) ?? links[0]
        if (target) {
          e.preventDefault()
          target.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sections])

  return (
    <nav className="card section-nav" aria-label="화면 내 이동">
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
