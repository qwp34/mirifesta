/**
 * 두 좌표 사이의 대원 거리(km). 하버사인 공식.
 *
 * 축제 목록을 "내 주변 순"으로 세울 때만 쓴다. 직선거리라 실제 이동 거리와는 다르지만
 * 순서를 정하는 데는 충분하고, 외부 경로 API 없이 바로 계산된다.
 */
const EARTH_RADIUS_KM = 6371

export interface LatLng {
  lat: number
  lng: number
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(s)))
}

/** 목록에 적는 거리 표기 — 10km 미만은 소수 한 자리, 그 위는 정수 */
export function formatKm(km: number): string {
  return km < 10 ? `${km.toFixed(1)}km` : `${Math.round(km).toLocaleString('ko-KR')}km`
}

export type GeoFailure = 'denied' | 'unavailable' | 'timeout' | 'unsupported'

/**
 * 브라우저 위치를 한 번 받아온다. 실패 사유를 종류별로 돌려주어 화면이 알맞은 말을 고를 수 있게 한다.
 * HTTP(비보안) 환경·미지원 브라우저는 navigator.geolocation 자체가 없거나 곧바로 거부된다.
 */
export function locate(): Promise<{ ok: true; at: LatLng } | { ok: false; why: GeoFailure }> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return Promise.resolve({ ok: false, why: 'unsupported' })
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ ok: true, at: { lat: pos.coords.latitude, lng: pos.coords.longitude } }),
      (err) => {
        const why: GeoFailure =
          err.code === err.PERMISSION_DENIED
            ? 'denied'
            : err.code === err.TIMEOUT
              ? 'timeout'
              : 'unavailable'
        resolve({ ok: false, why })
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 },
    )
  })
}
