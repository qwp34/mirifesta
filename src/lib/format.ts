/**
 * 숫자 표기 규칙.
 *
 * 화면 곳곳에서 같은 인원수가 다른 단위로 나오면 읽는 사람이 매번 자릿수를 세게 된다.
 * 축(Y축 눈금)과 툴팁은 "훑어보는" 층이므로 만 단위로 통일하고,
 * 피크 레이블·KPI·브리핑처럼 실제로 인용되는 수치만 원단위를 그대로 둔다.
 */

/** 168024 → "16.8만", 6800 → "6,800" (만 미만은 접지 않는다) */
export function manCount(n: number): string {
  if (Math.abs(n) < 10_000) return n.toLocaleString('ko-KR')
  const man = n / 10_000
  // 100만 미만은 소수 첫째 자리까지 남긴다.
  // 16.8만을 17만으로 반올림해 버리면 2천 명이 사라져 안전요원 6명이 증발한다.
  const digits = Math.abs(man) < 100 ? 1 : 0
  return `${man.toFixed(digits)}만`
}

/** 축 눈금용 — 0은 그냥 0, 나머지는 만 단위 */
export function manTick(n: number): string {
  if (n === 0) return '0'
  if (Math.abs(n) < 10_000) return n.toLocaleString('ko-KR')
  const man = n / 10_000
  return `${Number.isInteger(man) ? man : man.toFixed(1)}만`
}
