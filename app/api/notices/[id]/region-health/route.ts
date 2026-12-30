import { findOfficialProperty, isNoticeId, OfficialReadError } from '@/lib/consumer/official'
import { provinceOf } from '@/lib/consumer/classify'
import { FEATURES } from '@/lib/features'
import { IBP_SOURCE, type RegionHealth } from '@/lib/consumer/region-health'
import { regionHealthFor, RegionHealthSourceError } from '@/lib/consumer/region-health-source'

/**
 * 공고가 속한 시·군·구의 국토건강지수 — 지역 평균의 상대 위치이지 이 단지의 평가가 아니다.
 *
 *  200 { available: true, region, source }        시·군·구를 하나로 정했다
 *  200 { available: false, reason, source }       시·도까지만 알거나 이름이 겹쳐 고를 수 없다(지어내지 않는다)
 *  404 공고 없음 · 기능 꺼짐 / 502 원천(국토연구원)에 닿지 못함 / 503 공고 저장소 읽기 실패
 */
export const dynamic = 'force-dynamic'

export interface RegionHealthResponse {
  noticeId: string
  available: boolean
  reason: string | null
  region: RegionHealth | null
  source: typeof IBP_SOURCE
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!FEATURES.regionHealth) return Response.json({ error: '제공하지 않는 기능입니다.', code: 'DISABLED' }, { status: 404 })
  const { id } = await ctx.params
  if (!isNoticeId(id)) return Response.json({ error: '공고를 찾을 수 없습니다.', code: 'NOT_FOUND' }, { status: 404 })
  try {
    const property = await findOfficialProperty(id)
    if (!property) return Response.json({ error: '공고를 찾을 수 없습니다.', code: 'NOT_FOUND' }, { status: 404 })
    const region = await regionHealthFor({
      address: property.address,
      region: property.region,
      province: provinceOf(property),
    })
    const body: RegionHealthResponse = {
      noticeId: property.id,
      available: Boolean(region?.ibp.r2),
      reason: region ? null : '이 공고는 시·군·구를 하나로 정할 수 없어 지역 진단을 붙이지 않습니다.',
      region,
      source: IBP_SOURCE,
    }
    return Response.json(body, { headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' } })
  } catch (err) {
    if (err instanceof RegionHealthSourceError) {
      return Response.json({ error: '지역 진단 원천에 닿지 못했습니다.', code: 'SOURCE_UNAVAILABLE' }, { status: 502 })
    }
    const readFailed = err instanceof OfficialReadError
    return Response.json(
      { error: '지역 진단을 불러오지 못했습니다.', code: readFailed ? 'READ_FAILED' : 'ERROR' },
      { status: readFailed ? 503 : 500 },
    )
  }
}
