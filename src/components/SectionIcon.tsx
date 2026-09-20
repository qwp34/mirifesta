/**
 * 섹션 제목 앞 아이콘.
 *
 * 이모지가 아니라 회색 선 아이콘이다 — 이모지는 OS 마다 모양이 다르고 스크린리더가
 * "말하는 얼굴" 처럼 읽어 제목을 더럽힌다. 선 아이콘은 currentColor 라 테마·고대비 모드를 따라간다.
 * 장식이므로 aria-hidden. 뜻은 옆의 제목 글자가 전한다.
 */
export type SectionIconName =
  'brief' | 'forecast' | 'search' | 'congestion' | 'budget' | 'map' | 'accuracy' | 'sources'

const PATHS: Record<SectionIconName, JSX.Element> = {
  // 문서 + 말풍선 — 브리핑
  brief: (
    <>
      <path d="M5 3.5h8l3 3v10H5z" />
      <path d="M13 3.5v3h3" />
      <path d="M8 10h5M8 13h3" />
    </>
  ),
  // 사람 둘 — 방문객
  forecast: (
    <>
      <circle cx="8" cy="7" r="2.6" />
      <circle cx="14" cy="8" r="2.1" />
      <path d="M3.5 16.5c0-2.6 2-4.3 4.5-4.3s4.5 1.7 4.5 4.3" />
      <path d="M12.8 12.4c2.2 0 3.7 1.4 3.7 3.6" />
    </>
  ),
  // 돋보기 — 검색
  search: (
    <>
      <circle cx="9" cy="9" r="5" />
      <path d="M13 13l4 4" />
    </>
  ),
  // 사람 + 경고점 — 혼잡
  congestion: (
    <>
      <circle cx="10" cy="6.5" r="2.7" />
      <path d="M4.5 17c0-3 2.4-5 5.5-5s5.5 2 5.5 5" />
      <circle cx="15.5" cy="5" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  // 동전 묶음 — 예산
  budget: (
    <>
      <ellipse cx="10" cy="6" rx="6" ry="2.4" />
      <path d="M4 6v4c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4V6" />
      <path d="M4 10v4c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4v-4" />
    </>
  ),
  // 핀 — 지도
  map: (
    <>
      <path d="M10 17.5s-5-4.6-5-8.5a5 5 0 0 1 10 0c0 3.9-5 8.5-5 8.5z" />
      <circle cx="10" cy="9" r="1.8" />
    </>
  ),
  // 과녁 — 정확도
  accuracy: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <circle cx="10" cy="10" r="3.2" />
      <circle cx="10" cy="10" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  // 정보 — 산출 근거
  sources: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M10 9v4.5" />
      <circle cx="10" cy="6.6" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
}

export function SectionIcon({ name }: { name: SectionIconName }) {
  return (
    <span className="section-icon" aria-hidden="true">
      <svg
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {PATHS[name]}
      </svg>
    </span>
  )
}
