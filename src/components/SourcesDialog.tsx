import { useEffect, useRef } from 'react'
import { SourcesPanel } from './SourcesPanel'

/**
 * 산출 근거 모달.
 *
 * 근거를 보려고 화면 맨 아래까지 내려갔다가 돌아오면 보던 수치를 놓친다.
 * 네이티브 <dialog> 를 쓰면 ESC 닫기, 포커스 가두기, 배경 클릭 차단이 기본으로 따라온다.
 */
export function SourcesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])

  return (
    <dialog ref={ref} className="modal" onClose={onClose} onCancel={onClose}>
      <div className="modal__head">
        <div>
          <h2 className="modal__title">산출 근거</h2>
          <p className="modal__sub">
            법령이 정한 기준과 본 서비스가 제안하는 기준을 구분해 표기했습니다.
          </p>
        </div>
        <button type="button" className="modal__close" onClick={onClose} aria-label="닫기">
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <div className="modal__body">
        <SourcesPanel />
      </div>
    </dialog>
  )
}
