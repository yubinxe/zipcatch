/**
 * 지역 진단(국토건강지수) — 공고의 시·군·구를 하나로 정하는가, 정하지 못하면 비우는가.  실행: npm test
 * 원천 자료는 저장소에 두지 않는다 — 형식만 같은 작은 표로 시험한다.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { indexSigungu, matchSigungu, parseValues, readRegion, headline, buildContext, nearestPeers } from '../lib/consumer/region-health.ts'

const sig = (sig_cd, sido_nm_k, sig_nm_k) => ({
  sig_cd,
  sido_cd: sig_cd.slice(0, 2),
  sido_nm_k,
  sig_nm_k,
  city_key: sido_nm_k === sig_nm_k ? sido_nm_k : `${sido_nm_k} ${sig_nm_k}`,
})
const SIG = [
  sig('11140', '서울특별시', '중구'),
  sig('11740', '서울특별시', '강동구'),
  sig('26110', '부산광역시', '중구'),
  sig('28260', '인천광역시', '서구'),
  sig('28110', '인천광역시', '중구'),
  sig('28140', '인천광역시', '동구'),
  sig('26140', '부산광역시', '서구'),
  sig('29170', '광주광역시', '북구'),
  sig('29110', '광주광역시', '동구'),
  sig('46150', '전라남도', '순천시'),
  sig('36110', '세종특별자치시', '세종특별자치시'),
  sig('41460', '경기도', '용인시'),
  sig('42820', '강원특별자치도', '고성군'),
  sig('48820', '경상남도', '고성군'),
]
const GU = { 처인구: { city: '용인시', province: '경기' } }
const idx = indexSigungu(SIG)
const m = input => matchSigungu(idx, input, GU)?.sig.sig_cd ?? null

test('주소의 시·도와 시·군·구로 정한다 — 이름이 같은 구는 시·도로 가른다', () => {
  assert.equal(m({ address: '서울특별시 중구 을지로' }), '11140')
  assert.equal(m({ address: '부산광역시 중구 중앙동' }), '26110')
  assert.equal(m({ address: '강원특별자치도 고성군 x' }), '42820')
  assert.equal(m({ address: '강원도 고성군 x' }), '42820')
  assert.equal(m({ address: '경상남도 고성군 x' }), '48820')
})

test('일반구는 시 단위로 — 지수는 용인시 전체를 잰다', () => {
  assert.equal(m({ address: '경기도 용인시 처인구 모현읍' }), '41460')
  assert.equal(m({ address: '', region: '처인구', province: '경기' }), '41460')
})

test('통합 시·도 이름은 옛 이름 양쪽을 보되 한쪽에만 있을 때만 고른다', () => {
  assert.equal(m({ address: '전남광주통합특별시 북구 오치동' }), '29170')
  assert.equal(m({ address: '전남광주통합특별시 순천시 x' }), '46150')
})

test('세종은 시·도가 곧 시·군·구다', () => {
  assert.equal(m({ address: '세종특별자치시 한솔동 x' }), '36110')
  assert.equal(m({ region: '세종', province: '세종' }), '36110')
})

test('시·도까지만 알거나, 시·도 없이 겹치는 이름이면 고르지 않는다', () => {
  assert.equal(m({ address: '', region: '경기', province: '경기' }), null)
  assert.equal(m({ address: '중구 어딘가', region: '중구', province: '' }), null)
  assert.equal(m({ address: '', region: '고성군', province: '' }), null)
  assert.equal(m({}), null)
})

test('주소가 없으면 시·군·구 이름과 시·도로 찾고, 그 근거를 남긴다', () => {
  const r = matchSigungu(idx, { region: '서구', province: '부산' }, GU)
  assert.equal(r?.sig.sig_cd, '26140')
  assert.equal(r?.by, 'REGION_NAME')
  assert.equal(matchSigungu(idx, { address: '부산광역시 서구 x' }, GU)?.by, 'ADDRESS')
})

const ITEMS = [
  { item_cd: 'IBP', item_lv: 0, item_nm: '국토건강지수', sort_ord: 0 },
  { item_cd: 'S2', item_lv: 1, item_nm: '인구활력도', sort_ord: 2, year_1: 2020, year_2: 2025 },
  { item_cd: 'S1', item_lv: 1, item_nm: '공간구조효율성', sort_ord: 1, year_1: 2021, year_2: 2025 },
  { item_cd: 'S3', item_lv: 1, item_nm: '재정건전성', sort_ord: 3, year_1: 2021, year_2: 2024 },
  { item_cd: 'S1_01', item_lv: 2, item_nm: '세부', sort_ord: 1 },
]
const VALUES = [
  { sig_cd: '11740', round_no: 1, items: JSON.stringify({ IBP: [60.94, 20, 10], S1: [70, 10, 10], S2: [50, 100, 6], S3: [40, 150, 4] }) },
  { sig_cd: '11740', round_no: 2, items: '{ "IBP" : [63.04, 12, 10], "S1" : [72.5, 8, 10], "S2" : [45.2, 120, 5], "S3" : [80, 3, 10] }' },
  { sig_cd: '26140', round_no: 2, items: '{ broken' },
]

test('부문은 원천의 순서대로, 강약은 2차 점수로 — 1차가 없으면 변화를 만들지 않는다', () => {
  const v = parseValues(VALUES)
  const s = SIG.find(x => x.sig_cd === '11740')
  const h = readRegion(s, 'ADDRESS', ITEMS, v, 229)
  assert.deepEqual(h.domains.map(d => d.code), ['S1', 'S2', 'S3'])
  assert.deepEqual(h.strongest, ['재정건전성', '공간구조효율성'])
  assert.deepEqual(h.weakest, ['인구활력도', '공간구조효율성'])
  assert.equal(h.ibp.r2.score, 63)
  assert.equal(h.ibp.r2.decile, 10)
  assert.deepEqual(h.domains[1].years, { 1: 2020, 2: 2025 })
  assert.equal(headline(h), '2차 63.0점 · 10분위(229곳 중 12위) · 1차보다 +2.1')
})

test('깨진 원천 행은 버린다 — 그 지역은 진단 없음', () => {
  const v = parseValues(VALUES)
  assert.equal(v.has('26140'), false)
  assert.equal(readRegion(SIG.find(x => x.sig_cd === '26140'), 'ADDRESS', ITEMS, v, 229), null)
})

test('지수 뒤에 바뀐 인천 구는 앞선 단위가 하나일 때만 그리로 — 그 사실을 남긴다', () => {
  const r = matchSigungu(idx, { address: '인천광역시 서해구 검암동' }, GU)
  assert.equal(r?.sig.sig_cd, '28260')
  assert.match(r?.via ?? '', /개편 전 인천 서구/)
  assert.equal(m({ address: '인천광역시 영종구 운서동' }), '28110')
  assert.equal(m({ address: '인천광역시 제물포구 x' }), null)
  assert.equal(matchSigungu(idx, { address: '인천광역시 중구 x' }, GU)?.via, null)
})

/* ── 전국 맥락 — 분포·시·도 평균·닮은 지역·세부 지표 ── */

const CTX_SIG = [
  sig('11740', '서울특별시', '강동구'),
  sig('11140', '서울특별시', '중구'),
  sig('26110', '부산광역시', '중구'),
  sig('41460', '경기도', '용인시'),
  sig('42820', '강원특별자치도', '고성군'),
]
const CTX_ITEMS = [
  { item_cd: 'IBP', item_lv: 0, item_nm: '국토건강지수', sort_ord: 0 },
  { item_cd: 'S1', item_lv: 1, item_nm: '공간구조효율성', sort_ord: 1 },
  { item_cd: 'S2', item_lv: 1, item_nm: '인구활력도', sort_ord: 2 },
  { item_cd: 'S1_02', parent_cd: 'S1', item_lv: 2, item_nm: '나중 지표', sort_ord: 2, direction: 1, source: '원천 B', year_1: 2021, year_2: 2025 },
  { item_cd: 'S1_01', parent_cd: 'S1', item_lv: 2, item_nm: '사고율', sort_ord: 1, direction: -1, source: '원천 A,\r\n 정의  설명', year_1: 2021, year_2: 2024 },
  { item_cd: 'S2_01', parent_cd: 'S2', item_lv: 2, item_nm: '인구', sort_ord: 1, direction: 1 },
]
const row = (sig_cd, round_no, o) => ({ sig_cd, round_no, items: JSON.stringify(o) })
const CTX_VALUES = [
  row('11740', 2, { IBP: [60, 3, 9], S1: [70, 2, 9], S2: [40, 4, 4], S1_01: [80, 1, 10], S1_02: [55, 3, 6] }),
  row('11740', 1, { IBP: [58, 4, 8], S1: [65, 3, 8], S2: [42, 3, 5], S1_01: [60, 2, 8] }),
  row('11140', 2, { IBP: [70, 1, 10], S1: [90, 1, 10], S2: [50, 3, 6] }),
  row('26110', 2, { IBP: [40, 4, 4], S1: [68, 3, 7], S2: [42, 2, 5] }),
  row('41460', 2, { IBP: [65, 2, 10], S1: [30, 4, 2], S2: [90, 1, 10] }),
  // 고성군은 한 부문이 빠져 있다 — 닮은 지역 견주기에서 빠진다
  row('42820', 2, { IBP: [20, 5, 1], S1: [10, 5, 1] }),
]

test('전국 분포는 오름차순, 시·도 평균은 같은 시·도끼리만', () => {
  const v = parseValues(CTX_VALUES)
  const ctx = buildContext(CTX_SIG, CTX_ITEMS, v)
  assert.deepEqual(ctx.dist.get('S1'), [10, 30, 68, 70, 90])
  assert.deepEqual(ctx.dist.get('S2'), [40, 42, 50, 90])
  assert.equal(ctx.sidoMean.get('서울특별시|S1'), 80)
  assert.equal(ctx.sidoMean.get('부산광역시|S1'), 68)
  const h = readRegion(CTX_SIG[0], 'ADDRESS', CTX_ITEMS, v, 5, null, ctx)
  assert.equal(h.ibp.nationalMedian, 60)
  assert.equal(h.domains[1].nationalMedian, 46)
  assert.equal(h.ibp.sidoMean, 65)
  assert.deepEqual(h.sido, { name: '서울특별시', count: 2 })
})

test('닮은 지역 — 부문 점수 거리 순, 자기와 빠진 부문이 있는 곳은 빼고', () => {
  const v = parseValues(CTX_VALUES)
  const ctx = buildContext(CTX_SIG, CTX_ITEMS, v)
  const p = nearestPeers(ctx, '11740', v)
  assert.deepEqual(p.map(x => x.sigCode), ['26110', '11140', '41460'])
  assert.equal(p[0].distance, 2.8)
  assert.equal(p[0].score, 40)
  assert.deepEqual(nearestPeers(ctx, '42820', v), [])
})

test('세부 지표는 부문 아래 원천 순서로, 낮을수록 좋은 지표와 정리된 출처를 남긴다', () => {
  const v = parseValues(CTX_VALUES)
  const ctx = buildContext(CTX_SIG, CTX_ITEMS, v)
  const h = readRegion(CTX_SIG[0], 'ADDRESS', CTX_ITEMS, v, 5, null, ctx)
  const inds = h.domains[0].indicators
  assert.deepEqual(inds.map(x => x.code), ['S1_01', 'S1_02'])
  assert.equal(inds[0].lowerIsBetter, true)
  assert.equal(inds[1].lowerIsBetter, false)
  assert.equal(inds[0].source, '원천 A, 정의 설명')
  assert.equal(inds[0].r1.score, 60)
  assert.equal(inds[1].r1, null)
  assert.deepEqual(h.domains[1].indicators.map(x => x.code), ['S2_01'])
  assert.equal(h.domains[1].indicators[0].r2, null)
})

test('맥락 없이 불러도 깨지지 않는다 — 분포는 자기 하나', () => {
  const v = parseValues(CTX_VALUES)
  const h = readRegion(CTX_SIG[0], 'ADDRESS', CTX_ITEMS, v, 5)
  assert.deepEqual(h.ibp.dist, [60])
  assert.deepEqual(h.peers, [])
})
