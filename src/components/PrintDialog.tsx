import { useEffect, useRef, useState } from 'react'

export interface PrintSection {
  id: string
  label: string
}

/**
 * 인쇄 항목 선택.
 *
 * 결재 문서에 붙이는 건 보통 브리핑·달력·예산 한두 장이다. 화면 전체를 여덟 장으로 뽑아
 * 필요한 장만 골라 쓰게 두면 종이도, 실무자 시간도 낭비다. 체크한 섹션만 종이에 나간다.
 * 네이티브 <dialog> 라 ESC 닫기·포커스 가두기가 기본이고, 체크박스는 글자 라벨과 묶여 있다.
 */
export function PrintDialog({
  open,
  sections,
  onClose,
  onPrint,
}: {
  open: boolean
  sections: PrintSection[]
  onClose: () => void
  /** 인쇄에서 뺄 섹션 id 목록 */
  onPrint: (excluded: string[]) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [checked, setChecked] = useState<Record<string, boolean>>({})

  // 열릴 때마다 전부 체크된 상태에서 시작 — 이전 선택을 기억하면 "왜 빠졌지?"가 생긴다
  useEffect(() => {
    if (open) setChecked(Object.fromEntries(sections.map((s) => [s.id, true])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])

  const allOn = sections.every((s) => checked[s.id])
  const noneOn = sections.every((s) => !checked[s.id])

  return (
    <dialog ref={ref} className="modal modal--narrow" onClose={onClose} onCancel={onClose}>
      <div className="modal__head">
        <div>
          <h2 className="modal__title">인쇄 항목 선택</h2>
          <p className="modal__sub">
            체크한 항목만 인쇄됩니다.
            <br />
            축제 제목과 종합 수요 요약은 항상 포함됩니다.
          </p>
        </div>
        <button type="button" className="modal__close" onClick={onClose} aria-label="닫기">
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M5 5l10 10M15 5L5 15"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
      <form
        method="dialog"
        className="modal__body print-form"
        onSubmit={(e) => {
          e.preventDefault()
          onPrint(sections.filter((s) => !checked[s.id]).map((s) => s.id))
        }}
      >
        <fieldset className="print-form__list">
          <legend className="visually-hidden">인쇄할 항목</legend>
          <label className="print-form__item print-form__item--all">
            <input
              type="checkbox"
              checked={allOn}
              ref={(el) => {
                if (el) el.indeterminate = !allOn && !noneOn
              }}
              onChange={(e) =>
                setChecked(Object.fromEntries(sections.map((s) => [s.id, e.target.checked])))
              }
            />
            전체 선택
          </label>
          {sections.map((s) => (
            <label key={s.id} className="print-form__item">
              <input
                type="checkbox"
                checked={!!checked[s.id]}
                onChange={(e) => setChecked((prev) => ({ ...prev, [s.id]: e.target.checked }))}
              />
              {s.label}
            </label>
          ))}
        </fieldset>
        <div className="print-form__actions">
          <button type="button" className="toggle" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="toggle print-btn" disabled={noneOn}>
            인쇄
          </button>
        </div>
      </form>
    </dialog>
  )
}
