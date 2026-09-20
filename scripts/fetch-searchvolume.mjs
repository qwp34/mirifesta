/**
 * 네이버 검색광고 키워드도구 — 실제 월간 검색수 수집
 *
 * 왜 필요한가:
 *   데이터랩 검색어 트렌드는 "조회 기간 최고점 = 100" 인 상대 지수만 준다.
 *   실무자는 "지수 14"보다 "한 달에 몇 번 검색됐는가"를 원한다.
 *   검색광고 API 의 키워드도구(keywordstool)는 키워드별 최근 30일 PC·모바일 검색수를
 *   정수로 준다. 이 값으로 데이터랩 지수를 건수로 환산하는 계수를 만든다:
 *
 *     계수 = (검색광고 월간 검색수) ÷ (같은 30일간 데이터랩 지수 합)
 *     환산 검색수(날짜) = 지수(날짜) × 계수
 *
 *   계수는 축제(키워드)마다 따로 구한다. 임의의 배수를 곱하는 것이 아니라
 *   실제 관측된 30일 건수에 지수 곡선을 맞추는 것이다.
 *
 * 실행:
 *   1) 광고시스템(ads.naver.com) → 도구 → API 사용 관리 → 서비스 신청
 *   2) .env 에 세 줄:
 *        NAVER_AD_CUSTOMER_ID=   (광고 계정 번호, 주소창의 ad-accounts/뒤 숫자)
 *        NAVER_AD_API_KEY=       (액세스라이선스)
 *        NAVER_AD_SECRET=        (비밀키)
 *   3) npm run fetch:trends 가 먼저 돌아 있어야 한다 (지수 곡선이 있어야 계수를 구한다)
 *   4) npm run fetch:volume
 *
 * bundle.trends[id] 에 volume 필드만 채워 넣는다. 다른 데이터는 건드리지 않는다.
 */
import { createHmac } from 'node:crypto'
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BUNDLE = resolve(ROOT, 'public/data/bundle.json')

/* ── 환경변수 ──────────────────────────────────────── */
const envPath = resolve(ROOT, '.env')
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/i)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
  }
}
const CUSTOMER = process.env.NAVER_AD_CUSTOMER_ID
const API_KEY = process.env.NAVER_AD_API_KEY
const SECRET = process.env.NAVER_AD_SECRET
if (!CUSTOMER || !API_KEY || !SECRET) {
  console.error('✗ .env 에 NAVER_AD_CUSTOMER_ID / NAVER_AD_API_KEY / NAVER_AD_SECRET 이 필요합니다.')
  process.exit(1)
}

const BASE = 'https://api.searchad.naver.com'
const mask = (v) => (v.length <= 8 ? '****' : `${v.slice(0, 4)}…${v.slice(-4)} (${v.length}자)`)
console.log(`인증: CUSTOMER_ID=${CUSTOMER} / API_KEY=${mask(API_KEY)} / SECRET=${mask(SECRET)}`)
const ONLY = (process.argv.find((a) => a.startsWith('--only='))?.slice(7) ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

/* ── 서명 ──────────────────────────────────────────── */
function signedHeaders(method, uri) {
  const ts = String(Date.now())
  const sig = createHmac('sha256', SECRET).update(`${ts}.${method}.${uri}`).digest('base64')
  return {
    'X-Timestamp': ts,
    'X-API-KEY': API_KEY,
    'X-Customer': CUSTOMER,
    'X-Signature': sig,
    'Content-Type': 'application/json; charset=UTF-8',
  }
}

/** "< 10" 처럼 뭉개진 값은 null — 10 미만이라는 사실만 남긴다 */
function toCount(v) {
  if (typeof v === 'number') return v
  if (typeof v === 'string' && /^\s*<\s*10\s*$/.test(v)) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** 키워드도구는 공백을 지우고 대문자로 정규화한 키워드를 돌려준다 */
const norm = (s) => s.replace(/\s+/g, '').toUpperCase()

let calls = 0
async function monthlyCounts(keywords) {
  // hintKeywords 는 최대 5개. 우리 키워드 그룹은 3개 이내다.
  const uri = '/keywordstool'
  const qs = new URLSearchParams({
    hintKeywords: keywords.slice(0, 5).map(norm).join(','),
    showDetail: '1',
  })
  const res = await fetch(`${BASE}${uri}?${qs}`, { headers: signedHeaders('GET', uri) })
  calls++
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 120)}`)
  const body = await res.json()
  const wanted = new Set(keywords.map(norm))
  // 우리가 물은 키워드만 골라 PC+모바일을 합한다 (연관 키워드는 버린다)
  const out = {}
  for (const row of body.keywordList ?? []) {
    const k = norm(row.relKeyword ?? '')
    if (!wanted.has(k)) continue
    const pc = toCount(row.monthlyPcQcCnt)
    const mo = toCount(row.monthlyMobileQcCnt)
    out[k] = { pc, mobile: mo, total: pc == null || mo == null ? null : pc + mo }
  }
  return out
}

/* ── 본문 ──────────────────────────────────────────── */
const bundle = JSON.parse(readFileSync(BUNDLE, 'utf8'))
const trends = bundle.trends ?? {}
const ids = Object.keys(trends).filter((id) => {
  if (!ONLY.length) return true
  const title = bundle.festivals.find((f) => f.id === id)?.title ?? ''
  return ONLY.some((o) => title.includes(o))
})
if (ids.length === 0) {
  console.error('✗ 트렌드 데이터가 없습니다. npm run fetch:trends 를 먼저 실행하세요.')
  process.exit(1)
}
console.log(`대상 ${ids.length}건 (데이터랩 트렌드가 있는 축제)`)

const addDays = (ymd, n) => {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)))
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10).replace(/-/g, '')
}

let ok = 0
let thin = 0
let failed = 0
for (const id of ids) {
  const t = trends[id]
  const title = t.keyword
  try {
    const counts = await monthlyCounts(t.keywords ?? [title])
    const rows = Object.values(counts)
    // "< 10" 으로 뭉개진 변형(예: '종로 창경궁 야연')은 0으로 친다 — 최대 9건 과소집계.
    // 숫자로 나온 키워드가 하나도 없을 때만 환산 불가.
    const known = rows.filter((r) => r.total != null)
    const total = known.length ? known.reduce((a, r) => a + r.total, 0) : null
    const under10 = rows.length - known.length

    // 같은 30일의 데이터랩 지수 합 — 곡선의 끝 날짜에서 거꾸로 30일
    const last = t.points[t.points.length - 1]?.d
    const from = last ? addDays(last, -29) : null
    const window = last ? t.points.filter((p) => p.d >= from && p.d <= last) : []
    const indexSum = window.reduce((a, p) => a + p.ratio, 0)

    if (total == null || window.length < 20 || indexSum < 1) {
      thin++
      t.volume = {
        monthlyTotal: total, // null 이면 "10건 미만"으로 뭉개진 키워드가 있었다는 뜻
        perIndex: null,
        basis: { from, to: last, days: window.length },
        fetchedAt: new Date().toISOString(),
      }
      console.log(
        `  · ${title} — ${total == null ? '모든 키워드 월간 검색수 10건 미만(환산 불가)' : '지수 표본 부족'}`,
      )
    } else {
      ok++
      t.volume = {
        monthlyTotal: total,
        perIndex: total / indexSum,
        basis: { from, to: last, days: window.length },
        fetchedAt: new Date().toISOString(),
      }
      console.log(
        `  ✓ ${title} — 월간 ${total.toLocaleString('ko-KR')}건 / 지수 1점 ≈ ${(total / indexSum).toFixed(1)}건` +
          (under10 ? ` (변형 ${under10}개는 10건 미만, 0으로 합산)` : ''),
      )
    }
  } catch (err) {
    failed++
    console.warn(`  ! ${title} 실패: ${err.message}`)
    // 인증 실패는 키 문제라 57번 반복해 봐야 같다 — 바로 멈추고 점검 항목을 알린다
    if (/HTTP 40[13]/.test(err.message)) {
      console.error(`
✗ 인증 실패. 아래를 순서대로 확인하세요.
  1) CUSTOMER_ID — 광고시스템 → 도구 → API 사용 관리 화면에 적힌 "CUSTOMER_ID" 숫자.
     광고주센터 주소창의 ad-accounts/ 뒤 숫자와 다를 수 있습니다.
     (우측 상단 계정명 옆 "고객 번호" 또는 API 페이지의 CUSTOMER_ID 를 쓰세요)
  2) NAVER_AD_API_KEY = 액세스라이선스 (0100000000… 으로 시작, 100자 내외)
     NAVER_AD_SECRET  = 비밀키 (AQAAAAA… 으로 시작, 끝이 == 인 base64)
     둘이 바뀌어 들어가지 않았는지.
  3) 방금 발급했다면 1~2분 뒤 다시 시도.
  4) .env 값 앞뒤에 공백·따옴표가 없는지.`)
      process.exit(1)
    }
  }
  await new Promise((r) => setTimeout(r, 150))
}

if (ok + thin === 0) {
  console.error('\n✗ 받은 값이 없어 저장하지 않았습니다.')
  process.exit(1)
}

writeFileSync(BUNDLE.replace(/\.json$/, '.backup.json'), readFileSync(BUNDLE))
bundle.trends = trends
writeFileSync(BUNDLE, JSON.stringify(bundle))

console.log(`\n✓ 저장 완료 → ${BUNDLE}`)
console.log(`  환산 계수 확보 ${ok}건 / 10건 미만·표본 부족 ${thin}건${failed ? ` / 실패 ${failed}건` : ''}`)
console.log('\n── API 호출 건수 (공모전 제출 시 기재) ──')
console.log(`  네이버 검색광고 키워드도구   ${calls}회`)
