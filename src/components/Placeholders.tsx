/**
 * 비어 있는 화면을 대신하는 두 가지.
 *
 * 하나는 처음 데이터를 받아오는 동안 자리를 잡아 두는 스켈레톤이고,
 * 다른 하나는 데이터가 모자라 리포트를 못 만들 때 그 사실을 말해 주는 안내다.
 * 둘 다 "화면이 하얗게 비어 있음"을 없애기 위한 장치다.
 */

function Bar({ w, h = 14 }: { w: string; h?: number }) {
  return <span className="skel" style={{ width: w, height: h }} />
}

/**
 * 실제 대시보드의 뼈대를 그대로 본뜬 자리 표시.
 * inline = 이미 .stack 안에 들어가는 경우 (축제를 바꿔 시군구 데이터를 받는 중)
 */
export function DashboardSkeleton({ inline = false }: { inline?: boolean }) {
  return (
    <div className={inline ? 'skel-stack' : 'stack'} aria-hidden="true">
      <section className="card">
        <div className="card__body">
          <Bar w="42%" h={22} />
          <div style={{ marginTop: 10 }}>
            <Bar w="62%" h={13} />
          </div>
        </div>
      </section>

      {/* 브리핑 */}
      <section className="card">
        <div className="card__body">
          <Bar w="18%" h={12} />
          <div style={{ marginTop: 12 }}>
            <Bar w="46%" h={24} />
          </div>
          <div className="skel-lines">
            <Bar w="72%" />
            <Bar w="64%" />
            <Bar w="58%" />
          </div>
        </div>
      </section>

      {/* KPI 4칸 */}
      <div className="kpi-row">
        {[0, 1, 2, 3].map((i) => (
          <div className="card" key={i}>
            <div className="card__body">
              <Bar w="54%" h={12} />
              <div style={{ marginTop: 12 }}>
                <Bar w="70%" h={28} />
              </div>
              <div style={{ marginTop: 10 }}>
                <Bar w="86%" h={12} />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* 차트 */}
      <section className="card">
        <div className="card__body">
          <Bar w="30%" h={18} />
          <div style={{ marginTop: 16 }}>
            <span className="skel skel--chart" />
          </div>
        </div>
      </section>
    </div>
  )
}

function EmptyIcon() {
  return (
    <svg className="empty__icon" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect x="7" y="9" width="34" height="30" rx="3.5" stroke="currentColor" strokeWidth="2" />
      <path d="M7 17h34" stroke="currentColor" strokeWidth="2" />
      <path
        d="M15 30l5-6 4.5 5 4-3 4.5 5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.45"
      />
      <circle cx="33.5" cy="33.5" r="7.5" fill="var(--surface)" stroke="currentColor" strokeWidth="2" />
      <path d="M33.5 29.5v4.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="33.5" cy="37" r="1.1" fill="currentColor" />
    </svg>
  )
}

/**
 * 데이터가 모자랄 때는 빈 카드를 남기지 않고 왜 비었는지를 쓴다.
 * 근거 없는 숫자를 지어내는 대신 못 한다고 말하는 것이 이 서비스의 기본 태도다.
 */
export function EmptyState({
  title = '해당 축제의 데이터가 충분하지 않아 예측 리포트를 제공할 수 없습니다.',
  detail,
}: {
  title?: string
  detail?: string
}) {
  return (
    <div className="empty" role="status">
      <EmptyIcon />
      <p className="empty__title">{title}</p>
      {detail && <p className="empty__detail">{detail}</p>}
    </div>
  )
}
