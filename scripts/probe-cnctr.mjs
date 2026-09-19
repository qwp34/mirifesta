/**
 * 관광지 집중률 API 진단 스크립트
 * 실행: node scripts/probe-cnctr.mjs
 *
 * 어떤 파라미터 조합에서 데이터가 나오는지 확인한다.
 */
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const p = resolve(ROOT, '.env')
if (existsSync(p)) {
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/i)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
  }
}
const KEY = process.env.TOUR_API_KEY
if (!KEY) { console.error('✗ TOUR_API_KEY 없음'); process.exit(1) }

const BASE = 'https://apis.data.go.kr/B551011/TatsCnctrRateService'

async function probe(label, op, params) {
  const url = new URL(`${BASE}/${op}`)
  const all = { serviceKey: KEY, MobileOS: 'ETC', MobileApp: 'mirifesta', _type: 'json', ...params }
  for (const [k, v] of Object.entries(all)) url.searchParams.set(k, String(v))
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } })
    const text = await res.text()
    if (text.trimStart().startsWith('<')) {
      const r = text.match(/<returnAuthMsg>(.*?)<\/returnAuthMsg>/)?.[1]
        ?? text.match(/<errMsg>(.*?)<\/errMsg>/)?.[1]
        ?? text.replace(/\s+/g, ' ').slice(0, 120)
      console.log(`  ✗ ${label}  →  XML: ${r}`)
      return
    }
    const j = JSON.parse(text)
    const h = j?.response?.header ?? {}
    const b = j?.response?.body ?? {}
    const items = b?.items?.item
    const arr = Array.isArray(items) ? items : items ? [items] : []
    if (h.resultCode !== '0000') {
      console.log(`  ✗ ${label}  →  ${h.resultCode} ${h.resultMsg}`)
      return
    }
    if (arr.length === 0) {
      console.log(`  · ${label}  →  정상응답이나 데이터 0건 (totalCount=${b.totalCount ?? '?'})`)
      return
    }
    const s = arr[0]
    console.log(`  ✓ ${label}  →  ${arr.length}건 / totalCount=${b.totalCount} / 예: ${s.signguNm ?? ''} ${s.tAtsNm ?? ''} ${s.baseYmd ?? ''} ${s.cnctrRate ?? ''}`)
  } catch (e) {
    console.log(`  ✗ ${label}  →  ${e.message}`)
  }
}

// bundle.json 에서 실제 대상 시군구를 읽어온다
let targets = []
try {
  const bundle = JSON.parse(readFileSync(resolve(ROOT, 'public/data/bundle.json'), 'utf8'))
  targets = Object.values(bundle.visitors).map((v) => ({ cd: v.signguCd, nm: v.signguNm }))
} catch { /* ignore */ }

console.log('\n■ A. 공식 문서 예제 그대로 (원주시) — 이게 되면 API 자체는 정상')
await probe('areaCd=51 signguCd=51130 numOfRows=30', 'tatsCnctrRateList', { areaCd: '51', signguCd: '51130', numOfRows: 30, pageNo: 1 })
await probe('위 + tAtsNm=간현관광지', 'tatsCnctrRateList', { areaCd: '51', signguCd: '51130', tAtsNm: '간현관광지', numOfRows: 30, pageNo: 1 })
await probe('문서 예제 오타 버전 tatsCnctrRatedList', 'tatsCnctrRatedList', { areaCd: '51', signguCd: '51130', numOfRows: 30, pageNo: 1 })

console.log('\n■ B. numOfRows 크기 영향 (원주시)')
await probe('numOfRows=500', 'tatsCnctrRateList', { areaCd: '51', signguCd: '51130', numOfRows: 500, pageNo: 1 })
await probe('numOfRows=100', 'tatsCnctrRateList', { areaCd: '51', signguCd: '51130', numOfRows: 100, pageNo: 1 })

console.log('\n■ C. 우리 대상 시군구 (법정동 코드 그대로, numOfRows=30)')
for (const t of targets) {
  await probe(`${t.nm}(${t.cd}) areaCd=${t.cd.slice(0, 2)}`, 'tatsCnctrRateList', {
    areaCd: t.cd.slice(0, 2), signguCd: t.cd, numOfRows: 30, pageNo: 1,
  })
}

console.log('\n■ D. TourAPI 구 지역코드 체계 시도 (강릉시)')
// TourAPI areaCode: 1서울 2인천 3대전 4대구 5광주 6부산 7울산 8세종 31경기 32강원 33충북 34충남 35경북 36경남 37전북 38전남 39제주
await probe('areaCd=32 signguCd=51150', 'tatsCnctrRateList', { areaCd: '32', signguCd: '51150', numOfRows: 30, pageNo: 1 })
await probe('areaCd=32 signguCd=1', 'tatsCnctrRateList', { areaCd: '32', signguCd: '1', numOfRows: 30, pageNo: 1 })
await probe('areaCd=51 signguCd=150', 'tatsCnctrRateList', { areaCd: '51', signguCd: '150', numOfRows: 30, pageNo: 1 })

console.log('\n■ E. 필수값만 (서울 종로)')
await probe('areaCd=11 signguCd=11110', 'tatsCnctrRateList', { areaCd: '11', signguCd: '11110', numOfRows: 30, pageNo: 1 })

console.log('\n끝. ✓ 가 하나라도 있으면 그 조합으로 맞추면 됩니다.\n')
