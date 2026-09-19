/**
 * 한국관광공사 OpenAPI 실데이터 수집 배치
 *
 * 실행:
 *   1) .env.example 을 .env 로 복사하고 TOUR_API_KEY 에 디코딩키를 넣는다
 *   2) npm run fetch:data
 *
 * 옵션:
 *   --years=3      과거 방문자 데이터를 몇 년치 받을지 (기본 3)
 *   --ahead=60     오늘부터 며칠 뒤까지의 축제를 대상으로 할지 (기본 60)
 *   --limit=8      대상 축제 최대 개수 (기본 8)
 *
 * 이 스크립트는 공모전 제출 시 검증되는 "인증키별 호출건수"를 실제로 쌓는 역할도 한다.
 * 종료 시 API별 호출 횟수를 출력하므로 그대로 기록해 두면 된다.
 */
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = resolve(ROOT, 'public/data/bundle.json')

/* ── 설정 ─────────────────────────────────────────────── */

function loadEnv() {
  const p = resolve(ROOT, '.env')
  if (!existsSync(p)) return
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/i)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
loadEnv()

const KEY = process.env.TOUR_API_KEY
if (!KEY || KEY.includes('여기에')) {
  console.error('✗ TOUR_API_KEY 가 설정되지 않았습니다.')
  console.error('  .env.example 을 .env 로 복사하고 공공데이터포털 디코딩키를 넣어주세요.')
  process.exit(1)
}

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? Number(hit.split('=')[1]) : fallback
}
const YEARS = arg('years', 3)
const AHEAD = arg('ahead', 60)
const FESTIVAL_LIMIT = arg('limit', 8)

const KOR = 'https://apis.data.go.kr/B551011/KorService2'
const DATALAB = 'https://apis.data.go.kr/B551011/DataLabService'
const CNCTR = 'https://apis.data.go.kr/B551011/TatsCnctrRateService'

const COMMON = { serviceKey: KEY, MobileOS: 'ETC', MobileApp: 'mirifesta', _type: 'json' }

/* ── 호출 유틸 ─────────────────────────────────────────── */

const callCount = {}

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(base, op, params, { retries = 3 } = {}) {
  const url = new URL(`${base}/${op}`)
  for (const [k, v] of Object.entries({ ...COMMON, ...params })) {
    url.searchParams.set(k, String(v))
  }
  callCount[op] = (callCount[op] ?? 0) + 1

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } })
      const text = await res.text()

      // 인증 오류는 XML로 내려온다
      if (text.trimStart().startsWith('<')) {
        const reason = text.match(/<returnAuthMsg>(.*?)<\/returnAuthMsg>/)?.[1]
        if (reason) throw new Error(`인증/권한 오류: ${reason}`)
        throw new Error(`예상치 못한 XML 응답 (${op})`)
      }

      const json = JSON.parse(text)
      const header = json?.response?.header
      if (header?.resultCode && header.resultCode !== '0000') {
        if (header.resultCode === '03') return [] // 데이터 없음
        throw new Error(`${op} 오류 ${header.resultCode}: ${header.resultMsg}`)
      }

      const items = json?.response?.body?.items
      if (!items || items === '') return []
      const item = items.item
      return Array.isArray(item) ? item : item ? [item] : []
    } catch (err) {
      if (String(err.message).includes('인증/권한')) throw err
      if (attempt === retries) throw err
      await sleep(400 * (attempt + 1))
    }
  }
  return []
}

/** 동시 실행 수를 제한한 map */
async function pooled(items, size, fn) {
  const out = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++
      out[i] = await fn(items[i], i)
    }
  })
  await Promise.all(workers)
  return out
}

function progress(label, done, total) {
  const pct = Math.round((done / total) * 100)
  process.stdout.write(`\r  ${label} ${done}/${total} (${pct}%)   `)
  if (done === total) process.stdout.write('\n')
}

/* ── 1. 축제 목록 ──────────────────────────────────────── */

const TODAY = toYmd(new Date())

async function fetchFestivals() {
  console.log(`\n[1/3] 축제 정보 수집 (${TODAY} ~ ${addDays(TODAY, AHEAD)})`)
  const rows = await call(KOR, 'searchFestival2', {
    eventStartDate: TODAY,
    eventEndDate: addDays(TODAY, AHEAD),
    numOfRows: 300,
    pageNo: 1,
    arrange: 'C',
  })

  const festivals = rows
    .filter((r) => r.lDongRegnCd && r.lDongSignguCd && r.eventstartdate)
    .map((r) => ({
      id: String(r.contentid),
      title: String(r.title ?? '').trim(),
      start: String(r.eventstartdate),
      end: String(r.eventenddate ?? r.eventstartdate),
      addr: String(r.addr1 ?? '').trim(),
      lat: Number(r.mapy) || 0,
      lng: Number(r.mapx) || 0,
      regnCd: String(r.lDongRegnCd),
      signguCd: `${r.lDongRegnCd}${String(r.lDongSignguCd).padStart(3, '0')}`,
      signguNm: '',
      image: r.firstimage || undefined,
    }))
    // 기간이 긴 상설 행사보다 실제 축제를 우선
    .filter((f) => {
      const span = (toDate(f.end) - toDate(f.start)) / 86400000
      return span >= 1 && span <= 30
    })
    .slice(0, FESTIVAL_LIMIT)

  console.log(`  ✓ 축제 ${festivals.length}건`)
  return festivals
}

/* ── 2. 기초지자체 일별 방문자 수 ───────────────────────── */

async function fetchVisitors(signguCds) {
  const days = YEARS * 365
  console.log(`\n[2/3] 기초지자체 일별 방문자 수집 (${days}일치, 약 ${days}회 호출)`)
  console.log('  ※ 이 API는 지역 필터가 없어 날짜별로 전국을 받은 뒤 걸러냅니다.')

  const wanted = new Set(signguCds)
  const store = new Map() // signguCd -> Map(date -> {outside, local, foreign})
  for (const cd of wanted) store.set(cd, new Map())

  const dates = Array.from({ length: days }, (_, i) => addDays(TODAY, -(i + 1)))
  let done = 0

  await pooled(dates, 4, async (d) => {
    try {
      const rows = await call(DATALAB, 'locgoRegnVisitrDDList', {
        startYmd: d,
        endYmd: d,
        numOfRows: 1000,
        pageNo: 1,
      })
      for (const r of rows) {
        const cd = String(r.signguCode ?? '')
        if (!wanted.has(cd)) continue
        const bucket = store.get(cd)
        const cur = bucket.get(d) ?? { outside: 0, local: 0, foreign: 0, signguNm: r.signguNm }
        const n = Number(r.touNum) || 0
        if (String(r.touDivCd) === '1') cur.local += n
        else if (String(r.touDivCd) === '2') cur.outside += n
        else if (String(r.touDivCd) === '3') cur.foreign += n
        cur.signguNm = r.signguNm ?? cur.signguNm
        bucket.set(d, cur)
      }
    } catch (err) {
      console.warn(`\n  ! ${d} 수집 실패: ${err.message}`)
    }
    progress('일자', ++done, dates.length)
  })

  const visitors = {}
  for (const [cd, bucket] of store) {
    const daily = [...bucket.entries()]
      .map(([d, v]) => ({
        d,
        outside: Math.round(v.outside),
        local: Math.round(v.local),
        foreign: Math.round(v.foreign),
      }))
      .sort((a, b) => a.d.localeCompare(b.d))
    const signguNm = [...bucket.values()][0]?.signguNm ?? cd
    visitors[cd] = { signguCd: cd, signguNm, daily }
    console.log(`  ✓ ${signguNm}(${cd}) ${daily.length}일`)
  }
  return visitors
}

/* ── 3. 관광지 집중률 (공사 30일 예측) ──────────────────── */

/**
 * ⚠️ 오퍼레이션명은 `tatsCnctrRatedList` (d 포함).
 *    공식 문서의 "서비스 명세" 표에는 tatsCnctrRateList 로 적혀 있으나 그건 오타이고,
 *    같은 문서의 예제 URL(tatsCnctrRatedList)이 실제 동작하는 이름이다. 2026-09-19 확인.
 */
const CNCTR_OP = 'tatsCnctrRatedList'

/** 허용되는 numOfRows 가 문서에 없어 큰 값부터 시도한다 */
async function fetchCnctrRows(cd) {
  for (const numOfRows of [300, 100, 30]) {
    const rows = await call(CNCTR, CNCTR_OP, {
      areaCd: cd.slice(0, 2),
      signguCd: cd,
      numOfRows,
      pageNo: 1,
    })
    if (rows.length > 0) return rows
  }
  return []
}

async function fetchConcentration(signguCds) {
  console.log(`\n[3/3] 관광지 집중률(공사 30일 예측) 수집`)
  const concentration = {}

  for (const cd of signguCds) {
    try {
      const rows = await fetchCnctrRows(cd)
      if (rows.length === 0) {
        console.warn(`  · ${cd} 집중률 데이터 없음 (해당 시군구 미수록)`)
        continue
      }

      // 시군구 내 관광지들의 일자별 평균 집중률로 대표값을 만든다
      const byDate = new Map()
      for (const r of rows) {
        const d = String(r.baseYmd)
        const rate = Number(r.cnctrRate)
        if (!Number.isFinite(rate)) continue
        const cur = byDate.get(d) ?? { sum: 0, n: 0 }
        cur.sum += rate
        cur.n += 1
        byDate.set(d, cur)
      }
      const points = [...byDate.entries()]
        .map(([d, v]) => ({ d, rate: Math.round((v.sum / v.n) * 100) / 100 }))
        .sort((a, b) => a.d.localeCompare(b.d))

      concentration[cd] = {
        signguCd: cd,
        signguNm: rows[0].signguNm ?? cd,
        spot: rows[0].tAtsNm ?? '',
        points,
      }
      console.log(`  ✓ ${rows[0].signguNm ?? cd} ${points.length}일 (관광지 ${new Set(rows.map((r) => r.tAtsNm)).size}곳 평균)`)
    } catch (err) {
      console.warn(`  ! ${cd} 집중률 수집 실패: ${err.message}`)
    }
  }
  return concentration
}

/* ── 실행 ─────────────────────────────────────────────── */

const started = Date.now()

// --only=cnctr : 기존 bundle.json 의 축제·방문자를 그대로 두고 집중률만 다시 받는다
// (방문자 API 1,095회를 다시 쓰지 않기 위함)
const ONLY_CNCTR = process.argv.includes('--only=cnctr')

let festivals
let visitors

if (ONLY_CNCTR) {
  const prev = JSON.parse(readFileSync(OUT, 'utf8'))
  festivals = prev.festivals
  visitors = prev.visitors
  console.log(
    `\n기존 bundle.json 재사용 — 축제 ${festivals.length}건 / 시군구 ${Object.keys(visitors).length}곳`,
  )
  console.log('  ※ 축제·방문자 API는 호출하지 않습니다.')
} else {
  festivals = await fetchFestivals()
  if (festivals.length === 0) {
    console.error('✗ 대상 축제를 찾지 못했습니다. --ahead 값을 늘려보세요.')
    process.exit(1)
  }
  visitors = await fetchVisitors([...new Set(festivals.map((f) => f.signguCd))])
}

const concentration = await fetchConcentration(Object.keys(visitors))

// 방문자 데이터가 없는 축제는 예측이 불가능하므로 제외
const usable = ONLY_CNCTR
  ? festivals
  : festivals.filter((f) => (visitors[f.signguCd]?.daily.length ?? 0) > 100)
for (const f of usable) f.signguNm = visitors[f.signguCd]?.signguNm ?? f.signguNm

const bundle = {
  generatedAt: new Date().toISOString(),
  source: 'live',
  festivals: usable,
  visitors,
  concentration,
}

mkdirSync(dirname(OUT), { recursive: true })
writeFileSync(OUT, JSON.stringify(bundle))

const elapsed = Math.round((Date.now() - started) / 1000)
console.log(`\n✓ 수집 완료 → ${OUT}  (${elapsed}초)`)
console.log(`  축제 ${usable.length}건 / 시군구 ${Object.keys(visitors).length}곳`)
console.log('\n── API 호출 건수 (공모전 제출 시 기재) ──')
let total = 0
for (const [op, n] of Object.entries(callCount)) {
  console.log(`  ${op.padEnd(24)} ${n.toLocaleString('ko-KR')}회`)
  total += n
}
console.log(`  ${'합계'.padEnd(24)} ${total.toLocaleString('ko-KR')}회`)
