/* 전국 규모를 흉내 낸 합성 번들 — 실제 수집 전에 한계를 미리 때려본다 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const DATA = 'public/data'
const base = JSON.parse(readFileSync(join(DATA, 'bundle.json'), 'utf8'))
const srcCds = readdirSync(join(DATA, 'visitors')).filter(f => f.endsWith('.json')).map(f => f.replace('.json',''))
const srcSeries = srcCds.map(cd => JSON.parse(readFileSync(join(DATA,'visitors',cd+'.json'),'utf8')))

const OUT = 'public/data-scale'
mkdirSync(join(OUT,'visitors'), { recursive: true })

const TARGET_SIGNGU = 130
const TARGET_FEST = 200
let rnd = 42
const rand = () => (rnd = (rnd*1103515245+12345) & 0x7fffffff) / 0x7fffffff

// 시군구 130곳 — 실제 시계열을 배율만 바꿔 복제
const cds = []
for (let i = 0; i < TARGET_SIGNGU; i++) {
  const src = srcSeries[i % srcSeries.length]
  const cd = String(11000 + i * 7).padStart(5,'0')
  const scale = 0.3 + rand() * 2.5
  const series = { signguCd: cd, signguNm: `테스트시군구${i}`, daily: src.daily.map(r => ({
    d: r.d, outside: Math.round(r.outside*scale), local: Math.round(r.local*scale), foreign: Math.round(r.foreign*scale),
  })) }
  writeFileSync(join(OUT,'visitors',cd+'.json'), JSON.stringify(series))
  cds.push(cd)
}

// 축제 200건 — 날짜·이름·좌표를 흩뿌린다
const names = ['문화제','읍성축제','불꽃축제','커피축제','한복주간','야행','별미축제','가을페스타','유등축제','머드축제']
const festivals = []
const concentration = {}
for (let i = 0; i < TARGET_FEST; i++) {
  const cd = cds[i % cds.length]
  const m = 9 + (i % 3)
  const d = 1 + (i * 3) % 26
  const start = `2026${String(m).padStart(2,'0')}${String(d).padStart(2,'0')}`
  const span = 1 + (i % 9)
  const dt = new Date(Date.UTC(2026, m-1, d+span))
  const end = `${dt.getUTCFullYear()}${String(dt.getUTCMonth()+1).padStart(2,'0')}${String(dt.getUTCDate()).padStart(2,'0')}`
  festivals.push({
    id: `T${100000+i}`, title: `테스트 ${names[i%names.length]} ${i}`, start, end,
    addr: `테스트도 테스트시 ${i}로 ${i}`, lat: 33+rand()*5, lng: 126+rand()*3,
    regnCd: cd.slice(0,2), signguCd: cd, signguNm: `테스트시군구${i%TARGET_SIGNGU}`,
  })
  if (i % 3 === 0) concentration[cd] = base.concentration[Object.keys(base.concentration)[0]]
}

writeFileSync(join(OUT,'bundle.json'), JSON.stringify({
  generatedAt: new Date().toISOString(), source:'live',
  festivals, visitors:{}, splitVisitors:true, concentration,
}))
console.log(`축제 ${festivals.length}건 · 시군구 ${cds.length}곳 · 집중률 ${Object.keys(concentration).length}곳`)
