/**
 * 개발용 합성 데이터 생성기
 *
 * ⚠️ 제출 전에는 반드시 `npm run fetch:data` 로 실제 API 데이터를 받아 덮어쓸 것.
 *    공모전에서 인증키의 호출건수와 API 활용 내역을 검증하므로,
 *    이 합성 데이터만으로 제출하면 안 된다.
 *
 * 실행: node scripts/make-mock-data.mjs
 */
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = resolve(ROOT, 'public/data/bundle.json')

/* ── 안전장치 ──────────────────────────────────────────
   실제 API로 수집한 데이터를 합성 데이터로 덮어쓰면 다시 받는 데
   1,000회 넘는 호출이 필요하고, 일일 한도에 걸리면 그날은 복구가 불가능하다.
   이미 live 데이터가 있으면 멈춘다. */
if (existsSync(OUT) && !process.argv.includes('--force')) {
  try {
    const prev = JSON.parse(readFileSync(OUT, 'utf8'))
    if (prev.source === 'live') {
      console.error('✗ 실데이터(source: live)가 이미 있어 덮어쓰지 않았습니다.')
      console.error(`  축제 ${prev.festivals?.length ?? 0}건 / 시군구 ${Object.keys(prev.visitors ?? {}).length}곳`)
      console.error('  정말 합성 데이터로 바꾸려면: node scripts/make-mock-data.mjs --force')
      process.exit(1)
    }
  } catch { /* 파손된 파일이면 그냥 덮어쓴다 */ }
}

const TODAY = '20260919'

const REGIONS = [
  { signguCd: '48170', signguNm: '진주시', regnCd: '48', base: 38000, spot: '진주성' },
  { signguCd: '47170', signguNm: '안동시', regnCd: '47', base: 26000, spot: '안동하회마을' },
  { signguCd: '51150', signguNm: '강릉시', regnCd: '51', base: 41000, spot: '경포해변' },
  { signguCd: '44180', signguNm: '보령시', regnCd: '44', base: 22000, spot: '대천해수욕장' },
  { signguCd: '51130', signguNm: '원주시', regnCd: '51', base: 29000, spot: '간현관광지' },
]

const FESTIVALS = [
  { id: '2646657', title: '진주남강유등축제', signguCd: '48170', start: '20261001', end: '20261012',
    addr: '경상남도 진주시 남강로 626', lat: 35.1897, lng: 128.0805, uplift: 2.4 },
  { id: '2646712', title: '안동국제탈춤페스티벌', signguCd: '47170', start: '20260925', end: '20261004',
    addr: '경상북도 안동시 축제장길 200', lat: 36.5540, lng: 128.7294, uplift: 2.1 },
  { id: '2646803', title: '강릉커피축제', signguCd: '51150', start: '20261016', end: '20261019',
    addr: '강원특별자치도 강릉시 창해로 14', lat: 37.8016, lng: 128.9095, uplift: 1.7 },
  { id: '2646890', title: '보령해양머드박람회', signguCd: '44180', start: '20260926', end: '20261005',
    addr: '충청남도 보령시 머드로 123', lat: 36.3128, lng: 126.5107, uplift: 2.8 },
  { id: '2646944', title: '원주한지문화제', signguCd: '51130', start: '20261009', end: '20261012',
    addr: '강원특별자치도 원주시 한지공원길 1', lat: 37.3422, lng: 127.9202, uplift: 1.5 },
]

/* 결정적 난수 — 실행할 때마다 같은 데이터가 나오도록 */
let seed = 20260919
function rand() {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}

function toDate(ymd) {
  return new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)))
}
function toYmd(dt) {
  return `${dt.getUTCFullYear()}${String(dt.getUTCMonth() + 1).padStart(2, '0')}${String(dt.getUTCDate()).padStart(2, '0')}`
}
function addDays(ymd, n) {
  const dt = toDate(ymd)
  dt.setUTCDate(dt.getUTCDate() + n)
  return toYmd(dt)
}

const DOW_FACTOR = [1.35, 0.78, 0.74, 0.76, 0.85, 1.05, 1.47] // 일~토
const MONTH_FACTOR = [0, 0.82, 0.85, 0.95, 1.08, 1.12, 1.02, 1.18, 1.15, 1.1, 1.2, 0.95, 0.88]

function buildVisitors(region) {
  const daily = []
  // 3년치 일별 데이터
  const start = addDays(TODAY, -1095)
  for (let i = 0; i < 1095; i++) {
    const d = addDays(start, i)
    const dt = toDate(d)
    const dow = dt.getUTCDay()
    const m = dt.getUTCMonth() + 1
    const yearsFromStart = i / 365
    const trend = Math.pow(1.06, yearsFromStart) // 연 6% 성장

    let v = region.base * DOW_FACTOR[dow] * MONTH_FACTOR[m] * trend
    v *= 0.92 + rand() * 0.16 // 잡음

    // 과거 연도의 같은 축제 기간에 실제 증폭을 심어둔다 (uplift 추정이 동작하도록)
    for (const f of FESTIVALS) {
      if (f.signguCd !== region.signguCd) continue
      for (let back = 1; back <= 3; back++) {
        const y = +f.start.slice(0, 4) - back
        const from = `${y}${f.start.slice(4)}`
        const span = Math.round((toDate(f.end) - toDate(f.start)) / 86400000)
        const to = addDays(from, span)
        if (d >= from && d <= to) {
          const weekendBoost = dow === 0 || dow === 6 ? 1.35 : 0.92
          v *= 1 + (f.uplift - 1) * weekendBoost * (0.9 + rand() * 0.2)
        }
      }
    }

    daily.push({
      d,
      outside: Math.round(v),
      local: Math.round(v * (1.4 + rand() * 0.3)),
      foreign: Math.round(v * (0.02 + rand() * 0.03)),
    })
  }
  return { signguCd: region.signguCd, signguNm: region.signguNm, daily }
}

/**
 * 공사 집중률 모사 — 실제 API가 그렇듯 요일 패턴만 있고 축제 효과는 반영되지 않는,
 * 거의 평평한 30일 예측을 만든다. (이 평평함이 미리페스타의 차별점을 드러내는 지점)
 */
function buildConcentration(region) {
  const points = []
  for (let i = 0; i < 30; i++) {
    const d = addDays(TODAY, i)
    const dow = toDate(d).getUTCDay()
    const weekend = dow === 0 || dow === 6
    const rate = weekend ? 64.65 : 52.46 + rand() * 0.4
    points.push({ d, rate: Math.round(rate * 100) / 100 })
  }
  return { signguCd: region.signguCd, signguNm: region.signguNm, spot: region.spot, points }
}

const visitors = {}
const concentration = {}
for (const r of REGIONS) {
  visitors[r.signguCd] = buildVisitors(r)
  concentration[r.signguCd] = buildConcentration(r)
}

const festivals = FESTIVALS.map((f) => {
  const region = REGIONS.find((r) => r.signguCd === f.signguCd)
  return {
    id: f.id,
    title: f.title,
    start: f.start,
    end: f.end,
    addr: f.addr,
    lat: f.lat,
    lng: f.lng,
    regnCd: region.regnCd,
    signguCd: f.signguCd,
    signguNm: region.signguNm,
  }
})

const bundle = {
  generatedAt: new Date().toISOString(),
  source: 'mock',
  festivals,
  visitors,
  concentration,
}

mkdirSync(dirname(OUT), { recursive: true })
writeFileSync(OUT, JSON.stringify(bundle))
console.log(`✓ 합성 데이터 생성 완료 → ${OUT}`)
console.log(`  축제 ${festivals.length}건 / 시군구 ${REGIONS.length}곳 / 일별 방문자 ${REGIONS.length * 1095}행`)
console.log('\n⚠️  제출 전에 반드시 `npm run fetch:data` 로 실제 API 데이터를 받아 덮어쓰세요.')
