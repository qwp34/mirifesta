/** OS 의 '움직임 줄이기' 설정 — JS 로 만드는 부드러운 스크롤도 이 설정을 따른다 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  )
}
