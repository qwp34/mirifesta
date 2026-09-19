/**
 * 언어모델 브리핑 사전 생성
 *
 * 왜 사전 생성인가:
 *   이 서비스는 정적 사이트다. 브라우저에서 LLM API를 직접 부르면 키가 노출되고,
 *   사용자가 화면을 열 때마다 호출 비용이 발생한다.
 *   수집 단계에서 축제별 브리핑을 한 번 만들어 bundle.json 에 넣어 두면
 *   키는 로컬에만 있고, 런타임 비용은 0이며, 화면은 즉시 뜬다.
 *
 * 실행:
 *   1) .env 에 아래 중 하나를 넣는다
 *        GEMINI_API_KEY=...     (https://aistudio.google.com — 무료 티어)
 *        OPENAI_API_KEY=...     (https://platform.openai.com — 선불 충전 필요)
 *   2) npm run gen:brief
 *
 * 수치는 모두 우리 예측 모델이 산출한 값이고, 모델은 그 수치를 문장으로 옮기기만 한다.
 * 새로운 숫자를 지어내지 못하도록 프롬프트에서 명시적으로 금지한다.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DataBundle, GeneratedBrief, VisitorSeries } from '../src/types'
import { buildForecast, UPLIFT_DETECTION_THRESHOLD } from '../src/lib/forecast'
import { buildReport, buildBrief } from '../src/lib/report'
import { formatKoreanFull } from '../src/lib/date'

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

const GEMINI_KEY = process.env.GEMINI_API_KEY
const OPENAI_KEY = process.env.OPENAI_API_KEY

if (!GEMINI_KEY && !OPENAI_KEY) {
  console.error('✗ LLM API 키가 없습니다. .env 에 아래 중 하나를 넣어주세요.')
  console.error('    GEMINI_API_KEY=...   (aistudio.google.com — 카드 없이 무료)')
  console.error('    OPENAI_API_KEY=...   (platform.openai.com — 선불 충전 필요)')
  process.exit(1)
}

/**
 * 구글은 구형 모델을 주기적으로 내린다. 버전을 박아두면 몇 달 뒤 404가 난다.
 * 그래서 별칭(`gemini-flash-latest`)을 먼저 쓰고, 그게 막히면 구체적인 버전으로 내려간다.
 */
const GEMINI_MODELS = [
  process.env.GEMINI_MODEL,
  // lite 를 먼저 둔다. 수치를 문장으로 옮기는 가벼운 작업이라 성능은 충분하고,
  // 수요가 몰리는 주력 모델보다 503(과부하)에 훨씬 덜 걸린다.
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
].filter(Boolean) as string[]

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const OPENAI_MODEL = process.env.OPENAI_MODEL ?? 'gpt-4o-mini'

let usedModel = ''
let calls = 0

/* ── 모델 호출 ─────────────────────────────────────── */

/** 한 번 성공한 모델은 기억해 두고 이후 호출에서 바로 쓴다 */
let resolvedModel: string | null = null

/** 503(과부하)·429(한도)는 잠시 뒤 풀리는 일시적 오류다. 기다렸다 다시 친다. */
const RETRY_DELAYS = [1_500, 4_000, 9_000]

async function callGemini(prompt: string): Promise<string> {
  const errors: string[] = []

  for (const model of resolvedModel ? [resolvedModel] : GEMINI_MODELS) {
    let transient = ''

    for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
      try {
        calls++
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_KEY}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.3, responseMimeType: 'application/json' },
            }),
          },
        )
        const text = await res.text()

        if (res.status === 503 || res.status === 429) {
          transient = `HTTP ${res.status} (과부하) — ${RETRY_DELAYS.length + 1}회 시도 모두 실패`
          if (attempt < RETRY_DELAYS.length) {
            process.stdout.write(`\r    ${model} 과부하, ${RETRY_DELAYS[attempt] / 1000}초 후 재시도…   `)
            await sleep(RETRY_DELAYS[attempt])
            continue
          }
          throw new Error(transient)
        }

        if (!res.ok) throw new Error(`HTTP ${res.status} — ${text.slice(0, 160)}`)

        const json = JSON.parse(text)
        const out = json?.candidates?.[0]?.content?.parts?.[0]?.text
        if (!out) throw new Error('빈 응답')

        process.stdout.write('\r' + ' '.repeat(60) + '\r')
        usedModel = model
        resolvedModel = model
        return out
      } catch (err) {
        const msg = (err as Error).message
        // 일시적 오류가 아니면 재시도해도 소용없으니 바로 다음 모델로
        if (!msg.includes('과부하')) {
          errors.push(`${model}: ${msg.replace(/\s+/g, ' ').slice(0, 110)}`)
          break
        }
        if (attempt >= RETRY_DELAYS.length) {
          errors.push(`${model}: ${msg}`)
          break
        }
      }
    }
  }

  process.stdout.write('\r' + ' '.repeat(60) + '\r')
  throw new Error(`모든 모델 실패\n      ${errors.join('\n      ')}`)
}

async function callOpenAI(prompt: string): Promise<string> {
  calls++
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OPENAI_KEY}`,
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      temperature: 0.3,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }],
    }),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`HTTP ${res.status} — ${text.slice(0, 200)}`)
  const json = JSON.parse(text)
  const out = json?.choices?.[0]?.message?.content
  if (!out) throw new Error('빈 응답')
  usedModel = OPENAI_MODEL
  return out
}

const complete = GEMINI_KEY ? callGemini : callOpenAI
console.log(`모델: ${GEMINI_KEY ? 'Google Gemini' : `OpenAI ${OPENAI_MODEL}`}`)

/* ── 프롬프트 ─────────────────────────────────────── */

function buildPrompt(facts: Record<string, unknown>): string {
  return `당신은 기초지자체 축제 담당 공무원을 돕는 분석가입니다.
아래 [분석 결과]는 방문 수요 예측 모델이 산출한 확정 수치입니다.
이 수치만 사용해 결재 문서에 그대로 옮길 수 있는 브리핑을 **개조식**으로 작성하세요.

지켜야 할 규칙:
1. [분석 결과]에 없는 숫자를 만들어내지 마십시오. 추정, 반올림, 외부 지식 추가 금지.
2. **개조식으로 씁니다.** "~합니다", "~입니다", "~하십시오" 같은 서술 종결어미를 쓰지 마십시오.
   명사형으로 끝내거나(필요, 권고, 초과, 배치) 짧은 구를 가운뎃점(·)으로 잇습니다.
3. 각 줄은 **60자 이내**. 수치와 핵심어만 남기고 연결어("그리고", "따라서", "~해")는 지웁니다.
4. 세 줄은 각각 다른 정보를 담습니다. 같은 사실을 반복하지 마십시오.
   - risk: 언제 얼마나 붐비는지
   - action: 인력·예산을 어떻게 나눌지 (구체적 숫자)
   - advice: 위 두 줄에 없는 추가 권고 하나
5. verdict는 **20자 이내**. 화면에 축제명이 이미 크게 표시되므로 **축제명을 넣지 마십시오.**
6. **그날_혼잡도_퍼센트와 수용한계_초과일수로 어조를 셋 중 하나로 정합니다.**
   혼잡도 100%는 이 지역이 과거에 실제로 감당해 본 최대 방문 규모입니다.

   (가) 초과일수 ≥ 1 또는 혼잡도 > 100 → **위험**
        초과 사실과 초과일수를 명시. advice 줄에서 분산 유도·사전 예약제·증원을 분명히 지시.

   (나) 초과일수 0 이면서 혼잡도 70~100 → **주의**
        "초과", "한계 초과"라고 쓰지 마십시오. 아직 넘지 않았습니다.
        대신 **한계에 얼마나 근접했는지**를 씁니다(예: "한계 97% 근접", "여유 3%p").
        advice 줄에는 동선 관리, 피크 시간대 인력 상향, 주차·셔틀 점검처럼
        **넘기 전에 해 둘 일**을 씁니다. "통상 운영 유지", "기본 인력만 배치" 금지.

   (다) 초과일수 0 이면서 혼잡도 < 70 → **정상**
        수용 범위 안이라는 사실을 그대로 적습니다.
        advice 줄에 **분산 유도·수요 분산을 권하지 마십시오.** 여유가 있는데 분산을 권하면
        집객만 줄어듭니다. 통상 운영 유지, 집객 홍보 유지 쪽으로 씁니다.

7. **advice 줄은 [분석 결과]의 관측된_리스크에 있는 항목을 우선 사용하십시오.**
   그 축제에만 있는 사실(외국인 비중, 주말 쏠림 배수, 검색 급증 시점 등)을 골라 씁니다.
   쓸 항목이 하나도 없을 때만 일반적인 운영 문장을 씁니다.
   축제마다 똑같은 문장이 나오면 브리핑이 아무 정보도 주지 않는 것입니다.

8. verdict도 그 축제만의 사실을 담습니다. 여러 축제에 그대로 갖다 붙일 수 있는
   "통상 운영 가능" 같은 문구 하나로 끝내지 마십시오.

좋은 예시 — 한계를 넘는 축제:
{"verdict":"10/3 수용한계 초과 · 분산 대책 필요","lines":[
{"kind":"risk","text":"10/3(토) 168,024명 · 혼잡도 111% · 기간 중 1일 한계 초과"},
{"kind":"action","text":"안전요원 피크일 207명 / 한산일 70명 차등 · 예산 36%(1.1억) 안전관리"},
{"kind":"advice","text":"주말 쏠림 1.9배 · 평일 한정 프로그램으로 분산 유도"}]}

좋은 예시 — 한계에 근접한 축제 (초과일수 0 · 혼잡도 97%):
{"verdict":"10/3 한계 97% 근접 · 동선 관리 필요","lines":[
{"kind":"risk","text":"10/3(토) 141,836명 · 혼잡도 97% · 한계까지 여유 3%p"},
{"kind":"action","text":"안전요원 피크일 95명 / 한산일 84명 · 예산 42% 안전관리"},
{"kind":"advice","text":"주말 쏠림 1.4배 · 피크 시간대 우회 동선 및 주차 연계 셔틀 점검"}]}

좋은 예시 — 수용 범위 안인 축제 (초과일수 0 · 혼잡도 67%):
{"verdict":"혼잡도 67% · 집객 여력 있음","lines":[
{"kind":"risk","text":"10/24(토) 143,052명 최대 · 혼잡도 67% · 한계 초과일 없음"},
{"kind":"action","text":"안전요원 피크일 7명 / 한산일 4명 · 예산 32% 안전관리"},
{"kind":"advice","text":"외국인 비중 3.1% · 다국어 안내판 및 통역 자원봉사 배치"}]}

나쁜 예시 (서술형·축제명 반복 — 금지):
{"verdict":"백제문화제 피크일 수용한계 초과 대응","lines":[
{"kind":"risk","text":"10월 3일 예상 방문객은 168,024명으로 혼잡도 111퍼센트를 기록해 과거 최대 수용 실적을 초과합니다."}]}

[분석 결과]
${JSON.stringify(facts, null, 2)}

다음 JSON 형식으로만 응답하십시오:
{"verdict":"...","lines":[{"kind":"risk","text":"..."},{"kind":"action","text":"..."},{"kind":"advice","text":"..."}]}`
}

/* ── 실행 ─────────────────────────────────────────── */

if (!existsSync(BUNDLE)) {
  console.error(`✗ ${BUNDLE} 이 없습니다. 먼저 npm run fetch:data 를 실행하세요.`)
  process.exit(1)
}

const bundle: DataBundle = JSON.parse(readFileSync(BUNDLE, 'utf8'))

/** 방문자 원자료는 시군구별 파일로 분할되어 있다(구형 번들은 안에 들어 있다) */
const VISITOR_DIR = join(dirname(BUNDLE), 'visitors')
const seriesCache = new Map<string, VisitorSeries | null>()
function loadSeries(cd: string): VisitorSeries | null {
  if (seriesCache.has(cd)) return seriesCache.get(cd) ?? null
  let v: VisitorSeries | null = bundle.visitors?.[cd] ?? null
  if (!v) {
    const path = join(VISITOR_DIR, `${cd}.json`)
    v = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
  }
  seriesCache.set(cd, v)
  return v
}
if (bundle.source !== 'live') {
  console.error('✗ 합성 데이터에는 브리핑을 생성하지 않습니다. 먼저 실데이터를 받으세요.')
  process.exit(1)
}

const DEFAULT_BUDGET = 300_000_000
const briefs: Record<string, GeneratedBrief> = {}
let failed = 0

console.log(`\n대상 축제 ${bundle.festivals.length}건`)

/**
 * 전국 축제를 다 담으면 브리핑 대상도 그만큼 늘어난다.
 * 그런데 추가 유입이 검출되지 않은 축제는 쓸 내용 자체가 "미확인"뿐이라
 * 언어모델을 부를 값어치가 없다. 규칙 기반 문장이 화면에서 대신 받아 준다.
 *   --all          검출 여부와 무관하게 전부 생성
 *   --only=유등,백제 이름에 이 말이 들어간 축제만 (검출 여부 무시)
 */
const ALL = process.argv.includes('--all')
const ONLY = String(
  process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length) ?? '',
)
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean)

const targets = bundle.festivals.filter((f) => {
  if (ONLY.length) return ONLY.some((k) => f.title.includes(k))
  if (ALL) return true
  const s = bundle.summary?.[f.id]
  // summary 가 없으면(구형 번들) 예전처럼 전부 대상으로 둔다
  return s == null || s.upliftFactor >= UPLIFT_DETECTION_THRESHOLD
})

console.log(
  `\n전체 ${bundle.festivals.length}건 중 대상 ${targets.length}건` +
    (ONLY.length ? ` (--only=${ONLY.join(',')})` : ALL ? ' (--all)' : ' — 추가 유입이 검출된 축제'),
)

for (const f of targets) {
  const series = loadSeries(f.signguCd)
  if (!series || series.daily.length < 100) {
    console.log(`  · ${f.title} — 방문자 데이터 부족, 건너뜀`)
    continue
  }

  const forecast = buildForecast(f, series, bundle.concentration[f.signguCd])
  const report = buildReport(forecast, series, DEFAULT_BUDGET)
  const fallback = buildBrief(forecast, report)

  const facts = {
    축제명: f.title,
    개최지: f.signguNm,
    개최기간: `${formatKoreanFull(f.start)} ~ ${formatKoreanFull(f.end)}`,
    예상_추가_방문객: forecast.upliftVisitors,
    평소_대비_배수: Number(forecast.upliftFactor.toFixed(2)),
    가장_붐비는_날: formatKoreanFull(forecast.peak.d),
    그날_예상_방문객: forecast.peak.predicted,
    그날_혼잡도_퍼센트: forecast.peak.congestion,
    과거_최대_수용_실적: forecast.capacity,
    수용한계_초과일수: report.staffDays.filter((s) => s.level === 'critical').length,
    피크일_안전요원: report.staffPeak,
    최소일_안전요원: Math.min(...report.staffDays.map((s) => s.staff)),
    예산_배분: report.budgetLines.map((b) => ({
      항목: b.item,
      비율퍼센트: Math.round(b.ratio * 100),
    })),
    관측된_리스크: report.advisories.map((a) => `${a.title}: ${a.body}`),
  }

  try {
    const raw = await complete(buildPrompt(facts))
    const parsed = JSON.parse(raw.trim().replace(/^```json\s*|\s*```$/g, ''))
    if (!parsed.verdict || !Array.isArray(parsed.lines) || parsed.lines.length !== 3) {
      throw new Error('형식이 맞지 않음')
    }
    briefs[f.id] = {
      verdict: String(parsed.verdict),
      lines: parsed.lines.map((l: { kind: string; text: string }) => ({
        kind: (['risk', 'action', 'advice'].includes(l.kind) ? l.kind : 'advice') as
          | 'risk'
          | 'action'
          | 'advice',
        text: String(l.text),
      })),
      model: usedModel,
      generatedAt: new Date().toISOString(),
    }
    console.log(`  ✓ ${f.title} — ${parsed.verdict}`)
  } catch (err) {
    failed++
    console.warn(`  ! ${f.title} 실패: ${(err as Error).message} — 규칙 기반 문장을 유지합니다`)
    void fallback
  }
}

if (Object.keys(briefs).length === 0) {
  console.error('\n✗ 생성된 브리핑이 없어 저장하지 않았습니다. 기존 데이터는 보존됩니다.')
  process.exit(1)
}

writeFileSync(BUNDLE.replace(/\.json$/, '.backup.json'), readFileSync(BUNDLE))
// 일부만 다시 만드는 경우(--only)에 나머지를 날리지 않는다.
// 대상에서 빠진 축제의 브리핑은 그대로 두고, 새로 만든 것만 덮어쓴다.
bundle.briefs = { ...(bundle.briefs ?? {}), ...briefs }
writeFileSync(BUNDLE, JSON.stringify(bundle))

console.log(`\n✓ 저장 완료 → ${BUNDLE}`)
console.log(`  브리핑 ${Object.keys(briefs).length}건${failed ? ` / 실패 ${failed}건` : ''} · 모델 ${usedModel}`)
console.log(`\n── API 호출 건수 (공모전 제출 시 기재) ──`)
console.log(`  ${usedModel}   ${calls}회`)
