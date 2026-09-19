/** YYYYMMDD 문자열 유틸 — Date 객체를 최소한으로만 쓴다 (타임존 사고 방지) */

export function toDate(ymd: string): Date {
  const y = Number(ymd.slice(0, 4))
  const m = Number(ymd.slice(4, 6))
  const d = Number(ymd.slice(6, 8))
  return new Date(Date.UTC(y, m - 1, d))
}

export function toYmd(date: Date): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

export function addDays(ymd: string, n: number): string {
  const dt = toDate(ymd)
  dt.setUTCDate(dt.getUTCDate() + n)
  return toYmd(dt)
}

/** 0=일요일 … 6=토요일 */
export function dayOfWeek(ymd: string): number {
  return toDate(ymd).getUTCDay()
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000)
}

export function rangeYmd(from: string, to: string): string[] {
  const out: string[] = []
  const n = daysBetween(from, to)
  for (let i = 0; i <= n; i++) out.push(addDays(from, i))
  return out
}

export function month(ymd: string): number {
  return Number(ymd.slice(4, 6))
}

export const DOW_LABEL = ['일', '월', '화', '수', '목', '금', '토'] as const

export function formatKorean(ymd: string): string {
  return `${Number(ymd.slice(4, 6))}월 ${Number(ymd.slice(6, 8))}일`
}

export function formatKoreanFull(ymd: string): string {
  return `${ymd.slice(0, 4)}.${ymd.slice(4, 6)}.${ymd.slice(6, 8)} (${DOW_LABEL[dayOfWeek(ymd)]})`
}

export function isWeekend(ymd: string): boolean {
  const w = dayOfWeek(ymd)
  return w === 0 || w === 6
}
