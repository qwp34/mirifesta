# 미리페스타 — 관광 API 조사 결과

> 조사일: 2026-09-19 / 출처: 한국관광콘텐츠랩 OpenAPI 활용 가이드

---

## 1. 핵심 API 3종 (이걸로 서비스가 성립함)

### ① 기초지자체 일별 방문자 수 — **ML 학습 타깃**

```
GET http://apis.data.go.kr/B551011/DataLabService/locgoRegnVisitrDDList
```

| 파라미터 | 필수 | 값 |
|---|---|---|
| `serviceKey` | ✅ | 공공데이터포털 인증키 (URL-encoded) |
| `MobileOS` | ✅ | `ETC` |
| `MobileApp` | ✅ | `mirifesta` |
| `startYmd` / `endYmd` | ✅ | `YYYYMMDD` |
| `numOfRows` / `pageNo` / `_type` | ⬜ | `_type=json` 꼭 붙이기 |

**응답 필드**

| 필드 | 의미 |
|---|---|
| `signguCode` / `signguNm` | 시군구코드 / 시군구명 |
| `daywkDivCd` / `daywkDivNm` | 요일 (1=월 … 7=일) |
| `touDivCd` / `touDivNm` | **1=현지인, 2=외지인, 3=외국인** |
| `touNum` | 방문자 수 (소수점 있음) |
| `baseYmd` | 기준연월일 |

> 💡 **`touDivCd=2` (외지인) 이 곧 관광 수요.** 축제 기간의 외지인 급증분(uplift)이 우리 모델의 정답 라벨.
>
> ⚠️ 지역 필터 파라미터가 **없음** — 날짜 범위로만 조회되고 전국 시군구가 다 내려옴 (하루 약 740행). 시군구 필터링은 우리 쪽에서.
>
> ⚠️ 응답은 `signguCode`인데 다른 API는 `signguCd`. **필드명 다름, 매핑 주의.**
>
> ⚠️ **데이터 공개가 약 4개월 지연된다.** 2026-09-19 기준 1,095일을 요청했으나 971일만 수신.
> 즉 최신 데이터는 2026년 5월경까지. 예측 모델은 이 지연을 전제로 설계해야 한다.

---

### ② 관광지 집중률 (향후 30일 예측) — **비교 기준선**

```
GET http://apis.data.go.kr/B551011/TatsCnctrRateService/tatsCnctrRateList
```

| 파라미터 | 필수 | 값 |
|---|---|---|
| `areaCd` | ✅ | 지역코드 (예: `51` 강원) |
| `signguCd` | ✅ | 시군구코드 (예: `51130` 원주시) |
| `tAtsNm` | ⬜ | 관광지명 |

**응답:** `baseYmd`, `areaCd/areaNm`, `signguCd/signguNm`, `tAtsNm`, **`cnctrRate`(집중률)**

> 🔥 **전략적으로 제일 중요한 API.** 공사가 이미 "향후 30일 관광지 집중률 예측"을 제공하고 있음.
>
> 근데 공식 문서 예시 데이터를 보면 30일 중 대부분이 **64.65로 거의 평평함** — 요일 패턴 정도만 반영되고 **축제·이벤트 효과가 전혀 안 들어가 있음.**
>
> ➡️ **미리페스타의 존재 이유가 여기서 나옴:** "공사 기준선(cnctrRate) + 축제 이벤트 uplift 보정 = 진짜 쓸 수 있는 예측". 심사자료에 이 비교 그래프 한 장 넣으면 설득 끝.
>
> 🚨 **오퍼레이션명 함정 — 실제 동작하는 이름은 `tatsCnctrRatedList` (d 포함).**
> 공식 문서의 "서비스 명세" 표에는 `tatsCnctrRateList`로 적혀 있으나 **그쪽이 오타**다.
> 잘못된 이름으로 호출하면 에러도 안 나고 빈 응답이 조용히 돌아와서 원인 찾기가 어렵다.
> 2026-09-19 실호출로 확인 (원주시 `areaCd=51&signguCd=51130` → totalCount 1650).
>
> ⚠️ `numOfRows` 상한이 문서에 없음. 300 → 100 → 30 순으로 시도해 성공하는 값을 쓰는 것이 안전.

---

### ③ 축제 정보 — **이벤트 라벨 소스**

```
GET https://apis.data.go.kr/B551011/KorService2/searchFestival2
```

| 파라미터 | 필수 | 값 |
|---|---|---|
| `eventStartDate` | ✅ | `YYYYMMDD` |
| `eventEndDate` | ⬜ | `YYYYMMDD` |
| `lDongRegnCd` / `lDongSignguCd` | ⬜ | 법정동 시도/시군구 코드 |
| `arrange` | ⬜ | `C`=수정일순, `O/Q/R`=대표이미지 우선 |

**응답 주요 필드:** `contentid`, `title`, `eventstartdate`, `eventenddate`, `mapx`/`mapy`(WGS84), `addr1`, `lDongRegnCd`, `lDongSignguCd`, `firstimage`, `progresstype`, `festivaltype`

> ⚠️ **문서 오타 주의.** 파라미터 표에는 `eventStarDate`(t 빠짐)로 두 번 적혀 있는데, 실제 예제 URL은 `eventStartDate` / `eventEndDate`. 예제 쪽이 맞음.
>
> 💡 축제 위치(`mapx`,`mapy`) + 기간 + 시군구코드 → ①의 일별 방문자 수와 **조인하면 바로 학습 데이터셋 완성.**

---

## 2. 보조 API (여유 되면)

| API | 엔드포인트 | 쓸모 |
|---|---|---|
| 광역 방문자수 | `DataLabService/metcoRegnVisitrDDList` | 시도 단위 집계 |
| 티맵 관심지점 일별 | `DataLabService/tmapTotalTarItsBroDDList` | 축제장 주변 POI 단위 혼잡도 (식음료 제외) |
| 티맵 관심지점(식음료) | `DataLabService/tmapFoodTarItsBroDDList` | 먹거리 부스 수요 추정 |
| 관광 소요시간 | `DataLabService/tarTursmRqmtList` | 체류시간 → 체류 강도 지표 |
| 혼잡도 예측 | `DataLabService/tarDecoList` | 관광지별 혼잡도 예측 (②와 비교 필요) |
| 축제 상세 | `KorService2/detailCommon2`, `detailIntro2` | 축제 소개, 주최, 홈페이지 |
| 주변 관광정보 | `KorService2/locationBasedList2` | 축제장 반경 숙박·음식점 인프라 |
| 연관 관광지 | `TarRlteTarService` | Tmap 기반 연관 이동 패턴 |

---

## 3. ⚠️ 기획서와 실제 데이터 사이 갭 (심사 전에 정리 필요)

| 기획서 표현 | 실제 데이터 | 대응 |
|---|---|---|
| "실시간 포털 검색 트렌드" | 관광공사 API에 **없음** | 네이버 데이터랩 검색어 트렌드 오픈API 별도 연동 → "보조 데이터"로 명시 |
| "**구역별** 혼잡도 예측" | 공사 데이터는 **시군구 / 관광지 단위**까지. 축제장 내부 구역(zone) 데이터 없음 | 티맵 관심지점 API로 "축제장 주변 POI 단위"까지가 한계. 표현을 정직하게 조정하거나, 구역은 시뮬레이션임을 명시 |
| "체류 강도" | `tarTursmRqmtList`(소요시간)로 근사 가능 | 정의를 명확히 |

> 심사위원이 API 제공 기관 사람들이라 **데이터로 안 되는 걸 된다고 쓰면 바로 걸림.** 되는 범위로 정직하게 쓰고, 대신 "기준선 대비 개선"을 세게 미는 게 안전함.

---

## 4. 공통 규칙

- 인증키는 공공데이터포털 발급분, **URL-encoded 버전** 사용
- `_type=json` 안 붙이면 XML로 옴
- 에러는 `resultCode`로 확인: `0000`=정상, `03`=데이터없음, `22`=호출한도초과, `30`=키 미등록
- **키는 절대 프론트에 노출 금지** → 프록시 서버(또는 서버리스 함수) 경유 필수. 공모전 심사에서도 감점 요소.
- 데이터 갱신 주기: 일 1회

---

## 5. 참고 — 유사 선행 프로젝트

`ghdtjdwn/heungmap` — "TourAPI + 방문자 데이터 축제 수요 예측". 구성이 거의 겹침.
- 기준선(계절성+추세) + **LightGBM 잔차 보정** 구조
- **행사 시작 30일 전에 알 수 있는 피처만** 사용 (데이터 누수 방지)
- 원본 47만 행 / 264개 시군구

> 우리 차별점으로 밀 것: **지자체 실무자용 의사결정**(예산·안전인력 배분) + **LLM 리포트**. 여행자용 추천이 아니라 B2G 대시보드라는 점.
