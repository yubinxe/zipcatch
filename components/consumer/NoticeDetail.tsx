'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import type { Candidate, UrgencyInfo } from '@/lib/crm/services/scoring'
import { formatMan } from '@/lib/crm/services/scoring'
import type { Property, Task } from '@/lib/crm/types'
import type { SupersedeLink } from '@/lib/consumer/supersede'
import type { SpecialRead } from '@/lib/adapters/applyhome-special'
import { ddayText, shortDate, statusBadge } from './NoticeCard'
import PageMasthead from './PageMasthead'
import SpecialSupply from './SpecialSupply'
import SaveButton from './SaveButton'
import CompareToggle from './battle/CompareToggle'
import CommuteExplorer from './CommuteExplorer'
import TransitAccess from './TransitAccess'
import RegionHealth from './RegionHealth'
import { FEATURES } from '@/lib/features'
import NoticeTitleMorph from './NoticeTitleMorph'
import ComplexLauncher from './complex/ComplexLauncher'
import { wonFull } from './complex/ComplexParts'
import { officialModel, verifiedFor } from '@/lib/consumer/complex-visualization'
import DiveButton from './dive/DiveButton'
import NoticeCalendar, { marksFrom } from './NoticeCalendar'
import NearbyStores from './NearbyStores'
import WaitStatus from './WaitStatus'
import { isRental, provinceOf } from '@/lib/consumer/classify'
import { lookupLawd } from '@/lib/consumer/lawd'
import DrawVsScore from './DrawVsScore'
import { guessZone } from '@/lib/consumer/draw-vs-score'
import { calculateSubscriptionScore } from '@/lib/subscription-score'
import { useConsumer } from './ConsumerProvider'
import { useSignupGate } from './SignupGate'

interface SupplyModel {
  name: string
  supplyArea: number | null
  exclusiveArea: number | null
  households: number | null
  topAmount: number | null
  perPyeong: number | null
}

interface TradeStat {
  sameDong: { count: number; medianPerPyeong: number | null }
  sameSigungu: { count: number; medianPerPyeong: number | null }
  monthly: { month: string; medianPerPyeong: number; count: number }[]
  months: number
  ok: boolean
  reason: string | null
  dong: string | null
  sigungu: string | null
  presale: { count: number; medianPerPyeong: number | null; months: number } | null
}

interface RegionStat {
  province: string
  months: number
  competition: { rate: number; supply: number; applied: number; monthly: { month: string; rate: number; supply: number }[] } | null
  scores: { kind: string; lowest: number | null; average: number | null; highest: number | null; months: number }[]
}

interface NearbyItem {
  name: string
  kind: string
  area: string
  resultDate: string | null
  scope: 'REGION' | 'PROVINCE'
  supply: number
  applied: number
  rate: number
  under: boolean
}

interface RentBand {
  key: string
  jeonse: { count: number; deposit: number | null }
  wolse: { count: number; deposit: number | null; rent: number | null }
}

interface RentStat {
  scope: string
  months: number
  total: number
  bands: RentBand[]
}

interface DetailResponse {
  property: Property
  urgency: UrgencyInfo
  candidate: Candidate | null
  schedule: Task[]
  supplyModels?: SupplyModel[]
  /** 특별공급 접수 결과. 기록이 없으면 null */
  special?: SpecialRead | null
  rent?: RentStat | null
  trade?: TradeStat | null
  /** 주소로 찾은 자리. 광역 단위 공고처럼 주소가 없으면 null */
  place?: { dong: string | null; sigungu: string | null; lawd: string | null } | null
  /** 이 공고를 대신하는 정정공고·새 회차 */
  supersededBy?: SupersedeLink | null
  /** 이 공고가 대신하는 이전 공고 */
  supersedes?: SupersedeLink[]
}

export default function NoticeDetail({ id }: { id: string }) {
  const { alerts, profile, savedIds } = useConsumer()
  const gate = useSignupGate()
  const [data, setData] = useState<DetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /** 주택형 탐험에서 마지막으로 고른 주택형 — 표의 그 줄을 짚는다 */
  const [pickedType, setPickedType] = useState<string | null>(null)
  /** 이 지역이 요즘 어느 정도로 붐비는지. 공고 본문과 별개로 늦게 와도 된다 */
  const [region, setRegion] = useState<RegionStat | null>(null)
  /** 근처에서 최근에 끝난 청약 — 지역 평균보다 가까운 참고다 */
  const [nearby, setNearby] = useState<NearbyItem[]>([])
  /** 공고를 받은 날(한국 시각). 일정 줄에서 지난 날과 다가올 날을 가른다 */
  const [today, setToday] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch(`/api/notices/${id}`, { cache: 'no-store' })
      .then(async r => {
        if (r.status === 404) throw new Error('공고를 찾을 수 없어요.')
        if (!r.ok) throw new Error('공고를 불러오지 못했어요.')
        return r.json()
      })
      .then((json: DetailResponse) => {
        if (!alive) return
        setData(json)
        setToday(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()))
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : '공고를 불러오지 못했어요.')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [id])

  const province = data?.property.district?.trim() || data?.property.region?.trim() || ''
  useEffect(() => {
    if (!province) return
    let alive = true
    fetch(`/api/competition/region?province=${encodeURIComponent(province)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((json: RegionStat | null) => {
        if (alive && json && !('error' in json)) setRegion(json)
      })
      .catch(() => {
        /* 곁들이는 통계다. 없다고 본문을 막지 않는다 */
      })
    return () => {
      alive = false
    }
  }, [province])

  const sigungu = data?.property.region?.trim() ?? ''
  const pblancNo = (data?.property.announcementId ?? '').split('-').pop() ?? ''
  useEffect(() => {
    if (!province && !sigungu) return
    let alive = true
    const q = new URLSearchParams()
    if (sigungu) q.set('region', sigungu)
    if (province) q.set('province', province)
    if (pblancNo) q.set('exclude', pblancNo)
    fetch(`/api/competition/nearby?${q}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((json: { items?: NearbyItem[] } | null) => {
        if (alive && json?.items) setNearby(json.items)
      })
      .catch(() => {
        /* 곁들이는 참고다 */
      })
    return () => {
      alive = false
    }
  }, [province, sigungu, pblancNo])

  if (loading) {
    return (
      <div className="cs-wrap cs-sa cs-sa--detail">
        <PageMasthead
          eyebrow="NOTICE FILE"
          title={
            <>
              <span className="cs-sa-ph" aria-hidden="true" />
              <span className="cs-sr">공고를 불러오는 중입니다</span>
            </>
          }
          lead={<span className="cs-sa-ph cs-sa-ph--line" aria-hidden="true" />}
        />
        <div className="cs-sa-dossier" aria-hidden="true">
          <div className="cs-sa-rail">
            <div className="cs-sa-rail__card cs-sa-deck__skel">
              <span />
              <span />
              <span />
            </div>
          </div>
          <div className="cs-sa-doc cs-sa-deck__skel">
            <span />
            <span />
            <span />
          </div>
        </div>
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="cs-wrap cs-sa cs-sa--detail">
        <PageMasthead
          eyebrow="NOTICE FILE"
          title={error ?? '공고를 불러오지 못했어요'}
          lead="공고가 정정·취소되었거나 주소가 바뀌었을 수 있어요. 목록에서 다시 찾아 주세요."
        >
          <div className="cs-sa-acts">
            <Link href="/notices" className="cs-btn cs-btn--primary">
              공고 목록으로
            </Link>
            <Link href="/saved" className="cs-btn cs-btn--ghost">
              관심공고 보기
            </Link>
          </div>
        </PageMasthead>
      </div>
    )
  }

  const { property, urgency, candidate, schedule } = data
  const rawModels = data.supplyModels ?? []
  // 원문과 대조를 마친 공고는 공고문 값으로 — 청약홈 전용면적은 표기('059.0000B' → 59)라 실제(59.97㎡)와 다르다
  const verified = verifiedFor(property.announcementId)
  const supplyModels = verified ? rawModels.map(m => officialModel(verified, m)) : rawModels
  // 토지임대부: 분양가는 건물값뿐이고, 땅은 공공이 갖고 매달 토지임대료를 받는다
  const landLease = /토지임대부/.test(property.name)
  const priceLabel = landLease ? '건물 분양가' : '분양가'
  const leaseNote = landLease
    ? verified?.landLease
      ? `토지임대부 — 분양가는 건물값만입니다. 토지임대료를 매달 따로 냅니다: ${Object.entries(verified.landLease.monthlyByArea)
          .map(([a, v]) => `전용 ${a}㎡ 월 ${wonFull(v)}`)
          .join(' · ')} (공고 ${verified.landLease.page}쪽, 면적 줄 전체 같은 금액).`
      : '토지임대부 — 분양가는 건물값만입니다. 매달 내는 토지임대료는 공고문에서 확인해 주세요.'
    : null
  const trade = data.trade ?? null
  const rent = data.rent ?? null
  /**
   * 실거래 흐름으로 잇는 길.
   *
   * 주소에서 법정동코드를 얻은 공고만 잇는다 — 광역 단위 공고에 임의의 동을 붙이지
   * 않는다. 매입·전세임대는 시 전역에서 모은 집이라 동을 넘기지 않고 시·군·구로 연다
   * (공고 상세의 전월세 견줌자와 같은 규칙).
   */
  const flowHref = (() => {
    const lawd = data.place?.lawd
    if (!lawd || !lookupLawd(lawd)) return null
    const t = property.housingType ?? ''
    const spread = t.includes('매입') || t.includes('전세임대')
    const house = spread ? 'ROW' : t.includes('오피스텔') ? 'OFFI' : 'APT'
    const kind = isRental(t) ? 'jeonse' : 'trade'
    const q = new URLSearchParams({ lawd, months: '12', kind, house, band: 'all' })
    if (!spread && data.place?.dong) q.set('dong', data.place.dong)
    return `/flow?${q}`
  })()

  /**
   * 견줌자 — 주변 전용 평당가 중앙값.
   *
   * 같은 동에 표본이 얇으면 시군구로 물러선다. 표본이 몇 건인지 함께 적어야
   * 읽는 사람이 이 숫자를 얼마나 믿을지 스스로 정할 수 있다.
   */
  const bench = (() => {
    if (!trade) return null
    if (trade.sameDong.medianPerPyeong !== null && trade.sameDong.count >= 3) {
      return { per: trade.sameDong.medianPerPyeong, count: trade.sameDong.count, scope: trade.dong ?? '같은 동' }
    }
    if (trade.sameSigungu.medianPerPyeong !== null && trade.sameSigungu.count >= 3) {
      return { per: trade.sameSigungu.medianPerPyeong, count: trade.sameSigungu.count, scope: trade.sigungu ?? '같은 시군구' }
    }
    return null
  })()

  /**
   * 주택형 표에서 뽑은 요약.
   *
   * 표에 분양가와 면적이 다 있는데 바로 위 카드가 '공고문 확인'이라고 말하고
   * 있었다. 같은 화면에서 한쪽은 모른다 하고 다른 쪽은 답을 적고 있으면,
   * 읽는 사람은 어느 쪽을 믿어야 할지 모른다.
   */
  const span = (() => {
    const amounts = supplyModels.map(m => m.topAmount).filter((n): n is number => n !== null)
    const areas = supplyModels.map(m => m.exclusiveArea).filter((n): n is number => n !== null)
    const range = (ns: number[], fmt: (n: number) => string) => {
      if (ns.length === 0) return null
      const lo = Math.min(...ns)
      const hi = Math.max(...ns)
      return lo === hi ? fmt(lo) : `${fmt(lo)} ~ ${fmt(hi)}`
    }
    return {
      price: range(amounts, formatMan),
      area: range(areas, n => `${n}㎡`),
    }
  })()
  /**
   * 예시 공고인가.
   *
   * 화면이 이 값을 읽지 않고 늘 '예시 데이터' 를 찍고 있었다. 청약홈에서
   * 받아온 진짜 공고에도 붙어, 가장 믿어야 할 자리에서 서비스가 스스로를
   * 의심하게 만들었다.
   */
  const isSample = property.dataOrigin !== 'OFFICIAL'
  const badge = statusBadge(urgency)
  const closed = urgency.level === 'CLOSED'
  const hasDeadlineAlert = alerts.some(a => a.scope === 'DEADLINE' && a.propertyId === property.id)

  const official = schedule.filter(t => t.source === 'OFFICIAL')
  const recommended = schedule.filter(t => t.source === 'RECOMMENDED')

  const saved = savedIds.includes(property.id)
  const days = urgency.daysLeft
  const dday = closed ? null : ddayText(days)
  /** 일정 줄 — 공고문에 적힌 날만. 지난 날은 접고, 다가올 첫 날에 불을 켠다 */
  const track = [
    { k: '접수 시작', v: property.applicationStart },
    { k: '접수 마감', v: property.applicationEnd },
    { k: '당첨자 발표', v: property.resultDate },
    { k: '계약 시작', v: property.contractStart },
  ]
  const nextIdx = today ? track.findIndex(t => t.v !== null && t.v >= today) : -1
  const where = [property.district, property.region].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' ')

  return (
    <div className="cs-wrap cs-sa cs-sa--detail">
      <PageMasthead
        eyebrow="NOTICE FILE"
        title={
          <NoticeTitleMorph id={property.id}>
            <span className="cs-sa-fadein">{property.name}</span>
          </NoticeTitleMorph>
        }
        lead={property.address || where || undefined}
      >
        <div className="cs-sa-mrow cs-sa-mrow--facts">
          <ul className="cs-sa-facts" aria-label="공고 표지">
            <li>
              <b>{property.housingType}</b>
            </li>
            <li data-tone={badge.cls === 'cs-badge--urgent' ? 'hot' : undefined}>
              {(badge.cls === 'cs-badge--urgent' || badge.cls === 'cs-badge--ok') && (
                <span className="cs-sa-facts__dot" aria-hidden="true" />
              )}
              {badge.text}
            </li>
            {/* 예시일 때만 예시라고 적는다. 예전에는 조건 없이 늘 찍혀서, 청약홈에서
                받아온 진짜 공고에도 '예시 데이터' 가 붙어 있었다. 데이터를 의심하게
                만드는 표시는 틀렸을 때 가장 비싸다. */}
            {isSample ? <li data-tone="sample">예시 데이터</li> : <li>{property.source}</li>}
          </ul>
          <div className="cs-sa-mrow__go">
            {/* 공간 탐험 — 실제 공고라면 어느 것이든 같은 입구. 자리·형상의 등급은 탐험 화면이 밝힌다
                (원문 대조 단지는 그 안에서 '단지' 단계로 이어진다) */}
            {!isSample && (
              <DiveButton noticeId={property.id} name={property.name} region={property.region} className="cs-sa-mlink cs-sa-mlink--place zx-entry">
                3D 공간 탐험
              </DiveButton>
            )}
            <Link href="/results" className="cs-sa-mlink">
              <i aria-hidden="true">←</i> 후보 목록으로
            </Link>
          </div>
        </div>
      </PageMasthead>

      <div className="cs-sa-dossier">
        {/* ── 요점 레일 — 문서를 내려 읽는 동안 옆에 붙어 따라온다(넓은 화면) ── */}
        <aside className="cs-sa-rail" aria-label="공고 요점">
          {/* 같은 모집의 정정공고·새 회차가 있으면 요점 레일 맨 위에서 먼저 말한다 —
              모바일에서는 레일이 문서보다 먼저 나오고, 넓은 화면에서는 화면에 붙어 따라온다. 원공고의 금액·일정으로 준비하지 않게 */}
          {data.supersededBy && (
            <div className="cs-sa-lineage" role="note" data-kind="superseded">
              <p>
                <b>{data.supersededBy.reason === 'CORRECTION' ? '이 공고에는 정정공고가 있습니다.' : '같은 단지의 더 최근 공고가 있습니다.'}</b>{' '}
                {data.supersededBy.reason === 'CORRECTION'
                  ? '금액·일정·자격은 정정공고 기준으로 확인하세요.'
                  : '이 공고는 이전 회차입니다. 지금 접수는 최근 공고를 보세요.'}
              </p>
              <Link href={`/notices/${data.supersededBy.id}`} className="cs-sa-lineage__go">
                {data.supersededBy.reason === 'CORRECTION' ? '정정공고 보기' : '최근 공고 보기'} <span aria-hidden="true">→</span>
              </Link>
            </div>
          )}
          {!data.supersededBy && (data.supersedes?.length ?? 0) > 0 && (
            <div className="cs-sa-lineage" role="note" data-kind="supersedes">
              <p>
                {data.supersedes!.some(s => s.reason === 'CORRECTION')
                  ? '원공고를 고친 정정공고입니다. 목록에는 이 공고만 보여 드립니다.'
                  : `같은 단지의 이전 공고 ${data.supersedes!.length}건 대신 이 공고를 보여 드립니다.`}
              </p>
              <Link href={`/notices/${data.supersedes![0].id}`} className="cs-sa-lineage__go cs-sa-lineage__go--quiet">
                {data.supersedes!.some(s => s.reason === 'CORRECTION') ? '원공고' : '이전 공고'} 열기
              </Link>
            </div>
          )}
          <div className="cs-sa-rail__card">
            <div className="cs-sa-due" data-closed={closed ? 'true' : undefined}>
              <span className="cs-sa-due__k">{isSample ? '예시 접수 마감' : '접수 마감'}</span>
              <span className="cs-sa-due__v cs-num">
                {property.applicationEnd ? shortDate(property.applicationEnd) : '공고 미공개'}
              </span>
              {dday ? (
                <span className="cs-sa-due__d cs-num" data-hot={days !== null && days <= 3 ? 'true' : undefined}>
                  {dday}
                </span>
              ) : closed ? (
                <span className="cs-sa-due__d" data-closed="true">
                  접수 마감
                </span>
              ) : null}
            </div>

            <ol className="cs-sa-track" aria-label="공고 일정">
              {track.map((t, i) => (
                <li
                  key={t.k}
                  data-state={
                    t.v === null ? 'none' : today && t.v < today ? 'done' : i === nextIdx ? 'next' : undefined
                  }
                >
                  <span className="cs-sa-track__k">{t.k}</span>
                  <span className="cs-sa-track__v cs-num">{t.v ? shortDate(t.v) : '공고 미공개'}</span>
                </li>
              ))}
            </ol>

            {/* 비용 */}
            <dl className="cs-sa-facts2">
              <div>
                {/* 분양 공고에 '보증금' 을 묻는 것부터 어긋난다. 분양가가 있으면
                    그것을 적고, 이름도 분양가로 바꾼다 */}
                <dt>{property.deposit === null && span.price ? priceLabel : '보증금'}</dt>
                <dd className="cs-num" data-wide={property.deposit === null && span.price ? 'true' : undefined}>
                  {property.deposit !== null ? (
                    formatMan(property.deposit)
                  ) : span.price ? (
                    span.price
                  ) : (
                    <span className="cs-sa-unk">공고문 확인</span>
                  )}
                </dd>
              </div>
              {/* 분양가가 잡힌 공고에 '월 임대료 공고문 확인' 은 답이 없는 칸이
                  아니라 물음 자체가 틀린 칸이다. 접는다. */}
              {!(property.monthlyRent === null && span.price) && (
                <div>
                  <dt>월 임대료</dt>
                  <dd className="cs-num">
                    {property.monthlyRent === null ? (
                      <span className="cs-sa-unk">공고문 확인</span>
                    ) : (
                      `${property.monthlyRent.toLocaleString()}만원`
                    )}
                  </dd>
                </div>
              )}
              <div>
                <dt>전용면적</dt>
                <dd className="cs-num">
                  {property.area !== null ? (
                    `${property.area}㎡`
                  ) : span.area ? (
                    span.area
                  ) : (
                    <span className="cs-sa-unk">공고문 확인</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>공급 규모</dt>
                <dd className="cs-num">
                  {property.supplyCount.toLocaleString()}세대
                  {verified && (
                    <span className="cs-table__sub">
                      이번 청약 {verified.supply.main} · 사전청약 당첨자 {verified.supply.preWinners}
                    </span>
                  )}
                </dd>
              </div>
            </dl>

            {candidate && (candidate.budget.depositOver > 0 || candidate.budget.rentOver > 0) && (
              <div className="cs-notice__caution cs-sa-rail__over">
                입력하신 예산보다
                {candidate.budget.depositOver > 0 && ` 보증금 ${formatMan(candidate.budget.depositOver)}`}
                {candidate.budget.rentOver > 0 && ` 월세 ${candidate.budget.rentOver}만원`} 높습니다.
              </div>
            )}

            <div className="cs-sa-rail__acts">
              {/* 단추는 하트 하나지만 이름표까지 눌린다 — 레일에서는 무엇을 하는 단추인지 글로 적는다 */}
              <label className="cs-sa-savebtn" data-on={saved ? 'true' : undefined}>
                <SaveButton propertyId={property.id} />
                <span aria-hidden="true">{saved ? '관심공고에 담았어요' : '관심공고에 저장'}</span>
              </label>
              <CompareToggle id={property.id} name={property.name} className="cs-cmpt cs-cmpt--rail" />
              {!closed && !hasDeadlineAlert && (
                <button
                  type="button"
                  className="cs-btn cs-btn--primary"
                  onClick={() =>
                    gate.open({ kind: 'ALERT_DEADLINE', propertyId: property.id, propertyName: property.name })
                  }
                >
                  마감 알림 받기
                </button>
              )}
              {hasDeadlineAlert && <p className="cs-sa-rail__ok">마감 알림 수신 설정을 저장했어요</p>}
              {property.sourceUrl && (
                <a
                  href={property.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cs-btn cs-btn--ghost"
                >
                  모집공고문 원문 <span aria-hidden="true">↗</span>
                  <span className="cs-sr">(새 창)</span>
                </a>
              )}
            </div>
            <p className="cs-sa-rail__src">
              공급기관 {property.source}
              <br />
              공고번호 <span className="cs-num">{property.announcementId}</span>
            </p>
          </div>
        </aside>

        {/* ── 문서 — 종이 한 장. 절마다 왼쪽 여백에 번호가 선다 ── */}
        <article className="cs-sa-doc" aria-label="공고 내용">
          {/* 특별공급 결과를 주택형 표보다 먼저 세운다. 접수 중인 공고에서
              오늘 판단을 바꿀 수 있는 숫자는 이것 하나뿐이다. */}
          {data.special && (
            <section className="cs-sa-doc__sec">
              <SpecialSupply data={data.special} open={!closed} />
            </section>
          )}

          {/* 주택형별 공급 — 총계만으로는 "내가 넣을 평형이 몇 세대이고 얼마인가"에
              답할 수 없다. 답하지 못하면 결국 공고문 PDF 를 열게 된다. */}
          {supplyModels.length > 0 && (
            <section className="cs-sa-doc__sec" id="supply-models">
              <h2 className="cs-sa-doc__h">주택형별 공급</h2>
              <ComplexLauncher
                notice={{
                  propertyId: property.id,
                  announcementId: property.announcementId,
                  name: property.name,
                  source: property.source,
                  sourceUrl: property.sourceUrl,
                  models: supplyModels,
                }}
                picked={pickedType}
                onPicked={name => {
                  setPickedType(name)
                  // 돌아오면 고른 줄로 — 표가 화면 밖이면 그 자리까지만 옮긴다
                  if (name)
                    requestAnimationFrame(() =>
                      document.querySelector(`[data-model="${CSS.escape(name)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
                    )
                }}
              />
              {pickedType && (
                <p className="cx-picked" role="status">
                  탐험에서 고른 주택형 <b>{pickedType}</b> — 아래 표에 표시했어요. 일정·원문은 이 화면 그대로입니다.
                </p>
              )}
              <div className="cs-models">
                <table className="cs-table">
                  <thead>
                    <tr>
                      <th>주택형</th>
                      <th>공급면적</th>
                      <th className="cs-table__r">{priceLabel}</th>
                      <th className="cs-table__r">평당</th>
                      <th className="cs-table__r">이번 청약</th>
                    </tr>
                  </thead>
                  <tbody>
                    {supplyModels.map(m => (
                      <tr key={m.name} data-model={m.name} data-on={m.name === pickedType || undefined}>
                        <td className="cs-table__key">{m.name}</td>
                        <td className="cs-num">
                          {/* 원자료는 83.978 처럼 소수가 길다. 그대로 적으면 정밀해
                              보이지만 읽히지 않는다 — 한 자리로 줄인다 */}
                          {m.supplyArea === null ? '—' : `${m.supplyArea.toFixed(1)}㎡`}
                          {m.exclusiveArea !== null && (
                            <span className="cs-table__sub">전용 {m.exclusiveArea}㎡</span>
                          )}
                        </td>
                        <td className="cs-num cs-table__r">
                          {m.topAmount === null ? '공고문 확인' : formatMan(m.topAmount)}
                        </td>
                        <td className="cs-num cs-table__r">
                          {m.perPyeong === null ? '—' : `${m.perPyeong.toLocaleString()}만원`}
                        </td>
                        <td className="cs-num cs-table__r">
                          {m.households === null ? '—' : `${m.households.toLocaleString()}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="cs-sa-doc__note">
                {priceLabel}는 주택형별 최고가 기준이고, 평당은 공급면적으로 나눈 값입니다. ‘이번 청약’은 특별공급과
                일반공급을 더한 세대로, 사전청약 당첨자 배정분은 들지 않습니다.
                {verified
                  ? ` 단지 전체 ${verified.supply.total.toLocaleString()}세대 = 사전청약 당첨자 ${verified.supply.preWinners} + 특별 ${verified.supply.special} + 일반 ${verified.supply.general} (공고 ${verified.supply.page}쪽). 전용면적은 공고문의 주거전용입니다.`
                  : ' 층·동별 금액과 옵션은 공고문에서 확인해 주세요.'}
                {leaseNote && (
                  <>
                    <br />
                    <strong>{leaseNote}</strong>
                  </>
                )}
              </p>
            </section>
          )}
          {/* 주변 전월세 — 임대 공고는 금액을 내놓지 않는다. 공고의 값을 알 수 없다면
              적어도 그 동네가 얼마인지는 말해 줄 수 있다. */}
          {rent && (
            <section className="cs-sa-doc__sec">
              <h2 className="cs-sa-doc__h">
                주변 전월세 시세
              </h2>
              <div className="cs-sa-doc__body">
                <p className="cs-pro__p" style={{ marginBottom: 18 }}>
                  <strong>{rent.scope}</strong> 최근 {rent.months}개월 <strong>{rent.total.toLocaleString()}건</strong>의
                  전월세 신고를 면적대로 나눠 셌습니다.
                </p>

                <div className="cs-models">
                  <table className="cs-table">
                    <thead>
                      <tr>
                        <th>전용면적</th>
                        <th className="cs-table__r">전세 보증금</th>
                        <th className="cs-table__r">월세 (보증금 / 월)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rent.bands.map(b => (
                        <tr key={b.key}>
                          <td className="cs-table__key">{b.key}</td>
                          <td className="cs-num cs-table__r">
                            {b.jeonse.deposit === null ? (
                              <span style={{ color: 'var(--muted)' }}>—</span>
                            ) : (
                              <>
                                {formatMan(b.jeonse.deposit)}
                                <span className="cs-table__sub">{b.jeonse.count}건</span>
                              </>
                            )}
                          </td>
                          <td className="cs-num cs-table__r">
                            {b.wolse.rent === null ? (
                              <span style={{ color: 'var(--muted)' }}>—</span>
                            ) : (
                              <>
                                {formatMan(b.wolse.deposit ?? 0)} / {b.wolse.rent.toLocaleString()}만원
                                <span className="cs-table__sub">{b.wolse.count}건</span>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="cs-sa-doc__note">
                  각 칸은 그 면적대의 중앙값이고, 전세와 월세를 갈라 셌습니다. 월세는 보증금과 월세를
                  서로 맞바꿀 수 있어 한 숫자로 묶지 않고 따로 적었습니다. 공공임대는 이 시세보다 낮게
                  공급되는 것이 일반적이지만, 이 공고의 실제 조건은 모집공고문에서 확인해 주세요.
                  출처: 국토교통부 전월세 실거래.
                </p>
              </div>
            </section>
          )}

          {/* 주변 실거래 — 분양가가 싼지 비싼지는 그 숫자만 봐서는 알 수 없다 */}
          {bench && (
            <section className="cs-sa-doc__sec">
              <h2 className="cs-sa-doc__h">
                주변 아파트 매매 실거래
              </h2>
              <div className="cs-sa-doc__body">
                <p className="cs-pro__p" style={{ marginBottom: 18 }}>
                  <strong>{bench.scope}</strong> 최근 {trade!.months}개월 <strong>{bench.count}건</strong>의 전용 평당
                  중앙값은 <strong>{bench.per.toLocaleString()}만원</strong>입니다.
                </p>

                {supplyModels.length > 0 && (
                  <div className="cs-models">
                    <table className="cs-table">
                      <thead>
                        <tr>
                          <th>주택형</th>
                          <th className="cs-table__r">{priceLabel}</th>
                          <th className="cs-table__r">주변 시세 환산액</th>
                          <th className="cs-table__r">차이</th>
                        </tr>
                      </thead>
                      <tbody>
                        {supplyModels.map(m => {
                          if (m.exclusiveArea === null || m.topAmount === null) return null
                          const around = Math.round(bench.per * (m.exclusiveArea / 3.3058))
                          const gap = m.topAmount - around
                          return (
                            <tr key={m.name}>
                              <td className="cs-table__key">
                                {m.name}
                                <span className="cs-table__sub">전용 {m.exclusiveArea}㎡</span>
                              </td>
                              <td className="cs-num cs-table__r">{formatMan(m.topAmount)}</td>
                              <td className="cs-num cs-table__r">{formatMan(around)}</td>
                              <td className="cs-num cs-table__r">
                                <span className="cs-gap" data-over={gap > 0}>
                                  {gap > 0 ? '+' : gap < 0 ? '−' : ''}
                                  {formatMan(Math.abs(gap))}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {landLease && supplyModels.length > 0 && (
                  <p className="cs-sa-doc__note">
                    <strong>토지임대부는 땅값이 빠진 값입니다.</strong> 주변 시세는 땅과 건물을 함께 산 값이라, 건물 분양가와 바로 견주면
                    차이가 실제보다 크게 싸 보입니다. 매달 내는 토지임대료를 함께 보아 주세요.
                  </p>
                )}

                {trade!.presale?.medianPerPyeong && (
                  <div className="cs-bench">
                    <div className="cs-bench__k">분양권 전매와 견주면</div>
                    <p className="cs-pro__p" style={{ margin: '0 0 12px' }}>
                      같은 시·군·구에서 최근 {trade!.presale.months}개월 <strong>{trade!.presale.count}건</strong>의
                      분양권·입주권이 손바뀜했고, 전용 평당 중앙값은{' '}
                      <strong>{trade!.presale.medianPerPyeong.toLocaleString()}만원</strong>입니다.
                    </p>
                    <div className="cs-models">
                      <table className="cs-table">
                        <thead>
                          <tr>
                            <th>주택형</th>
                            <th className="cs-table__r">{priceLabel}</th>
                            <th className="cs-table__r">전매 시세 환산액</th>
                            <th className="cs-table__r">차이</th>
                          </tr>
                        </thead>
                        <tbody>
                          {supplyModels.map(m => {
                            if (m.exclusiveArea === null || m.topAmount === null) return null
                            const around = Math.round(trade!.presale!.medianPerPyeong! * (m.exclusiveArea / 3.3058))
                            const gap = m.topAmount - around
                            return (
                              <tr key={`ps-${m.name}`}>
                                <td className="cs-table__key">{m.name}</td>
                                <td className="cs-num cs-table__r">{formatMan(m.topAmount)}</td>
                                <td className="cs-num cs-table__r">{formatMan(around)}</td>
                                <td className="cs-num cs-table__r">
                                  <span className="cs-gap" data-over={gap > 0}>
                                    {gap > 0 ? '+' : gap < 0 ? '−' : ''}
                                    {formatMan(Math.abs(gap))}
                                  </span>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                    <p className="cs-sa-doc__note">
                      매매 실거래에는 지은 지 오래된 단지도 섞여 있어, 새로 분양하는 집을 그것과만 견주면
                      대체로 비싸게 나옵니다. 분양권은 아직 짓는 중인 물건이라 같은 줄에 섭니다. 두 값이
                      크게 다를 수 있으니 무엇과 견준 숫자인지 함께 보아 주세요.
                    </p>
                  </div>
                )}

                {trade!.monthly.length >= 3 && (
                  <div className="cs-trend">
                    <div className="cs-trend__head">
                      <span className="cs-note">전용 평당 중앙값 {trade!.months}개월</span>
                      <span className="cs-num cs-trend__delta" data-up={
                        trade!.monthly[trade!.monthly.length - 1].medianPerPyeong >= trade!.monthly[0].medianPerPyeong
                      }>
                        {trade!.monthly[0].month.replace('-', '.')} {trade!.monthly[0].medianPerPyeong.toLocaleString()}만
                        {' → '}
                        {trade!.monthly[trade!.monthly.length - 1].month.replace('-', '.')}{' '}
                        {trade!.monthly[trade!.monthly.length - 1].medianPerPyeong.toLocaleString()}만
                      </span>
                    </div>
                    {(() => {
                      const ms = trade!.monthly
                      const lo = Math.min(...ms.map(m => m.medianPerPyeong))
                      const hi = Math.max(...ms.map(m => m.medianPerPyeong))
                      const span = hi - lo || 1
                      return (
                        <div className="cs-trend__bars">
                          {ms.map(m => (
                            <div key={m.month} className="cs-trend__col" title={`${m.month} · ${m.medianPerPyeong.toLocaleString()}만원 · ${m.count}건`}>
                              <div
                                className="cs-trend__bar"
                                style={{ height: `${18 + ((m.medianPerPyeong - lo) / span) * 82}%` }}
                              />
                              <span className="cs-trend__m">{m.month.slice(5)}</span>
                            </div>
                          ))}
                        </div>
                      )
                    })()}
                  </div>
                )}

                <p className="cs-sa-doc__note">
                  환산액 = 주변 전용 평당 중앙값 × 이 주택형의 전용 평수. 해제된 거래는 뺐고, 거래가
                  3건 미만인 달은 비웠습니다. 주변 단지의 연식·규모·브랜드 차이는 반영하지 않은 단순
                  비교이므로, 차액이 곧 이익이나 손해를 뜻하지 않습니다. 출처: 국토교통부 실거래가.
                </p>
              </div>
            </section>
          )}

          {flowHref && (
            <section className="cs-sa-doc__sec">
              <h2 className="cs-sa-doc__h">이 지역 실거래 흐름</h2>
              <div className="cs-sa-doc__body">
                <p className="cs-sa-doc__note">
                  {data.place?.sigungu ?? '이 시·군·구'}에서 최근 12개월 동안 신고된 {isRental(property.housingType ?? '') ? '전월세' : '매매'}{' '}
                  실거래를 달마다 모아 봅니다. 중앙값과 표본 수, 출처를 함께 적습니다.
                </p>
                <Link className="cs-btn cs-btn--sm" href={flowHref}>
                  이 지역 실거래 흐름 보기 →
                </Link>
              </div>
            </section>
          )}

          {/* 이 지역의 최근 청약 결과 — 과거이고, 이 공고의 결과를 예측하지 않는다 */}
          {region && (region.competition || region.scores.length > 0) && (
            <section className="cs-sa-doc__sec">
              <h2 className="cs-sa-doc__h">
                이 지역의 최근 청약 결과
              </h2>
              <div className="cs-sa-doc__body">
                {region.competition && (
                  <>
                    <div className="cs-rate">
                      <span className="cs-rate__n">{region.competition.rate.toLocaleString()} : 1</span>
                      <span className="cs-rate__k">
                        {region.province} 1순위 경쟁률 · 최근 {region.months}개월 합계
                      </span>
                      <span className="cs-note">
                        공급 {region.competition.supply.toLocaleString()}세대 · 신청{' '}
                        {region.competition.applied.toLocaleString()}건
                      </span>
                    </div>

                    {region.competition.monthly.length >= 3 && (() => {
                      const ms = region.competition.monthly
                      const hi = Math.max(...ms.map(m => m.rate), 1)
                      return (
                        <div className="cs-trend" style={{ marginTop: 22 }}>
                          <div className="cs-trend__head">
                            <span className="cs-note">달별 경쟁률 · 점선이 1 : 1(미달 경계)</span>
                          </div>
                          <div className="cs-trend__bars cs-trend__bars--line">
                            <span className="cs-trend__one" style={{ bottom: `${(1 / hi) * 100}%` }} />
                            {ms.map(m => (
                              <div
                                key={m.month}
                                className="cs-trend__col"
                                title={`${m.month} · ${m.rate} : 1 · 공급 ${m.supply.toLocaleString()}세대`}
                              >
                                <div
                                  className="cs-trend__bar"
                                  data-under={m.rate < 1}
                                  style={{ height: `${Math.max(4, (m.rate / hi) * 100)}%` }}
                                />
                                <span className="cs-trend__m">{m.month.slice(5)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    })()}
                  </>
                )}

                {region.scores.length > 0 && (
                  <div className="cs-scores">
                    <div className="cs-note" style={{ marginBottom: 10 }}>
                      가점제 당첨 가점 — 0점·미발표는 뺐습니다
                    </div>
                    {region.scores.map(sc => (
                      <div key={sc.kind} className="cs-scores__row">
                        <span className="cs-scores__k">{sc.kind}</span>
                        <span className="cs-num cs-scores__v">
                          최저 {sc.lowest ?? '—'} · 평균 {sc.average ?? '—'} · 최고 {sc.highest ?? '—'}점
                          <span className="cs-scores__n">({sc.months}개월)</span>
                        </span>
                      </div>
                    ))}
                    <Link href="/score" className="cs-btn cs-btn--sm cs-btn--ghost" style={{ marginTop: 14 }}>
                      내 가점 계산해 비교하기
                    </Link>
                  </div>
                )}

                {nearby.length > 0 && (
                  <div className="cs-near">
                    <div className="cs-note" style={{ marginBottom: 10 }}>
                      근처에서 최근에 끝난 청약 — 같은 시·군·구를 먼저, 모자라면 같은 시·도에서
                    </div>
                    <div className="cs-models">
                      <table className="cs-table">
                        <thead>
                          <tr>
                            <th>단지</th>
                            <th className="cs-table__r">1순위 경쟁률</th>
                            <th className="cs-table__r">공급 · 신청</th>
                          </tr>
                        </thead>
                        <tbody>
                          {nearby.map(nb => (
                            <tr key={`${nb.name}-${nb.resultDate}`}>
                              <td className="cs-table__key">
                                {nb.name}
                                <span className="cs-table__sub">
                                  {nb.area} · {nb.kind}
                                  {nb.resultDate && ` · 발표 ${nb.resultDate}`}
                                  {nb.scope === 'REGION' && ' · 같은 시·군·구'}
                                </span>
                              </td>
                              <td className="cs-num cs-table__r">
                                {/* 공급보다 신청이 적으면 경쟁률이 아니라 미달이다 */}
                                <span className="cs-gap" data-over={!nb.under}>
                                  {nb.under ? `미달 ${nb.rate} : 1` : `${nb.rate} : 1`}
                                </span>
                              </td>
                              <td className="cs-num cs-table__r">
                                {nb.supply.toLocaleString()}세대 · {nb.applied.toLocaleString()}건
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <p className="cs-sa-doc__note">
                  청약홈 공공데이터 기준입니다. 경쟁률은 달마다 규모가 달라 신청 총합 ÷ 공급 총합으로
                  셌습니다. 과거 결과이며 이 공고의 결과를 예측하지 않습니다.{' '}
                  <Link href="/stats">지역별 통계 전체 보기</Link>
                </p>
              </div>
            </section>
          )}

          {/* 내 조건과의 비교 */}
          {candidate && (
            <section className="cs-sa-doc__sec">
              <h2 className="cs-sa-doc__h">
                내 조건과 비교하면
              </h2>
              <div className="cs-sa-doc__body">
                {candidate.reasons.length > 0 && (
                  <ul className="cs-notice__reasons" style={{ marginTop: 0 }}>
                    {candidate.reasons.map(r => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                )}
                <div style={{ marginTop: candidate.reasons.length ? 20 : 0 }}>
                  <div className="cs-sa-check__k">지원 전 확인이 필요한 사항</div>
                  <ul className="cs-sa-check">
                    {candidate.cautions.map(c => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}

          {/* 가점제냐 추첨제냐 — 분양(청약홈) 공고에만. 임대는 가점·추첨으로 뽑지 않는다 */}
          {!isSample && supplyModels.length > 0 && (() => {
            const sc = region?.scores.find(x => x.average !== null && x.lowest !== null)
            const hasScore = profile && (profile.homelessYears !== null || profile.dependents !== null || profile.accountYears !== null)
            const me = hasScore
              ? calculateSubscriptionScore({
                  homelessYears: profile.homelessYears ?? 0,
                  dependents: profile.dependents ?? 0,
                  accountYears: profile.accountYears ?? 0,
                  homeowner: profile.homeownership === 'ONE' || profile.homeownership === 'MANY',
                }).total
              : null
            const where = `${property.district ?? ''} ${property.region ?? ''} ${property.address ?? ''}`
            return (
              <section className="cs-sa-doc__sec">
                <DrawVsScore
                  myScore={me ?? 0}
                  reference={sc ? { avg: sc.average!, min: sc.lowest!, label: `${region!.province} 최근 ${sc.months}개월` } : null}
                  models={supplyModels.map(m => ({ name: m.name, exclusiveArea: m.exclusiveArea, households: null }))}
                  defaultZone={guessZone(where)}
                  defaultOwnership={profile?.homeownership === 'ONE' ? 'ONE' : profile?.homeownership === 'MANY' ? 'MULTI' : 'NONE'}
                  zoneHint={`공고 지역 「${where.trim()}」`}
                />
                {me === null && (
                  <p className="cs-note" style={{ marginTop: 8 }}>
                    저장한 조건에 가점 항목이 없어 0점으로 보았습니다. <a href="/score">가점 계산</a>에서 내 점수를 넣어 보세요.
                  </p>
                )}
              </section>
            )
          })()}

          {/* 공공임대 입주 대기 — 임대 공고에만. 같은 동네 단지의 대기·퇴거 기록 */}
          {!isSample && isRental(property.housingType ?? '') && provinceOf(property) && (
            <WaitStatus
              province={provinceOf(property)}
              // 청약홈은 district=광역·region=시군구, LH 는 region=광역뿐이라 주소에서 시·군·구를 읽는다
              sigungu={
                property.district
                  ? property.region?.trim() || ''
                  : (property.address ?? '').split(/\s+/).find(w => /[시군구]$/.test(w) && w !== provinceOf(property)) ?? ''
              }
            />
          )}

          {/* 주변 생활 상권 — 좌표가 주소·공고명으로 찾은 자리일 때만. 지역 기준점이면 남의 동네를 보여 주게 된다 */}
          {!isSample &&
            property.lat !== null &&
            property.lng !== null &&
            (property.geoSource === 'ADDRESS' || property.geoSource === 'NAME') && (
              <section className="cs-sa-doc__sec">
                <NearbyStores lat={property.lat} lng={property.lng} approximate={property.geoSource === 'NAME'} />
              </section>
            )}
          {/* 지역 진단 — 시·군·구의 상대 위치(국토연구원 국토건강지수). 단지 평가가 아니다 */}
          {!isSample && FEATURES.regionHealth && (
            <section className="cs-sa-doc__sec">
              <RegionHealth id={property.id} />
            </section>
          )}
          {!isSample && (
            <section className="cs-sa-doc__sec">
              <TransitAccess id={property.id} />
            </section>
          )}
          {/* 출퇴근 대중교통(TransitRoutes · /api/transit)은 ODsay 키 인증이 통과하면 이 자리에 붙인다.
              2026-10-28 실측: 서버·Referer 유무와 관계없이 ApiKeyAuthFailed — 실패하는 버튼은 내보내지 않는다.
              4.0: 업무지구까지 직선거리는 주소로 찾은 좌표일 때만 적고, 경로 시간은 서비스가 답할 때만 붙인다 */}
          {!isSample && (
            <section className="cs-sa-doc__sec">
              <CommuteExplorer
                items={[
                  {
                    id: property.id,
                    name: property.name,
                    province: provinceOf(property),
                    lat: property.lat,
                    lng: property.lng,
                    geoSource: property.geoSource,
                  },
                ]}
              />
            </section>
          )}

          {/* 공식 일정 */}
          <section className="cs-sa-doc__sec">
            <h2 className="cs-sa-doc__h">공고 일정{isSample && ' · 예시 데이터'}</h2>
            <div className="cs-sa-doc__body">
              {/* 날짜를 읽는 일과 기간을 가늠하는 일은 다르다. 사람이 하려는 것은 뒤쪽이라
                  목록 위에 달력을 둔다 */}
              <NoticeCalendar marks={marksFrom(property, recommended)} />

              <ul className="cs-sa-sched">
                {official.map(t => (
                  <li key={t.id}>
                    <span className="cs-sa-sched__t">{t.title}</span>
                    <span className="cs-sa-sched__d cs-num" data-none={t.dueDate ? undefined : 'true'}>
                      {t.dueDate ?? '미정'}
                      {t.status === 'BLOCKED' && ' · 당첨 후 확인'}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="cs-sa-doc__note">
                시간대: 한국 표준시(Asia/Seoul).{isSample ? ' 예시 일정이며,' : ' 공고문에 적힌 날짜만 싣고,'}{' '}
                공개되지 않은 날짜는 &lsquo;공고 미공개&rsquo;로 표시합니다.
              </p>
            </div>
          </section>

          {/* 준비 권장일 */}
          <section className="cs-sa-doc__sec">
            <h2 className="cs-sa-doc__h">이렇게 준비하시면 좋아요</h2>
            <p className="cs-sa-doc__lead">공식 기한이 아니라 저희가 제안하는 준비 일정입니다.</p>
            <ul className="cs-sa-sched" data-kind="prep">
              {recommended.map(t => (
                <li key={t.id}>
                  <span className="cs-sa-sched__t">
                    {t.title}
                    {t.hint && <span className="cs-sa-sched__h">{t.hint}</span>}
                  </span>
                  <span className="cs-sa-sched__d cs-num" data-none={t.dueDate ? undefined : 'true'}>
                    {t.dueDate ?? '기준일 미정'}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* 원문 */}
          <section className="cs-sa-doc__sec">
            <h2 className="cs-sa-doc__h">공고 원문</h2>
            {property.sourceUrl ? (
              <a
                href={property.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="cs-btn cs-btn--ghost cs-btn--sm"
              >
                원문 보기 <span aria-hidden="true">↗</span>
                <span className="cs-sr">(새 창)</span>
              </a>
            ) : (
              <p className="cs-sa-doc__lead">
                {isSample
                  ? '이 공고는 예시 데이터라 연결할 원문이 없습니다. 실제 공고 연동 시 원문 링크를 함께 제공합니다.'
                  : '이 공고는 원문 링크가 공개되지 않았습니다. 공급기관 누리집에서 공고번호로 찾아 주세요.'}
              </p>
            )}
            <p className="cs-sa-doc__note">
              공급기관 {property.source} · 공고번호 {property.announcementId}
            </p>
          </section>

          {/* 다음 행동 */}
          <section className="cs-sa-cta cs-sa-cta--doc">
            {closed ? (
              <>
                <span className="cs-sa-kicker">Next</span>
                <h2 className="cs-sa-cta__t">이 공고는 접수가 마감됐어요</h2>
                <p className="cs-sa-cta__d">
                  같은 조건의 다른 후보를 다시 살펴보세요. 이메일 발송은 아직 연결 전입니다.
                </p>
                <div className="cs-sa-cta__acts">
                  <button
                    className="cs-btn cs-btn--primary"
                    onClick={() => gate.open({ kind: 'ALERT_NEW', propertyId: null })}
                  >
                    새 공고 알림 받기
                  </button>
                </div>
              </>
            ) : hasDeadlineAlert ? (
              <>
                <span className="cs-sa-kicker">Next</span>
                <h2 className="cs-sa-cta__t">마감 알림을 설정했어요</h2>
                <p className="cs-sa-cta__d">수신 설정을 저장했어요. 이메일 발송은 아직 연결 전입니다.</p>
                <div className="cs-sa-cta__acts">
                  <Link href="/saved" className="cs-btn cs-btn--ghost">
                    관심공고 보기
                  </Link>
                </div>
              </>
            ) : (
              <>
                <span className="cs-sa-kicker">Next</span>
                <h2 className="cs-sa-cta__t">이 공고 마감 알림 받기</h2>
                <p className="cs-sa-cta__d">
                  {property.applicationEnd
                    ? `접수 마감 ${property.applicationEnd} · 수신 설정만 저장하며 이메일 발송은 연결 전입니다.`
                    : '마감일이 미정입니다. 수신 설정만 저장하며 이메일 발송은 연결 전입니다.'}
                </p>
                <div className="cs-sa-cta__acts">
                  <button
                    className="cs-btn cs-btn--primary"
                    onClick={() =>
                      gate.open({ kind: 'ALERT_DEADLINE', propertyId: property.id, propertyName: property.name })
                    }
                  >
                    마감 알림 받기
                  </button>
                </div>
              </>
            )}
          </section>
        </article>
      </div>
    </div>
  )
}
