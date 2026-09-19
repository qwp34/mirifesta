import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { buildForecast } from '../src/lib/forecast'
import { buildReport } from '../src/lib/report'
import type { DataBundle, VisitorSeries } from '../src/types'

const DIR = new URL('../public/data-scale', import.meta.url).pathname
const b: DataBundle = JSON.parse(readFileSync(join(DIR,'bundle.json'),'utf8'))
const cache = new Map<string, VisitorSeries>()
const load = (cd:string) => {
  if (!cache.has(cd)) cache.set(cd, JSON.parse(readFileSync(join(DIR,'visitors',cd+'.json'),'utf8')))
  return cache.get(cd)!
}

// 1) summarize 상당 — 전 축제 예측 1회씩
let t = Date.now()
let ok = 0
for (const f of b.festivals) {
  const s = load(f.signguCd)
  const fc = buildForecast(f, s, b.concentration[f.signguCd])
  buildReport(fc, s, 300_000_000, 3)
  ok++
}
const total = Date.now() - t
console.log(`summarize 상당: ${b.festivals.length}건 ${total}ms (건당 ${(total/b.festivals.length).toFixed(1)}ms)`)

// 2) 단일 축제 — 브라우저에서 축제 하나 고를 때 드는 시간
const f0 = b.festivals[0], s0 = load(f0.signguCd)
const runs:number[] = []
for (let i=0;i<20;i++){ const t0=performance.now(); buildForecast(f0, s0, undefined); runs.push(performance.now()-t0) }
runs.sort((a,b)=>a-b)
console.log(`단일 예측: 중앙값 ${runs[10].toFixed(1)}ms / 최악 ${runs[19].toFixed(1)}ms`)

// 3) 메모리 — 시군구를 계속 캐시하면?
const mb = (n:number)=> (n/1024/1024).toFixed(1)+'MB'
console.log(`130곳 전부 캐시했을 때 힙: ${mb(process.memoryUsage().heapUsed)}`)
