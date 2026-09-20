import { useEffect, useMemo, useRef, useState } from "react";
import type { Festival, FestivalSummary } from "../types";
import { formatKorean } from "../lib/date";
import { UPLIFT_DETECTION_THRESHOLD } from "../lib/forecast";
import { formatKm, haversineKm, locate, type GeoFailure, type LatLng } from "../lib/geo";

type SortMode = "uplift" | "distance";

const GEO_FAIL_MESSAGE: Record<GeoFailure, string> = {
  denied: "위치 권한이 거부되어 추가 방문객 순으로 유지합니다.",
  unavailable: "현재 위치를 확인할 수 없어 추가 방문객 순으로 유지합니다.",
  timeout: "위치 확인이 오래 걸려 추가 방문객 순으로 유지합니다.",
  unsupported: "이 브라우저에서는 위치 정렬을 쓸 수 없습니다.",
};

interface Props {
  festivals: Festival[];
  /**
   * 축제별 사전 계산 요약.
   * 원자료는 선택한 시군구만 받아오므로, 목록 정렬·표시는 이 값에 의존한다.
   */
  summary: Record<string, FestivalSummary>;
  selectedId: string;
  onSelect: (id: string) => void;
  /** 접속 위치. 첫 화면에서 App 이 한 번 물어 넘겨준다. 없으면 버튼을 눌렀을 때 다시 묻는다. */
  origin: LatLng | null;
  onOriginChange: (at: LatLng) => void;
}

/**
 * 담당 축제 선택기.
 *
 * 실무자는 자기 지자체의 축제 하나를 붙들고 일한다. 전국 목록이 늘 펼쳐져 있을 이유가 없어서
 * 평소에는 선택한 축제만 보여주고, 바꿀 때만 펼친다. 펼치면 내 주변 순(위치 모르면 증폭 순)으로 정렬된
 * 전체 목록이 그대로 나오므로 "어느 축제가 급한가"를 비교하는 용도로도 여전히 쓸 수 있다.
 */
export function FestivalPicker({
  festivals,
  summary,
  selectedId,
  onSelect,
  origin,
  onOriginChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  // 기본은 내 주변 순. 위치를 모르면(거부·미지원·아직 응답 전) 추가 방문객 순으로 보여 준다.
  const [sortMode, setSortMode] = useState<SortMode>("distance");
  const effectiveMode: SortMode = sortMode === "distance" && origin ? "distance" : "uplift";
  const [locating, setLocating] = useState(false);
  const [geoMessage, setGeoMessage] = useState("");

  async function sortByDistance() {
    setSortMode("distance");
    if (origin) return;
    setLocating(true);
    setGeoMessage("");
    const result = await locate();
    setLocating(false);
    if (result.ok) {
      onOriginChange(result.at);
    } else {
      // 실패하면 정렬 상태를 건드리지 않는다 — 기본 순서가 그대로 남는다
      setGeoMessage(GEO_FAIL_MESSAGE[result.why]);
    }
  }

  // summary 자체가 비어 있으면 '데이터가 없는 것'이 아니라 '아직 계산하지 않은 것'이다.
  // 둘을 같은 문구로 말하면, 요약 단계를 빠뜨린 담당자가 데이터를 의심하게 된다.
  const summaryReady = Object.keys(summary).length > 0;
  const selected = festivals.find((f) => f.id === selectedId);
  const selectedForecast = selectedId ? summary[selectedId] : undefined;

  const filtered = useMemo(() => {
    const q = query.trim();
    const base = q
      ? festivals.filter(
          (f) =>
            f.title.includes(q) || f.signguNm.includes(q) || f.addr.includes(q),
        )
      : festivals;
    if (effectiveMode === "distance" && origin) {
      // 좌표가 없는 축제는 맨 뒤로
      const dist = (f: Festival) =>
        Number.isFinite(f.lat) && Number.isFinite(f.lng)
          ? haversineKm(origin, f)
          : Number.POSITIVE_INFINITY;
      return [...base].sort((a, b) => dist(a) - dist(b));
    }
    return [...base].sort(
      (a, b) =>
        (summary[b.id]?.upliftVisitors ?? -1) -
        (summary[a.id]?.upliftVisitors ?? -1),
    );
  }, [festivals, query, summary, effectiveMode, origin]);

  function distanceOf(f: Festival): string {
    if (effectiveMode !== "distance" || !origin) return "";
    if (!Number.isFinite(f.lat) || !Number.isFinite(f.lng)) return "좌표 없음";
    return formatKm(haversineKm(origin, f));
  }

  // 펼치면 바로 검색할 수 있게 포커스를 옮긴다
  useEffect(() => {
    if (open) searchRef.current?.focus();
    else setQuery("");
  }, [open]);

  function pick(id: string) {
    onSelect(id);
    setOpen(false);
  }

  function summaryOf(id: string): string {
    if (!summaryReady) return "";
    const s = summary[id];
    if (!s) return "방문자 데이터 부족";
    return s.upliftFactor >= UPLIFT_DETECTION_THRESHOLD
      ? `평소 대비 ${s.upliftFactor.toFixed(2)}배 · 추가 ${s.upliftVisitors.toLocaleString("ko-KR")}명`
      : "추가 유입 미확인";
  }

  return (
    <section
      className="card picker"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <div className="card__body">
        <p className="picker__eyebrow">담당 축제</p>

        <button
          type="button"
          className="picker__current"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="festival-list"
          /* 목록을 펼치면 이 막대는 '닫기' 역할만 남는다.
             아래 목록 첫 줄에 같은 축제가 다시 나오므로, 요약을 겹쳐 보이게 두지 않는다. */
          aria-label={open ? '축제 목록 닫기' : '담당 축제 변경'}
        >
          <span className="picker__current-main">
            <span className="picker__current-name">
              {selected?.title ?? "축제를 선택하세요"}
            </span>
            {selected && !open && (
              <span className="picker__meta">
                {selected.signguNm} · {formatKorean(selected.start)}~
                {formatKorean(selected.end)}
              </span>
            )}
            {selectedId && !open && summaryOf(selectedId) !== "" && (
              <span
                className={`picker__uplift${
                  selectedForecast &&
                  selectedForecast.upliftFactor >= UPLIFT_DETECTION_THRESHOLD
                    ? ""
                    : " picker__uplift--none"
                }`}
              >
                {summaryOf(selectedId)}
              </span>
            )}
          </span>
          <svg
            className={`picker__chevron${open ? " picker__chevron--open" : ""}`}
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M5.5 8l4.5 4.5L14.5 8"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        {open && (
          <div id="festival-list" className="picker__panel">
            <label className="visually-hidden" htmlFor="festival-search">
              축제 또는 지역 검색
            </label>
            <input
              id="festival-search"
              ref={searchRef}
              className="picker__search"
              type="search"
              placeholder={`축제명 · 지역 검색 (전국 ${festivals.length}건)`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />

            <div className="picker__sort" role="group" aria-label="목록 정렬">
              <button
                type="button"
                className="toggle picker__sort-btn"
                aria-pressed={effectiveMode === "distance"}
                aria-busy={locating}
                disabled={locating}
                onClick={sortByDistance}
              >
                {locating ? "위치 확인 중…" : "내 주변 순"}
              </button>
              <button
                type="button"
                className="toggle picker__sort-btn"
                aria-pressed={effectiveMode === "uplift"}
                onClick={() => setSortMode("uplift")}
              >
                추가 방문객 순
              </button>
            </div>
            <p className="picker__geo-status" role="status" aria-live="polite">
              {geoMessage}
            </p>

            {filtered.length === 0 ? (
              <p className="picker__empty">검색 결과가 없습니다.</p>
            ) : (
              <>
                {!summaryReady && (
                  <p className="picker__notice">
                    축제별 증폭 요약이 아직 계산되지 않았습니다. 목록 정렬과
                    증폭 표시를 보려면 <code>npm run summarize</code> 를
                    실행하십시오.
                  </p>
                )}
                <ul className="picker__list">
                  {filtered.map((f) => {
                    const s = summary[f.id];
                    const detected =
                      s != null && s.upliftFactor >= UPLIFT_DETECTION_THRESHOLD;
                    return (
                      <li key={f.id}>
                        <button
                          type="button"
                          className="picker__item"
                          aria-current={f.id === selectedId}
                          onClick={() => pick(f.id)}
                        >
                          <span className="picker__name">{f.title}</span>
                          <span className="picker__meta">
                            {distanceOf(f) !== "" && (
                              <span className="picker__distance">
                                {distanceOf(f)}
                              </span>
                            )}
                            {f.signguNm} · {formatKorean(f.start)}~
                            {formatKorean(f.end)}
                          </span>
                          {summaryOf(f.id) !== "" && (
                            <span
                              className={`picker__uplift${detected ? "" : " picker__uplift--none"}`}
                            >
                              {summaryOf(f.id)}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
