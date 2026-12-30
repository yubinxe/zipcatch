import guInCity from './gu-in-city.json'
import {
  buildContext,
  indexSigungu,
  matchSigungu,
  parseValues,
  readRegion,
  type IbpItem,
  type IbpSigungu,
  type IbpContext,
  type IbpValueRow,
  type RegionHealth,
  type SigIndex,
} from './region-health'

/**
 * 국토건강지수 원천 읽기 — 국토연구원 인터랙티브 리포트가 스스로 쓰는 공개 JSON 세 개.
 *
 * 저장소에 복사해 두지 않는다(이용 조건은 region-health.ts 머리말). 서버가 받아 7일 동안 캐시하고,
 * 한 공고에 대해서는 그 시·군·구 한 곳만 꺼내 준다. 원천이 닿지 않으면 던진다 — 빈 값으로 감추지 않는다.
 */
const BASE = 'https://interactive.krihs.re.kr/interactive/api/ibp'
const WEEK = 604_800

export class RegionHealthSourceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RegionHealthSourceError'
  }
}

async function getJson<T>(name: 'items' | 'sigungu' | 'values'): Promise<T[]> {
  let res: Response
  try {
    res = await fetch(`${BASE}/${name}.json`, { next: { revalidate: WEEK }, signal: AbortSignal.timeout(15_000) })
  } catch (e) {
    throw new RegionHealthSourceError(`${name}: ${(e as Error).name}`)
  }
  if (!res.ok) throw new RegionHealthSourceError(`${name}: HTTP ${res.status}`)
  const body = (await res.json().catch(() => null)) as { code?: number; data?: T[] } | null
  if (!body || !Array.isArray(body.data) || body.data.length === 0) throw new RegionHealthSourceError(`${name}: 형식 아님`)
  return body.data
}

interface Loaded {
  at: number
  items: IbpItem[]
  idx: SigIndex
  total: number
  values: ReturnType<typeof parseValues>
  ctx: IbpContext
}

let memo: Loaded | null = null
let inflight: Promise<Loaded> | null = null

async function load(): Promise<Loaded> {
  // 같은 함수 인스턴스 안에서는 파싱한 결과를 한 시간 다시 쓴다(1.2MB 를 요청마다 다시 풀지 않는다)
  if (memo && Date.now() - memo.at < 3_600_000) return memo
  if (inflight) return inflight
  inflight = (async () => {
    const [items, sigungu, values] = await Promise.all([
      getJson<IbpItem>('items'),
      getJson<IbpSigungu>('sigungu'),
      getJson<IbpValueRow>('values'),
    ])
    const parsed = parseValues(values)
    const loaded: Loaded = {
      at: Date.now(),
      items,
      idx: indexSigungu(sigungu),
      total: sigungu.length,
      values: parsed,
      ctx: buildContext(sigungu, items, parsed),
    }
    memo = loaded
    return loaded
  })()
  try {
    return await inflight
  } finally {
    inflight = null
  }
}

export async function regionHealthFor(input: {
  address?: string | null
  region?: string | null
  province?: string | null
}): Promise<RegionHealth | null> {
  const d = await load()
  const m = matchSigungu(d.idx, input, guInCity as Record<string, { city: string; province: string }>)
  if (!m) return null
  return readRegion(m.sig, m.by, d.items, d.values, d.total, m.via, d.ctx)
}
