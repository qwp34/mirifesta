/**
 * 축제 목록에 띄울 요약값을 미리 계산한다.
 *
 * 왜 필요한가 —
 * 방문자 원자료를 시군구별 파일로 쪼갠 뒤로, 앱은 선택한 축제의 시군구만 받아온다.
 * 그런데 목록은 "어느 축제가 급한가"를 증폭 순으로 보여줘야 한다. 그러려면
 * 전 축제의 증폭 배수를 알아야 하는데, 그걸 알자고 전국 원자료를 다 받으면
 * 쪼갠 의미가 없다. 그래서 수집 시점에 한 번 계산해 번들에 박아 둔다.
 *
 * 사용: npx tsx scripts/summarize.ts
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DataBundle, FestivalSummary, VisitorSeries } from '../src/types'
import { buildForecast } from '../src/lib/forecast'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'public', 'data', 'bundle.json')
const VISITOR_DIR = join(ROOT, 'public', 'data', 'visitors')

if (!existsSync(OUT)) {
  console.error(`✗ ${OUT} 이 없습니다. 먼저 npm run fetch:data 를 실행하세요.`)
  process.exit(1)
}

const bundle: DataBundle = JSON.parse(readFileSync(OUT, 'utf8'))

/** 분할 저장이면 파일에서, 아니면 번들 안에서 읽는다 */
function loadSeries(cd: string): VisitorSeries | null {
  if (bundle.visitors?.[cd]) return bundle.visitors[cd]
  const path = join(VISITOR_DIR, `${cd}.json`)
  if (!existsSync(path)) return null
  return JSON.parse(readFileSync(path, 'utf8'))
}

const summary: Record<string, FestivalSummary> = {}
const cache = new Map<string, VisitorSeries | null>()
let skipped = 0

for (const f of bundle.festivals) {
  if (!cache.has(f.signguCd)) cache.set(f.signguCd, loadSeries(f.signguCd))
  const series = cache.get(f.signguCd)
  if (!series || series.daily.length < 100) {
    skipped++
    continue
  }
  const fc = buildForecast(f, series, bundle.concentration[f.signguCd])
  summary[f.id] = {
    upliftFactor: Number(fc.upliftFactor.toFixed(3)),
    upliftVisitors: fc.upliftVisitors,
    peakCongestion: fc.peak.congestion,
    peakLevel: fc.peak.level,
  }
}

bundle.summary = summary
writeFileSync(OUT, JSON.stringify(bundle))

const detected = Object.values(summary).filter((s) => s.upliftFactor >= 1.03).length
console.log(`\n요약 계산 완료 — ${Object.keys(summary).length}건`)
console.log(`  추가 유입 검출 ${detected}건 / 미검출 ${Object.keys(summary).length - detected}건`)
if (skipped) console.log(`  방문자 데이터 부족으로 제외 ${skipped}건`)

// 브리핑·트렌드를 어디에 쓸지 고르는 기준이 되므로 상위 목록을 같이 보여준다
const top = Object.entries(summary)
  .sort((a, b) => b[1].upliftVisitors - a[1].upliftVisitors)
  .slice(0, 12)
console.log('\n증폭 상위:')
for (const [id, s] of top) {
  const f = bundle.festivals.find((x) => x.id === id)
  console.log(
    `  ${(f?.title ?? id).padEnd(24)} ${s.upliftFactor.toFixed(2)}배 · 추가 ${s.upliftVisitors.toLocaleString('ko-KR')}명 · 혼잡 ${s.peakCongestion}%`,
  )
}
