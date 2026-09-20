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
 *   --limit=8      대상 축제 최대 개수 (기본 8, 0 이면 제한 없음 — 전국 전부)
 *   --include=유등,남강  이름에 이 말이 들어간 축제를 무조건 포함 (쉼표로 여러 개)
 *   --incremental  기존 visitors/*.json 이 있으면 마지막 저장일 이후(+최근 7일 재수집)만 받아 이어 붙인다.
 *                  전체 3년치 1,095회 대신 10회 안팎으로 끝나므로 매일 돌릴 수 있다.
 *                  새로 생긴 시군구는 이 모드에서 채워지지 않는다 — 월 1회 전체 수집으로 보완한다.
 *
 * 저장 형식
 *   data/bundle.json            축제 목록·집중률·트렌드·브리핑 (방문자 원자료 제외)
 *   data/visitors/<코드>.json   시군구별 일별 방문자
 *   방문자 원자료는 시군구 1곳당 약 52KB 라, 전국을 한 파일에 담으면 첫 로딩이 5MB를 넘는다.
 *   목록에 필요한 요약값은 scripts/summarize.ts 가 따로 계산해 bundle.json 에 채운다.
 *
 * 이 스크립트는 공모전 제출 시 검증되는 "인증키별 호출건수"를 실제로 쌓는 역할도 한다.
 * 종료 시 API별 호출 횟수를 출력하므로 그대로 기록해 두면 된다.
 */
import { writeFileSync, mkdirSync, readFileSync, existsSync, readdirSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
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

/** 값을 문자열 그대로 꺼낸다 (--include=유등 같은 한글 인자용) */
const argStr = (name, fallback = '') => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(`--${name}=`.length) : fallback
}
/** 숫자 인자. 숫자가 아니면 기본값으로 돌린다 */
const arg = (name, fallback) => {
  const raw = argStr(name, null)
  if (raw == null) return fallback
  const n = Number(raw)
  return Number.isFinite(n) ? n : fallback
}
const YEARS = arg('years', 3)
const AHEAD = arg('ahead', 60)
const FESTIVAL_LIMIT = arg('limit', 8)
// 목록은 공사가 주는 순서대로 앞에서 잘라 쓴다. 그래서 담당자가 꼭 봐야 하는 축제가
// 뒤로 밀려 빠질 수 있다. --include 로 지정한 이름은 순서와 무관하게 먼저 챙긴다.
const INCREMENTAL = process.argv.includes('--incremental')
const INCLUDE = argStr('include', '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

const KOR = 'https://apis.data.go.kr/B551011/KorService2'
const DATALAB = 'https://apis.data.go.kr/B551011/DataLabService'
const CNCTR = 'https://apis.data.go.kr/B551011/TatsCnctrRateService'

const COMMON = { serviceKey: KEY, MobileOS: 'ETC', MobileApp: 'mirifesta', _type: 'json' }

/* ── 호출 유틸 ─────────────────────────────────────────── */

const callCount = {}
/** 일일 트래픽 한도를 넘으면 더 호출해봐야 소용없으므로 전체를 중단한다 */
let quotaExceeded = false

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
        if (reason) {
          if (reason.includes('LIMITED_NUMBER_OF_SERVICE_REQUESTS')) {
            quotaExceeded = true
            throw new Error('QUOTA: 일일 트래픽 한도 초과')
          }
          throw new Error(`인증/권한 오류: ${reason}`)
        }
        throw new Error(`예상치 못한 XML 응답 (${op})`)
      }

      const json = JSON.parse(text)
      const header = json?.response?.header
      if (header?.resultCode && header.resultCode !== '0000') {
        if (header.resultCode === '03') return [] // 데이터 없음
        if (header.resultCode === '22') {
          quotaExceeded = true
          throw new Error('QUOTA: 일일 트래픽 한도 초과')
        }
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

// 한국 API 이므로 한국 날짜로 센다. UTC 로 계산하면 자정 직후 하루가 밀린다.
const TODAY = toYmd(new Date(Date.now() + 9 * 3600 * 1000))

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
      // lDongSignguCd 가 이미 전체 코드(5자리)로 내려오는 행이 섞여 있다.
      // 그대로 이으면 3611036110 같은 10자리 코드가 만들어져 방문자 데이터와 영영 매칭되지 않는다.
      signguCd: (() => {
        const sig = String(r.lDongSignguCd ?? '')
        return sig.length >= 5 ? sig : `${r.lDongRegnCd}${sig.padStart(3, '0')}`
      })(),
      signguNm: '',
      image: r.firstimage || undefined,
    }))
    // 기간이 긴 상설 행사보다 실제 축제를 우선
    .filter((f) => {
      const span = (toDate(f.end) - toDate(f.start)) / 86400000
      return span >= 1 && span <= 30
    })
  // 지정한 이름을 먼저 세우고, 남는 자리를 원래 순서로 채운다
  // 코드가 5자리가 아니면 어떤 방문자 데이터와도 맞지 않는다 — 여기서 버린다
  const sane = festivals.filter((f) => /^\d{5}$/.test(f.signguCd))
  if (sane.length < festivals.length) {
    console.log(`  · 시군구 코드가 비정상이라 제외 ${festivals.length - sane.length}건`)
  }
  festivals.length = 0
  festivals.push(...sane)

  const pinned = INCLUDE.length
    ? festivals.filter((f) => INCLUDE.some((k) => f.title.includes(k)))
    : []
  const rest = festivals.filter((f) => !pinned.includes(f))
  const picked =
    FESTIVAL_LIMIT > 0
      ? [...pinned, ...rest].slice(0, Math.max(FESTIVAL_LIMIT, pinned.length))
      : [...pinned, ...rest]

  if (INCLUDE.length) {
    for (const k of INCLUDE) {
      const hit = pinned.filter((f) => f.title.includes(k))
      if (hit.length) {
        for (const f of hit) console.log(`  · 지정 포함 — ${f.title} (${f.start}~${f.end})`)
      } else {
        // 조용히 빠지면 왜 없는지 알 길이 없다. 원인을 좁혀서 알려준다.
        const anywhere = rows.filter((r) => String(r.title ?? '').includes(k))
        console.log(
          anywhere.length
            ? `  ! "${k}" — 목록에는 있으나 기간 필터(1~30일)에서 제외됨: ${anywhere
                .map((r) => `${r.title}(${r.eventstartdate}~${r.eventenddate})`)
                .join(', ')}`
            : `  ! "${k}" — ${TODAY}~${addDays(TODAY, AHEAD)} 조회 구간에 없음. --ahead 값을 늘려보세요.`,
        )
      }
    }
  }

  console.log(`  ✓ 축제 ${picked.length}건`)
  return picked
}

/* ── 2. 기초지자체 일별 방문자 수 ───────────────────────── */

/** 기존 시군구 파일을 읽는다 — 증분 수집의 출발점 */
function loadExistingVisitors() {
  const dir = join(dirname(OUT), 'visitors')
  const out = {}
  if (!existsSync(dir)) return out
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue
    try {
      const v = JSON.parse(readFileSync(join(dir, f), 'utf8'))
      if (v?.signguCd && Array.isArray(v.daily)) out[v.signguCd] = v
    } catch {
      /* 깨진 파일은 무시 — 전체 수집이 다시 채운다 */
    }
  }
  return out
}

async function fetchVisitors(signguCds, existing = {}) {
  const fullDays = YEARS * 365
  // 증분: 저장된 마지막 날짜에서 7일 앞으로 되돌아가 다시 받는다 (공표 후 며칠간 수치가 소폭 갱신된다)
  const lastStored = INCREMENTAL
    ? Object.values(existing)
        .map((v) => v.daily[v.daily.length - 1]?.d)
        .filter(Boolean)
        .sort()
        .pop()
    : null
  const days = fullDays
  if (lastStored) console.log(`\n[2/3] 기초지자체 일별 방문자 증분 수집 — 저장된 마지막 날짜 ${lastStored}`)
  else console.log(`\n[2/3] 기초지자체 일별 방문자 수집 (${days}일치, 약 ${days}회 호출)`)
  console.log('  ※ 이 API는 지역 필터가 없어 날짜별로 전국을 받은 뒤 걸러냅니다.')

  const wanted = new Set(signguCds)

  /* ── 사전 점검 ───────────────────────────────────────
     이 통계는 실시간이 아니다. 관광 빅데이터는 한 달 안팎 뒤에 공표되므로
     "어제"를 물으면 한도가 멀쩡해도 빈 응답이 온다.
     그래서 먼저 며칠을 더듬어 '공표된 가장 최근 날짜'를 찾고, 거기서부터 거슬러 올라간다.
     1,095회를 다 쓰고 나서 0일을 마주하는 일도, 없는 날을 묻느라 한도를 버리는 일도 막는다. */
  let frontier = null
  let probe = []
  const probeSteps = [20, 30, 40, 55, 70, 90, 120]
  for (const back of probeSteps) {
    const d = addDays(TODAY, -back)
    const rows = await call(DATALAB, 'locgoRegnVisitrDDList', {
      startYmd: d,
      endYmd: d,
      numOfRows: 2000,
      pageNo: 1,
    })
    if (rows.length > 0) {
      frontier = d
      probe = rows
      console.log(`  공표 최신일 탐색 — ${d} 에서 ${rows.length}행 확인 (오늘 기준 ${back}일 전)`)
      break
    }
    console.log(`  · ${d} 비어 있음 (공표 전)`)
  }

  if (!frontier) {
    console.error(`\n✗ 사전 점검 실패 — 최근 ${probeSteps[probeSteps.length - 1]}일 안에 공표된 날짜를 찾지 못했습니다.`)
    console.error('  1,095회를 낭비하지 않도록 여기서 중단합니다.')
    console.error('  원인 후보: 일일 트래픽 한도 소진, 또는 서비스 응답 이상.')
    console.error('  공공데이터포털에서 잔여 호출 수를 확인하고 자정(KST) 이후 다시 시도하세요.')
    process.exit(1)
  }

  const probeCodes = new Set(probe.map((r) => String(r.signguCode ?? '')))
  const matched = [...wanted].filter((cd) => probeCodes.has(cd))
  console.log(`  수집 구간 ${addDays(frontier, -(days - 1))} ~ ${frontier} · 시군구 ${probeCodes.size}곳 확인`)
  console.log(`  대상 ${wanted.size}곳 중 ${matched.length}곳 일치`)
  if (matched.length === 0) {
    console.error('\n✗ 응답에 우리가 찾는 시군구 코드가 하나도 없습니다. 코드 체계가 다릅니다.')
    console.error(`  응답 코드 예: ${[...probeCodes].slice(0, 5).join(', ')}`)
    console.error(`  우리 코드 예: ${[...wanted].slice(0, 5).join(', ')}`)
    process.exit(1)
  }
  if (matched.length < wanted.size) {
    const missing = [...wanted].filter((cd) => !probeCodes.has(cd))
    console.log(`  ! 응답에 없는 시군구 ${missing.length}곳: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ' …' : ''}`)
  }
  const store = new Map() // signguCd -> Map(date -> {outside, local, foreign})
  for (const cd of wanted) store.set(cd, new Map())

  // 공표되지 않은 최근 날짜를 묻는 것은 호출 낭비다. 공표 최신일에서 시작한다.
  let dates = Array.from({ length: days }, (_, i) => addDays(frontier, -i))
  if (lastStored) {
    const from = addDays(lastStored, -6)
    dates = dates.filter((d) => d >= from)
    console.log(`  증분 구간 ${from} ~ ${frontier} · ${dates.length}회 호출 (전체 수집 대비 ${fullDays}회 절약)`)
    if (dates.length === 0) console.log('  새로 공표된 날짜가 없습니다 — 방문자 API 를 호출하지 않습니다.')
  }
  let done = 0
  let failed = 0
  let totalRows = 0
  let emptyDates = 0

  await pooled(dates, 4, async (d) => {
    if (quotaExceeded) { done++; return }
    try {
      const rows = await call(DATALAB, 'locgoRegnVisitrDDList', {
        startYmd: d,
        endYmd: d,
        // 전국 229개 시군구 × 내국인/외지인/외국인 = 약 690행. 여유를 둔다.
        numOfRows: 2000,
        pageNo: 1,
      })
      totalRows += rows.length
      if (rows.length === 0) emptyDates++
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
      failed++
      // 진행률 줄에 묻히지 않도록 줄을 비우고 출력한다
      if (failed <= 3 || quotaExceeded) {
        process.stdout.write('\r' + ' '.repeat(40) + '\r')
        console.warn(`  ! ${d} 수집 실패: ${err.message}`)
      }
    }
    progress('일자', ++done, dates.length)
  })

  if (failed > 0) console.warn(`  ! 실패 ${failed}건 / 전체 ${dates.length}건`)
  if (emptyDates > 0) {
    console.warn(`  ! 응답이 빈 날짜 ${emptyDates}건 / 전체 ${dates.length}건`)
    if (emptyDates > dates.length * 0.5) {
      console.warn('    절반 이상이 비었습니다 — 수집 도중 일일 한도에 걸렸을 가능성이 높습니다.')
    }
  }
  console.log(`  누적 수신 ${totalRows.toLocaleString('ko-KR')}행`)
  if (quotaExceeded) {
    console.error('\n✗ 일일 트래픽 한도를 초과했습니다. 자정(KST) 이후 다시 시도하세요.')
    console.error('  기존 bundle.json 은 그대로 보존됩니다.')
  }

  const visitors = {}
  const keepFrom = addDays(frontier, -(fullDays - 1))
  for (const [cd, bucket] of store) {
    const fresh = new Map(
      [...bucket.entries()].map(([d, v]) => [
        d,
        { d, outside: Math.round(v.outside), local: Math.round(v.local), foreign: Math.round(v.foreign) },
      ]),
    )
    // 증분이면 기존 일자에 새 일자를 덮어 잇고, 3년 창 밖으로 밀려난 앞부분은 버린다
    const merged = new Map()
    if (lastStored) for (const r of existing[cd]?.daily ?? []) merged.set(r.d, r)
    for (const [d, r] of fresh) merged.set(d, r)
    const daily = [...merged.values()]
      .filter((r) => r.d >= keepFrom)
      .sort((a, b) => a.d.localeCompare(b.d))
    const signguNm = [...bucket.values()][0]?.signguNm ?? existing[cd]?.signguNm ?? cd
    visitors[cd] = { signguCd: cd, signguNm, daily }
    console.log(`  ✓ ${signguNm}(${cd}) ${daily.length}일${lastStored ? ` (+${fresh.size}일 갱신)` : ''}`)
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
  const existing = INCREMENTAL ? loadExistingVisitors() : {}
  if (INCREMENTAL && Object.keys(existing).length === 0)
    console.log('  ! --incremental 이지만 기존 방문자 파일이 없어 전체 수집으로 진행합니다.')
  visitors = await fetchVisitors([...new Set(festivals.map((f) => f.signguCd))], existing)
}

const concentration = await fetchConcentration(Object.keys(visitors))

// 방문자 데이터가 없는 축제는 예측이 불가능하므로 제외
const usable = ONLY_CNCTR
  ? festivals
  : festivals.filter((f) => (visitors[f.signguCd]?.daily.length ?? 0) > 100)
for (const f of usable) f.signguNm = visitors[f.signguCd]?.signguNm ?? f.signguNm

// 이 스크립트는 축제·방문자·집중률만 받는다. 검색 트렌드와 브리핑은 별도 스크립트가 만든다.
// 그대로 덮어쓰면 축제 하나 추가하려다 기존 7건의 트렌드·브리핑을 통째로 날린다.
// 축제 id(contentid)는 바뀌지 않으므로, 살아남은 축제의 것만 옮겨 담는다.
const keptIds = new Set(usable.map((f) => f.id))
let trends
let briefs
if (existsSync(OUT)) {
  try {
    const prev = JSON.parse(readFileSync(OUT, 'utf8'))
    const pick = (obj) =>
      obj && typeof obj === 'object'
        ? Object.fromEntries(Object.entries(obj).filter(([id]) => keptIds.has(id)))
        : undefined
    trends = pick(prev.trends)
    briefs = pick(prev.briefs)
    const kept = Object.keys(trends ?? {}).length + Object.keys(briefs ?? {}).length
    if (kept) console.log(`  기존 트렌드 ${Object.keys(trends ?? {}).length}건 · 브리핑 ${Object.keys(briefs ?? {}).length}건 유지`)
  } catch {
    // 이전 파일이 깨져 있어도 수집 자체는 계속한다
  }
}

const bundle = {
  generatedAt: new Date().toISOString(),
  source: 'live',
  festivals: usable,
  visitors,
  concentration,
  ...(trends && Object.keys(trends).length ? { trends } : {}),
  ...(briefs && Object.keys(briefs).length ? { briefs } : {}),
}

/* ── 안전장치 ──────────────────────────────────────────
   수집이 실패했을 때 멀쩡한 기존 데이터를 덮어쓰면 복구가 불가능해진다.
   쓸 만한 결과인지 먼저 확인하고, 쓰기 전에 백업을 남긴다. */
const usableSeries = Object.values(visitors).filter((v) => v.daily.length > 100).length
if (usable.length === 0 || usableSeries === 0) {
  console.error('\n✗ 수집 결과가 비어 있어 저장하지 않았습니다.')
  console.error(`  축제 ${usable.length}건 / 방문자 데이터가 충분한 시군구 ${usableSeries}곳`)
  console.error(`  기존 ${OUT} 은(는) 그대로 보존됩니다.`)
  if (quotaExceeded) console.error('  원인: 일일 트래픽 한도 초과. 자정(KST) 이후 재시도하세요.')
  process.exit(1)
}

/* 1,095회를 쓰다가 중간에 한도가 끊기는 경우.
   예전에는 전부 버렸지만, 600일치라도 모델을 돌리기에는 충분하다.
   구간이 짧아졌다는 사실만 분명히 알리고 저장한다 — 하루치 호출을 통째로 날리는 쪽이 더 나쁘다. */
const lengths = Object.values(visitors)
  .map((v) => v.daily.length)
  .sort((a, b) => a - b)
const medianLen = lengths[Math.floor(lengths.length / 2)] ?? 0
if (quotaExceeded || medianLen < YEARS * 365 * 0.9) {
  console.warn(`\n! 수집 구간이 목표보다 짧습니다 — 시군구 중앙값 ${medianLen}일 / 목표 ${YEARS * 365}일`)
  if (quotaExceeded) console.warn('  원인: 수집 도중 일일 트래픽 한도 초과.')
  if (medianLen < 400) {
    console.error('  400일 미만은 연간 추세를 배울 수 없어 저장하지 않습니다.')
    console.error(`  기존 ${OUT} 은(는) 그대로 보존됩니다. 자정(KST) 이후 다시 시도하세요.`)
    process.exit(1)
  }
  console.warn('  400일 이상이므로 저장은 진행합니다. 여유가 되면 내일 다시 받아 구간을 채우십시오.')
}

mkdirSync(dirname(OUT), { recursive: true })
if (existsSync(OUT)) {
  const backup = OUT.replace(/\.json$/, '.backup.json')
  writeFileSync(backup, readFileSync(OUT))
  console.log(`  이전 데이터 백업 → ${backup}`)
}

// 방문자 원자료는 시군구별 파일로 내보내고, 번들에는 목록·집중률만 남긴다.
const visitorDir = join(dirname(OUT), 'visitors')
mkdirSync(visitorDir, { recursive: true })
let bytes = 0
for (const [cd, series] of Object.entries(visitors)) {
  const json = JSON.stringify(series)
  bytes += json.length
  writeFileSync(join(visitorDir, `${cd}.json`), json)
}
bundle.visitors = {}
bundle.splitVisitors = true
writeFileSync(OUT, JSON.stringify(bundle))
console.log(
  `  방문자 분할 저장 → ${visitorDir} (${Object.keys(visitors).length}개 · ${(bytes / 1024 / 1024).toFixed(1)}MB)`,
)
console.log(`  목록 요약값은 아직 비어 있습니다 — npx tsx scripts/summarize.ts 를 이어서 실행하세요.`)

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
