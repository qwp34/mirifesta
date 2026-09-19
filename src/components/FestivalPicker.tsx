import { useMemo, useState } from 'react'
import type { Festival, Forecast } from '../types'
import { formatKorean } from '../lib/date'
import { isUpliftDetected } from '../lib/forecast'

interface Props {
  festivals: Festival[]
  forecasts: Map<string, Forecast>
  selectedId: string
  onSelect: (id: string) => void
}

export function FestivalPicker({ festivals, forecasts, selectedId, onSelect }: Props) {
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim()
    const base = q
      ? festivals.filter(
          (f) => f.title.includes(q) || f.signguNm.includes(q) || f.addr.includes(q),
        )
      : festivals
    // 증폭이 뚜렷한 축제를 위로 — 실무자가 먼저 봐야 할 순서
    return [...base].sort(
      (a, b) =>
        (forecasts.get(b.id)?.upliftVisitors ?? -1) - (forecasts.get(a.id)?.upliftVisitors ?? -1),
    )
  }, [festivals, query, forecasts])

  return (
    <section className="card picker">
      <div className="card__head">
        <h2 className="card__title">축제 선택</h2>
        <p className="card__sub">전국 {festivals.length}건</p>
      </div>
      <div className="card__body">
        <label className="visually-hidden" htmlFor="festival-search">
          축제 또는 지역 검색
        </label>
        <input
          id="festival-search"
          className="picker__search"
          type="search"
          placeholder="축제명 · 지역 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        {filtered.length === 0 ? (
          <p className="picker__empty">검색 결과가 없습니다.</p>
        ) : (
          <ul className="picker__list">
            {filtered.map((f) => {
              const fc = forecasts.get(f.id)
              const detected = fc != null && isUpliftDetected(fc)
              return (
                <li key={f.id}>
                  <button
                    type="button"
                    className="picker__item"
                    aria-current={f.id === selectedId}
                    onClick={() => onSelect(f.id)}
                  >
                    <span className="picker__name">{f.title}</span>
                    <span className="picker__meta">
                      {f.signguNm} · {formatKorean(f.start)}~{formatKorean(f.end)}
                    </span>
                    <span className={`picker__uplift${detected ? '' : ' picker__uplift--none'}`}>
                      {fc == null
                        ? '데이터 없음'
                        : detected
                          ? `평소 대비 ${fc.upliftFactor.toFixed(2)}배 · 추가 ${fc.upliftVisitors.toLocaleString('ko-KR')}명`
                          : '추가 유입 미확인'}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
