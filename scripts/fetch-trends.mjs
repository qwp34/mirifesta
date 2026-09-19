/**
 * 네이버 데이터랩 검색어 트렌드 수집
 *
 * 왜 필요한가:
 *   공사의 방문자 데이터는 시군구 단위라, 평상시 방문 규모가 큰 지역에서는
 *   중소규모 축제의 유입이 일별 변동폭에 묻혀 검출되지 않는다.
 *   반면 "강릉커피축제" 같은 축제명 검색량은 그 축제만의 고유 신호라 희석되지 않는다.
 *   방문 데이터로 잡히지 않는 관심도를 보완하는 선행 지표로 쓴다.
 *
 * 실행:
 *   1) https://developers.naver.com 에서 애플리케이션 등록 → 데이터랩(검색어 트렌드) 선택
 *   2) .env 에 키를 넣는다 (아래 둘 중 발급받은 쪽)
 *        NAVER_CLIENT_ID / NAVER_CLIENT_SECRET      ← 기존(openapi.naver.com) 키
 *        NAVER_API_KEY_ID / NAVER_API_KEY           ← 2026-07-31 이후 신규(NCP) 키
 *   3) npm run fetch:trends
 *
 * 기존 bundle.json 의 축제 목록을 읽어 trends 필드만 채워 넣는다.
 * 방문자·집중률 API는 건드리지 않는다.
 */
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

const LEGACY_ID = process.env.NAVER_CLIENT_ID
const LEGACY_SECRET = process.env.NAVER_CLIENT_SECRET
const NCP_ID = process.env.NAVER_API_KEY_ID
const NCP_KEY = process.env.NAVER_API_KEY

let ENDPOINT
let HEADERS

if (NCP_ID && NCP_KEY) {
  ENDPOINT = 'https://naverapihub.apigw.ntruss.com/search-trend/v1/search'
  HEADERS = { 'X-NCP-APIGW-API-KEY-ID': NCP_ID, 'X-NCP-APIGW-API-KEY': NCP_KEY }
  console.log('인증: 신규(NCP) 키')
} else if (LEGACY_ID && LEGACY_SECRET) {
  ENDPOINT = 'https://openapi.naver.com/v1/datalab/search'
  HEADERS = { 'X-Naver-Client-Id': LEGACY_ID, 'X-Naver-Client-Secret': LEGACY_SECRET }
  console.log('인증: 기존(openapi.naver.com) 키')
} else {
  console.error('✗ 네이버 API 키가 설정되지 않았습니다. .env 에 아래 중 하나를 넣어주세요.')
  console.error('    NAVER_CLIENT_ID / NAVER_CLIENT_SECRET      (기존 키)')
  console.error('    NAVER_API_KEY_ID / NAVER_API_KEY           (2026-07-31 이후 신규 키)')
  process.exit(1)
}

/* ── 날짜 유틸 ─────────────────────────────────────── */

const toDate = (ymd) =>
  new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)))
const toYmd = (dt) =>
  `${dt.getUTCFullYear()}${String(dt.getUTCMonth() + 1).padStart(2, '0')}${String(dt.getUTCDate()).padStart(2, '0')}`
const addDays = (ymd, n) => {
  const dt = toDate(ymd)
  dt.setUTCDate(dt.getUTCDate() + n)
  return toYmd(dt)
}
const dashed = (ymd) => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`
const undashed = (s) => s.replace(/-/g, '')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/* ── 수집 ─────────────────────────────────────────── */

const TODAY = toYmd(new Date())
/** 개막 며칠 전부터의 추이를 볼지 */
const LEAD_DAYS = 70

/** 축제명에서 검색 키워드 후보를 만든다 (그룹당 최대 20개, 여기선 3개면 충분) */
function keywordsFor(festival) {
  const title = festival.title.trim()
  const set = new Set([title, title.replace(/\s+/g, '')])
  const region = festival.signguNm?.replace(/(시|군|구)$/, '')
  if (region && !title.includes(region)) set.add(`${region} ${title}`)
  return [...set].slice(0, 5)
}

let calls = 0

async function fetchTrend(festival) {
  // 작년 축제 시즌부터 오늘까지를 한 번에 받아야 두 해가 같은 스케일에 놓인다.
  // (ratio 는 요청 구간 내 최대값을 100으로 둔 상대 지수라 요청이 다르면 비교 불가)
  const lastYearStart = `${Number(festival.start.slice(0, 4)) - 1}${festival.start.slice(4)}`
  const startDate = addDays(lastYearStart, -LEAD_DAYS)

  const body = {
    startDate: dashed(startDate),
    endDate: dashed(TODAY),
    timeUnit: 'date',
    keywordGroups: [{ groupName: festival.title, keywords: keywordsFor(festival) }],
  }

  calls++
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  const text = await res.text()
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} — ${text.slice(0, 160)}`)
  }

  const json = JSON.parse(text)
  const data = json?.results?.[0]?.data ?? []
  return {
    festivalId: festival.id,
    keyword: festival.title,
    keywords: body.keywordGroups[0].keywords,
    from: startDate,
    to: TODAY,
    points: data.map((p) => ({ d: undashed(p.period), ratio: Math.round(p.ratio * 100) / 100 })),
  }
}

/* ── 실행 ─────────────────────────────────────────── */

if (!existsSync(BUNDLE)) {
  console.error(`✗ ${BUNDLE} 이 없습니다. 먼저 npm run fetch:data 를 실행하세요.`)
  process.exit(1)
}

const bundle = JSON.parse(readFileSync(BUNDLE, 'utf8'))

if (bundle.source !== 'live') {
  console.warn('\n⚠️  현재 bundle.json 이 합성 데이터(source: mock)입니다.')
  console.warn('   가짜 축제명으로 검색 트렌드를 받게 되므로 호출만 낭비됩니다.')
  console.warn('   먼저 npm run fetch:data 로 실데이터를 받으세요.\n')
  process.exit(1)
}

/* 전국 축제를 다 담으면 검색 트렌드 호출도 그만큼 늘어난다.
   추가 유입이 검출되지 않은 축제는 화면에서 트렌드 패널의 쓸모가 작으므로 기본 대상에서 뺀다.
     --all           전부
     --only=유등,백제  이름으로 지정 */
const ALL = process.argv.includes('--all')
const ONLY = String(process.argv.find((a) => a.startsWith('--only='))?.slice(7) ?? '')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean)

const targets = bundle.festivals.filter((f) => {
  if (ONLY.length) return ONLY.some((k) => f.title.includes(k))
  if (ALL) return true
  const s = bundle.summary?.[f.id]
  return s == null || s.upliftFactor >= 1.03
})

console.log(
  `\n전체 ${bundle.festivals.length}건 중 대상 ${targets.length}건` +
    (ONLY.length ? ` (--only=${ONLY.join(',')})` : ALL ? ' (--all)' : ' — 추가 유입이 검출된 축제'),
)

const trends = {}
let failed = 0

for (const f of targets) {
  try {
    const t = await fetchTrend(f)
    if (t.points.length === 0) {
      console.log(`  · ${f.title} — 검색량 데이터 없음`)
      continue
    }
    trends[f.id] = t
    const peak = t.points.reduce((a, b) => (b.ratio > a.ratio ? b : a), t.points[0])
    console.log(
      `  ✓ ${f.title} — ${t.points.length}일 / 최고 관심도 ${peak.ratio} (${peak.d.slice(4, 6)}.${peak.d.slice(6, 8)})`,
    )
  } catch (err) {
    failed++
    console.warn(`  ! ${f.title} 실패: ${err.message}`)
  }
  await sleep(120) // RPS 여유
}

if (Object.keys(trends).length === 0) {
  console.error('\n✗ 수집된 트렌드가 없어 저장하지 않았습니다. 기존 데이터는 보존됩니다.')
  process.exit(1)
}

writeFileSync(BUNDLE.replace(/\.json$/, '.backup.json'), readFileSync(BUNDLE))
// --only 로 일부만 다시 받을 때 나머지를 날리지 않는다
bundle.trends = { ...(bundle.trends ?? {}), ...trends }
writeFileSync(BUNDLE, JSON.stringify(bundle))

console.log(`\n✓ 저장 완료 → ${BUNDLE}`)
console.log(`  트렌드 ${Object.keys(trends).length}건${failed ? ` / 실패 ${failed}건` : ''}`)
console.log('\n── API 호출 건수 (공모전 제출 시 기재) ──')
console.log(`  네이버 데이터랩 검색어 트렌드   ${calls}회`)
