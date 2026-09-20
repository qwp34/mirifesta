import { useEffect } from 'react'
import { prefersReducedMotion } from './motion'

/**
 * 스크롤로 들어오는 카드를 살짝 밀어 올리며 나타나게 한다.
 *
 * 한 번 보인 카드는 다시 숨기지 않는다(스크롤을 올릴 때 요소가 사라지면 읽던 곳을 놓친다).
 * 움직임 줄이기 설정이면 아무것도 하지 않는다 — 카드는 처음부터 제자리에 있다.
 * 인쇄에서는 CSS 가 상태와 무관하게 전부 보이게 한다.
 */
export function useReveal(deps: unknown[] = []) {
  useEffect(() => {
    if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') return
    const els = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'))
    if (els.length === 0) return
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.setAttribute('data-reveal', 'in')
            io.unobserve(e.target)
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.05 },
    )
    for (const el of els) {
      if (el.getAttribute('data-reveal') === 'in') continue
      io.observe(el)
    }
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}
