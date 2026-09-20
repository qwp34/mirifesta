/**
 * 티맵 관광지 관심지점 일별 집계 API 탐색용 1회 호출.
 *
 * 발전계획 2단계의 근거를 만들기 위해, 어떤 필드가 어떤 단위로 내려오는지 한 번 확인한다.
 * 결과는 public/data/samples/tmap-sample.json 에 저장하고, 화면의 산출 근거에 인용한다.
 *
 *   npm run probe:tmap -- --signguCd=48170 --startYmd=20251001 --endYmd=20251010
 *   (op 가 다르면 --op=... 로 바꿔 다시 실행)
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const env = existsSync(`${ROOT}/.env`) ? readFileSync(`${ROOT}/.env`, 'utf8') : ''
const KEY = process.env.TOUR_API_KEY ?? env.match(/^TOUR_API_KEY=(.*)$/m)?.[1]?.trim()
if (!KEY) {
  console.error('TOUR_API_KEY 가 .env 에 없습니다.')
  process.exit(1)
}
const mask = (k) => `${k.slice(0, 4)}…${k.slice(-4)} (${k.length}자)`
console.log(`키: ${mask(KEY)}`)

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/)
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), '1']
  }),
)
const op = args.op ?? 'tmapTotalTarItsBroDDList'
const base = args.base ?? 'https://apis.data.go.kr/B551011/DataLabService'
const params = {
  serviceKey: KEY,
  MobileOS: 'ETC',
  MobileApp: 'mirifesta',
  _type: 'json',
  numOfRows: args.numOfRows ?? '20',
  pageNo: '1',
  ...(args.areaCd ? { areaCd: args.areaCd } : {}),
  ...(args.signguCd ? { signguCd: args.signguCd } : {}),
  ...(args.startYmd ? { startYmd: args.startYmd } : {}),
  ...(args.endYmd ? { endYmd: args.endYmd } : {}),
  ...(args.tAtsNm ? { tAtsNm: args.tAtsNm } : {}),
}
const url = new URL(`${base}/${op}`)
for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
console.log(
  `호출: ${base}/${op}?` +
    [...url.searchParams.keys()]
      .filter((k) => k !== 'serviceKey')
      .map((k) => `${k}=${url.searchParams.get(k)}`)
      .join('&'),
)

const res = await fetch(url, { headers: { Accept: 'application/json' } })
const text = await res.text()
console.log(`HTTP ${res.status}`)
if (text.trimStart().startsWith('<')) {
  console.log('XML 응답 (오류일 가능성):')
  console.log(text.slice(0, 800))
  process.exit(2)
}
let json
try {
  json = JSON.parse(text)
} catch {
  console.log('JSON 파싱 실패:', text.slice(0, 500))
  process.exit(2)
}
const header = json?.response?.header
const body = json?.response?.body
console.log('header:', JSON.stringify(header))
console.log('totalCount:', body?.totalCount, '| numOfRows:', body?.numOfRows)
const items = body?.items?.item ?? []
const rows = Array.isArray(items) ? items : [items]
console.log(`items: ${rows.length}건`)
if (rows.length) {
  console.log('필드:', Object.keys(rows[0]).join(', '))
  console.log('앞 3건:')
  for (const r of rows.slice(0, 3)) console.log('  ', JSON.stringify(r))
}
mkdirSync(`${ROOT}/public/data/samples`, { recursive: true })
const out = `${ROOT}/public/data/samples/tmap-sample.json`
writeFileSync(
  out,
  JSON.stringify(
    {
      fetchedAt: new Date().toISOString(),
      op,
      params: Object.fromEntries(Object.entries(params).filter(([k]) => k !== 'serviceKey')),
      header,
      totalCount: body?.totalCount ?? null,
      fields: rows[0] ? Object.keys(rows[0]) : [],
      sample: rows.slice(0, 10),
    },
    null,
    2,
  ),
)
console.log(`저장 → ${out}`)
