/**
 * 지역 진단 — 국토연구원 「국토건강지수(IBP, Index for Better Place)」를 공고의 시·군·구에 잇는다.
 *
 * 원천
 *  - 국토연구원 국토모니터링연구센터, KRIHS 인터랙티브 리포트 「국토건강지수」
 *    https://interactive.krihs.re.kr/interactive/IBP/index.html
 *  - 전국 229개 시·군·구, 10대 부문(S1~S10)과 종합지수(IBP). 1차 진단(2021 기준: 2021~2023 자료),
 *    2차 진단(2025 기준: 2023~2025 자료). 부문마다 자료 연도가 다르다(items 의 year_1·year_2).
 *  - 점수는 분석 시점 전국 229개 지자체 측정값을 min-max 로 0~100 에 옮긴 '표준점수'다. 절대 수준이 아니라
 *    그 시점 전국 안의 상대 위치이고, 1차와 2차의 점수 차이도 그 상대 위치의 변화다.
 *
 * 이용 조건
 *  - 국토연구원 저작권정책: 공공누리 제1유형이 붙은 저작물만 별도 허락 없이 이용할 수 있고, 붙지 않은 자료는
 *    담당 부서와 사전 협의가 필요하다. 이 리포트에는 공공누리 표시가 없다(2026-12-14 확인).
 *  - 그래서 자료를 저장소에 복사해 두지 않는다. 서버가 원천에서 받아 캐시하고, 화면에는 그 공고의 시·군·구 한 곳만
 *    출처와 함께 보인다. 공개 노출은 기능 스위치(NEXT_PUBLIC_FEATURE_REGION_HEALTH=1)로만 켠다 — 협의 뒤에 켠다.
 *
 * 이 파일은 순수 함수만 둔다(시험이 같은 입력으로 같은 답을 확인한다). 받아 오는 일은 region-health-source.ts.
 */

export interface IbpItem {
  item_cd: string
  parent_cd?: string
  item_lv: number
  item_nm: string
  item_nm_e?: string
  icon?: string
  sort_ord: number
  source?: string | null
  direction?: number | null
  year_1?: number | null
  year_2?: number | null
}

export interface IbpSigungu {
  sig_cd: string
  sido_cd: string
  sido_nm_k: string
  sig_nm_k: string
  city_key: string
}

/** [표준점수, 순위(229 중), 분위(10=가장 높음)] */
export type IbpTriple = [number, number, number]

export interface IbpValueRow {
  sig_cd: string
  round_no: 1 | 2
  items: string | Record<string, IbpTriple>
}

export interface Reading {
  score: number
  rank: number
  decile: number
}

export interface IndicatorReading {
  code: string
  name: string
  /** 원천이 적은 자료와 정의('출처, 정의') */
  source: string | null
  /** 원 지표가 낮을수록 좋은가. 점수는 이미 높을수록 좋게 환산돼 있다(부문 점수와 양의 상관으로 확인) */
  lowerIsBetter: boolean
  years: { 1: number | null; 2: number | null }
  r1: Reading | null
  r2: Reading | null
}

export interface DomainReading {
  code: string
  name: string
  years: { 1: number | null; 2: number | null }
  r1: Reading | null
  r2: Reading | null
  /** 전국 229곳의 2차 점수(오름차순) — 이 지역이 분포의 어디에 있는지 그린다 */
  dist: number[]
  /** 같은 시·도 시·군·구들의 2차 평균 */
  sidoMean: number | null
  nationalMedian: number | null
  indicators: IndicatorReading[]
}

export interface Peer {
  sigCode: string
  cityKey: string
  score: number | null
  /** 10개 부문 2차 점수의 유클리드 거리 */
  distance: number
}

export interface RegionHealth {
  sigCode: string
  cityKey: string
  /** 어떻게 이 시·군·구를 골랐나 */
  matchedBy: 'ADDRESS' | 'REGION_NAME'
  /** 공고의 시·군·구가 지수 이후 개편돼 개편 전 단위로 잰 경우 그 설명 */
  via: string | null
  total: number
  ibp: { r1: Reading | null; r2: Reading | null; dist: number[]; sidoMean: number | null; nationalMedian: number | null }
  sido: { name: string; count: number }
  domains: DomainReading[]
  /** 10개 부문의 결이 가장 닮은 시·군·구 셋 */
  peers: Peer[]
  /** 2차 점수 기준 가장 높은·낮은 부문 둘씩 */
  strongest: string[]
  weakest: string[]
}

export const IBP_SOURCE = {
  name: '국토건강지수(IBP)',
  publisher: '국토연구원 국토모니터링연구센터',
  url: 'https://interactive.krihs.re.kr/interactive/IBP/index.html',
  rounds: { 1: '1차 진단(2021 기준)', 2: '2차 진단(2025 기준)' },
  note: '전국 229개 시·군·구 측정값에 대한 표준점수(min-max, 0~100) — 상대 위치이며, 이 공고 단지에 대한 평가가 아닙니다.',
} as const

/* ── 시·군·구 찾기 ─────────────────────────────────────────── */

/** 공고 주소의 시·도 표기 → 국토건강지수의 시·도 이름(후보). 통합·개칭된 이름은 옛 이름 후보를 모두 본다 */
const SIDO_ALIAS: Record<string, string[]> = {
  서울: ['서울특별시'],
  서울특별시: ['서울특별시'],
  부산: ['부산광역시'],
  부산광역시: ['부산광역시'],
  대구: ['대구광역시'],
  대구광역시: ['대구광역시'],
  인천: ['인천광역시'],
  인천광역시: ['인천광역시'],
  광주: ['광주광역시'],
  광주광역시: ['광주광역시'],
  대전: ['대전광역시'],
  대전광역시: ['대전광역시'],
  울산: ['울산광역시'],
  울산광역시: ['울산광역시'],
  세종: ['세종특별자치시'],
  세종특별자치시: ['세종특별자치시'],
  경기: ['경기도'],
  경기도: ['경기도'],
  강원: ['강원특별자치도'],
  강원도: ['강원특별자치도'],
  강원특별자치도: ['강원특별자치도'],
  충북: ['충청북도'],
  충청북도: ['충청북도'],
  충남: ['충청남도'],
  충청남도: ['충청남도'],
  전북: ['전북특별자치도'],
  전라북도: ['전북특별자치도'],
  전북특별자치도: ['전북특별자치도'],
  전남: ['전라남도'],
  전라남도: ['전라남도'],
  경북: ['경상북도'],
  경상북도: ['경상북도'],
  경남: ['경상남도'],
  경상남도: ['경상남도'],
  제주: ['제주특별자치도'],
  제주도: ['제주특별자치도'],
  제주특별자치도: ['제주특별자치도'],
  // 통합 이름 — 지수는 통합 전 이름으로 되어 있다. 시·군·구 이름이 한쪽에만 있을 때만 고른다
  전남광주통합특별시: ['광주광역시', '전라남도'],
  '전남·광주': ['광주광역시', '전라남도'],
}

export interface SigIndex {
  byKey: Map<string, IbpSigungu>
  bySido: Map<string, IbpSigungu[]>
}

export function indexSigungu(list: IbpSigungu[]): SigIndex {
  const byKey = new Map<string, IbpSigungu>()
  const bySido = new Map<string, IbpSigungu[]>()
  for (const s of list) {
    byKey.set(s.city_key, s)
    bySido.set(s.sido_nm_k, [...(bySido.get(s.sido_nm_k) ?? []), s])
  }
  return { byKey, bySido }
}

/**
 * 지수(2025 기준) 뒤에 바뀐 시·군·구 → 개편 전 단위. 앞선 단위가 하나뿐일 때만 적는다.
 * 인천 행정체제 개편(2026-07-01): 서구 → 서해구·검단구, 중구 영종 → 영종구.
 * 제물포구는 중구(내륙)와 동구를 합친 곳이라 한 단위로 옮길 수 없어 적지 않는다.
 */
const REORG: Record<string, Record<string, { to: string; note: string }>> = {
  인천광역시: {
    서해구: { to: '서구', note: '2026년 7월 개편 전 인천 서구 기준' },
    검단구: { to: '서구', note: '2026년 7월 개편 전 인천 서구 기준' },
    영종구: { to: '중구', note: '2026년 7월 개편 전 인천 중구 기준' },
  },
}

type Hit = { sig: IbpSigungu; via: string | null }

/** 한 시·도 후보들 안에서 시·군·구 이름으로 — 여럿 걸리면 고르지 않는다(중구·서구·고성군 등) */
function pickUnique(idx: SigIndex, sidos: string[], name: string): Hit | null {
  const hits: Hit[] = []
  for (const sd of sidos) {
    const r = REORG[sd]?.[name]
    const want = r?.to ?? name
    for (const s of idx.bySido.get(sd) ?? []) {
      if (s.sig_nm_k === want) hits.push({ sig: s, via: r?.note ?? null })
    }
  }
  return hits.length === 1 ? hits[0] : null
}

/**
 * 공고의 주소(있으면) 또는 시·군·구 이름 + 시·도로 국토건강지수의 시·군·구를 찾는다.
 * 확실하지 않으면 null — 엉뚱한 지역의 점수를 보이느니 보이지 않는다.
 */
export function matchSigungu(
  idx: SigIndex,
  input: { address?: string | null; region?: string | null; province?: string | null },
  /** 일반구 → 시 ('처인구' → '용인시'). 지수는 일반구가 있는 시를 시 단위로 잰다 */
  guInCity: Record<string, { city: string; province: string }> = {},
): { sig: IbpSigungu; by: 'ADDRESS' | 'REGION_NAME'; via: string | null } | null {
  const addr = (input.address ?? '').replace(/\s+/g, ' ').trim()
  if (addr) {
    const [sidoTok, t1] = addr.split(' ')
    const sidos = SIDO_ALIAS[sidoTok] ?? []
    if (sidos.length) {
      // '경기도 용인시 처인구 …' → 용인시, '서울특별시 강동구 …' → 강동구.
      // 시·도 후보가 둘(통합 이름)이면 한쪽에만 있는 이름일 때만 고른다
      const u = t1 ? pickUnique(idx, sidos, t1) : null
      if (u) return { ...u, by: 'ADDRESS' }
      // 세종처럼 시·도가 곧 시·군·구인 경우
      const whole = sidos.length === 1 ? idx.byKey.get(sidos[0]) : undefined
      if (whole) return { sig: whole, by: 'ADDRESS', via: null }
    }
  }
  const name = (input.region ?? '').trim()
  const prov = (input.province ?? '').trim()
  const sidos = SIDO_ALIAS[prov] ?? []
  if (name && sidos.length) {
    const u = pickUnique(idx, sidos, name)
    if (u) return { ...u, by: 'REGION_NAME' }
    const g = guInCity[name]
    if (g && SIDO_ALIAS[g.province]?.some(s => sidos.includes(s))) {
      const c = pickUnique(idx, sidos, g.city)
      if (c) return { ...c, by: 'REGION_NAME' }
    }
    // 세종 — city_key 가 시·도 이름 그 자체인 단위
    const whole = sidos.length === 1 ? idx.byKey.get(sidos[0]) : undefined
    if (whole) return { sig: whole, by: 'REGION_NAME', via: null }
  }
  return null
}

/* ── 읽기 ──────────────────────────────────────────────────── */

const asReading = (t: unknown): Reading | null =>
  Array.isArray(t) && t.length >= 3 && t.every(v => typeof v === 'number' && Number.isFinite(v))
    ? { score: Math.round((t[0] as number) * 10) / 10, rank: t[1] as number, decile: t[2] as number }
    : null

export function parseValues(rows: IbpValueRow[]): Map<string, { 1?: Record<string, IbpTriple>; 2?: Record<string, IbpTriple> }> {
  const out = new Map<string, { 1?: Record<string, IbpTriple>; 2?: Record<string, IbpTriple> }>()
  for (const r of rows) {
    let items: Record<string, IbpTriple> | null = null
    try {
      items = typeof r.items === 'string' ? (JSON.parse(r.items) as Record<string, IbpTriple>) : r.items
    } catch {
      items = null
    }
    if (!items || (r.round_no !== 1 && r.round_no !== 2)) continue
    const cur = out.get(r.sig_cd) ?? {}
    cur[r.round_no] = items
    out.set(r.sig_cd, cur)
  }
  return out
}

/* ── 전국 맥락 — 분포·시·도 평균·닮은 지역 ─────────────────── */

const r1d = (n: number) => Math.round(n * 10) / 10
const mean = (a: number[]) => (a.length ? r1d(a.reduce((x, y) => x + y, 0) / a.length) : null)
function median(sorted: number[]): number | null {
  if (!sorted.length) return null
  const m = sorted.length >> 1
  return r1d(sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2)
}

export interface IbpContext {
  /** 항목 코드 → 전국 2차 점수(오름차순) */
  dist: Map<string, number[]>
  /** `${시·도}|${항목}` → 2차 평균 */
  sidoMean: Map<string, number | null>
  sidoCount: Map<string, number>
  /** 시·군·구 코드 → 10개 부문 2차 점수(빠지면 NaN) */
  vectors: Map<string, number[]>
  domainCodes: string[]
  sigByCode: Map<string, IbpSigungu>
}

/** 원천을 한 번 읽어 둔 뒤 모든 공고가 나눠 쓰는 전국 맥락 */
export function buildContext(sigungu: IbpSigungu[], items: IbpItem[], values: ReturnType<typeof parseValues>): IbpContext {
  const codes = ['IBP', ...items.filter(i => i.item_lv === 1).sort((a, b) => a.sort_ord - b.sort_ord).map(i => i.item_cd)]
  const domainCodes = codes.slice(1)
  const dist = new Map<string, number[]>()
  const bucket = new Map<string, number[]>()
  const sidoCount = new Map<string, number>()
  const vectors = new Map<string, number[]>()
  const sigByCode = new Map<string, IbpSigungu>()
  for (const s of sigungu) {
    sigByCode.set(s.sig_cd, s)
    sidoCount.set(s.sido_nm_k, (sidoCount.get(s.sido_nm_k) ?? 0) + 1)
    const r2 = values.get(s.sig_cd)?.[2]
    if (!r2) continue
    for (const c of codes) {
      const sc = asReading(r2[c])?.score
      if (sc === undefined) continue
      dist.set(c, [...(dist.get(c) ?? []), sc])
      const k = `${s.sido_nm_k}|${c}`
      bucket.set(k, [...(bucket.get(k) ?? []), sc])
    }
    vectors.set(s.sig_cd, domainCodes.map(c => asReading(r2[c])?.score ?? NaN))
  }
  for (const a of dist.values()) a.sort((x, y) => x - y)
  const sidoMean = new Map<string, number | null>()
  for (const [k, a] of bucket) sidoMean.set(k, mean(a))
  return { dist, sidoMean, sidoCount, vectors, domainCodes, sigByCode }
}

/** 10개 부문 점수의 결이 가장 가까운 시·군·구 — 빠진 부문이 있는 곳은 견주지 않는다 */
export function nearestPeers(ctx: IbpContext, sigCode: string, values: ReturnType<typeof parseValues>, n = 3): Peer[] {
  const me = ctx.vectors.get(sigCode)
  if (!me || me.some(Number.isNaN)) return []
  const out: Peer[] = []
  for (const [code, v] of ctx.vectors) {
    if (code === sigCode || v.some(Number.isNaN)) continue
    const d = Math.sqrt(v.reduce((acc, x, i) => acc + (x - me[i]) ** 2, 0))
    const s = ctx.sigByCode.get(code)
    if (!s) continue
    out.push({ sigCode: code, cityKey: s.city_key, score: asReading(values.get(code)?.[2]?.IBP)?.score ?? null, distance: r1d(d) })
  }
  return out.sort((a, b) => a.distance - b.distance).slice(0, n)
}

const cleanSource = (s: string | null | undefined) => (s ? s.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim() : null)

export function readRegion(
  sig: IbpSigungu,
  by: 'ADDRESS' | 'REGION_NAME',
  items: IbpItem[],
  values: ReturnType<typeof parseValues>,
  total: number,
  via: string | null = null,
  ctx: IbpContext = buildContext([sig], items, values),
): RegionHealth | null {
  const v = values.get(sig.sig_cd)
  if (!v) return null
  const sido = sig.sido_nm_k
  const ctxOf = (code: string) => {
    const dist = ctx.dist.get(code) ?? []
    return { dist, sidoMean: ctx.sidoMean.get(`${sido}|${code}`) ?? null, nationalMedian: median(dist) }
  }
  const lv2 = items.filter(i => i.item_lv === 2).sort((a, b) => a.sort_ord - b.sort_ord)
  const domains: DomainReading[] = items
    .filter(i => i.item_lv === 1)
    .sort((a, b) => a.sort_ord - b.sort_ord)
    .map(i => ({
      code: i.item_cd,
      name: i.item_nm,
      years: { 1: i.year_1 ?? null, 2: i.year_2 ?? null },
      r1: asReading(v[1]?.[i.item_cd]),
      r2: asReading(v[2]?.[i.item_cd]),
      ...ctxOf(i.item_cd),
      indicators: lv2
        .filter(x => x.parent_cd === i.item_cd)
        .map(x => ({
          code: x.item_cd,
          name: x.item_nm,
          source: cleanSource(x.source),
          lowerIsBetter: x.direction === -1,
          years: { 1: x.year_1 ?? null, 2: x.year_2 ?? null },
          r1: asReading(v[1]?.[x.item_cd]),
          r2: asReading(v[2]?.[x.item_cd]),
        })),
    }))
  const scored = domains.filter(d => d.r2).sort((a, b) => b.r2!.score - a.r2!.score)
  return {
    sigCode: sig.sig_cd,
    cityKey: sig.city_key,
    matchedBy: by,
    via,
    total,
    ibp: { r1: asReading(v[1]?.IBP), r2: asReading(v[2]?.IBP), ...ctxOf('IBP') },
    sido: { name: sido, count: ctx.sidoCount.get(sido) ?? 0 },
    domains,
    peers: nearestPeers(ctx, sig.sig_cd, values),
    strongest: scored.slice(0, 2).map(d => d.name),
    weakest: scored.slice(-2).reverse().map(d => d.name),
  }
}

/** 화면 한 줄 — '2차 58.5점 · 8분위(229곳 중 46위) · 1차보다 +2.1' */
export function headline(h: RegionHealth): string | null {
  const r = h.ibp.r2
  if (!r) return null
  const d = h.ibp.r1 ? Math.round((r.score - h.ibp.r1.score) * 10) / 10 : null
  return `2차 ${r.score.toFixed(1)}점 · ${r.decile}분위(${h.total}곳 중 ${r.rank}위)${d === null ? '' : ` · 1차보다 ${d > 0 ? '+' : ''}${d.toFixed(1)}`}`
}
