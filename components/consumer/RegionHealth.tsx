'use client'

import { useEffect, useId, useState, type CSSProperties } from 'react'
import { FEATURES } from '@/lib/features'
import type { DomainReading, IndicatorReading, Reading, RegionHealth as Health } from '@/lib/consumer/region-health'
import type { RegionHealthResponse } from '@/app/api/notices/[id]/region-health/route'

/**
 * 지역 진단 — 공고가 속한 시·군·구의 국토건강지수(국토연구원).
 *
 * 단지를 평가하지 않는다. 그 시·군·구가 전국 229곳 가운데 어디쯤 있는지를 10개 부문으로 보여 줄 뿐이다.
 * 한 줄마다 전국 229곳의 점수를 가는 눈금으로 깔고, 그 위에 이 지역(점)·1차(빈 고리)·같은 시·도 평균(금빛 눈금)을
 * 얹는다. 줄을 누르면 그 부문을 이루는 세부 지표와 원천 자료가 펼쳐진다.
 * 시·군·구를 하나로 정하지 못하면(시·도만 아는 공고, 이름이 겹치는 구) 보이지 않는다.
 */

type State = { kind: 'loading' } | { kind: 'ok'; data: RegionHealthResponse } | { kind: 'error'; message: string }

const clamp = (n: number) => Math.max(0, Math.min(100, n))
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(1)}`
const diff = (a: Reading | null, b: Reading | null) => (a && b ? Math.round((b.score - a.score) * 10) / 10 : null)
const dirOf = (n: number | null) => (n === null ? undefined : n > 0 ? 'up' : n < 0 ? 'down' : 'flat')
/** 분위 10 = 상위 10% */
const topShare = (decile: number) => `상위 ${(11 - decile) * 10}%`

/** 받침에 맞는 조사 — '재정건전성이' · '인구활력도가' */
function iGa(list: string[]): string {
  const last = list[list.length - 1] ?? ''
  const c = last.charCodeAt(last.length - 1) - 0xac00
  return c >= 0 && c <= 11171 && c % 28 !== 0 ? '이' : '가'
}

/** 전국 229곳의 점수 눈금 — 한 장의 SVG. 세로선은 늘어나도 굵기가 그대로다 */
function Ticks({ dist }: { dist: number[] }) {
  return (
    <svg className="rh-strip__ticks" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {dist.map((v, i) => (
        <line key={i} x1={clamp(v)} x2={clamp(v)} y1="1" y2="9" vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  )
}

interface StripProps {
  label: string
  dist: number[]
  r1: Reading | null
  r2: Reading
  sidoMean: number | null
  nationalMedian: number | null
  sidoName: string
  large?: boolean
}

function Strip({ label, dist, r1, r2, sidoMean, nationalMedian, sidoName, large }: StripProps) {
  const tipId = useId()
  return (
    <span
      className="rh-strip"
      data-large={large ? 'true' : undefined}
      tabIndex={0}
      role="img"
      aria-label={`${label}: 전국 ${dist.length}곳 중 ${r2.rank}위, ${r2.score.toFixed(1)}점`}
      aria-describedby={tipId}
      style={{ '--x': `${clamp(r2.score)}%` } as CSSProperties}
    >
      <Ticks dist={dist} />
      {nationalMedian !== null && <i className="rh-strip__med" style={{ left: `${clamp(nationalMedian)}%` }} aria-hidden="true" />}
      {sidoMean !== null && <i className="rh-strip__sido" style={{ left: `${clamp(sidoMean)}%` }} aria-hidden="true" />}
      {r1 && <i className="rh-strip__r1" style={{ left: `${clamp(r1.score)}%` }} aria-hidden="true" />}
      <i className="rh-strip__me" style={{ left: `${clamp(r2.score)}%` }} aria-hidden="true" />
      <span className="rh-tip" role="tooltip" id={tipId}>
        <b>{label}</b>
        <span>
          이 지역 <em className="cs-num">{r2.score.toFixed(1)}</em> · {r2.rank}위/{dist.length}
        </span>
        {r1 && (
          <span>
            1차 <em className="cs-num">{r1.score.toFixed(1)}</em>
          </span>
        )}
        {sidoMean !== null && (
          <span>
            {sidoName} 평균 <em className="cs-num">{sidoMean.toFixed(1)}</em>
          </span>
        )}
        {nationalMedian !== null && (
          <span>
            전국 중앙값 <em className="cs-num">{nationalMedian.toFixed(1)}</em>
          </span>
        )}
      </span>
    </span>
  )
}

function Indicator({ x }: { x: IndicatorReading }) {
  const dv = diff(x.r1, x.r2)
  return (
    <li className="rh-ind">
      <div className="rh-ind__head">
        <span className="rh-ind__name">
          {x.name}
          {x.lowerIsBetter && <small className="rh-ind__dir">낮을수록 좋은 지표</small>}
        </span>
        {x.r2 ? (
          <span className="rh-ind__val">
            <b className="cs-num">{x.r2.score.toFixed(1)}</b>
            <small className="cs-num">
              {x.r2.rank}위{dv !== null && <em data-dir={dirOf(dv)}> · {signed(dv)}</em>}
            </small>
          </span>
        ) : (
          <span className="rh-ind__val rh-ind__val--none">자료 없음</span>
        )}
      </div>
      {x.r2 && (
        <span className="rh-ind__bar" aria-hidden="true">
          <i style={{ width: `${clamp(x.r2.score)}%` }} />
        </span>
      )}
      {x.source && (
        <p className="rh-ind__src">
          {x.source}
          {x.years[2] ? <span className="cs-num"> · {x.years[1] ? `${x.years[1]}→` : ''}{x.years[2]}</span> : null}
        </p>
      )}
    </li>
  )
}

function DomainRow({ d, h }: { d: DomainReading; h: Health }) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const dv = diff(d.r1, d.r2)
  if (!d.r2) {
    return (
      <li className="rh-row" data-empty="true">
        <span className="rh-row__name">{d.name}</span>
        <span className="rh-row__none">자료 없음</span>
      </li>
    )
  }
  const vsSido = d.sidoMean !== null ? Math.round((d.r2.score - d.sidoMean) * 10) / 10 : null
  return (
    <li className="rh-row" data-open={open ? 'true' : undefined}>
      <div className="rh-row__line">
        <button
          type="button"
          className="rh-row__name"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(o => !o)}
        >
          <span>{d.name}</span>
          <small className="cs-num">
            {d.years[1] && d.years[2] ? `${d.years[1]}→${d.years[2]}` : ''} · 세부 {d.indicators.length}
          </small>
        </button>
        <Strip
          label={d.name}
          dist={d.dist}
          r1={d.r1}
          r2={d.r2}
          sidoMean={d.sidoMean}
          nationalMedian={d.nationalMedian}
          sidoName={h.sido.name}
        />
        <span className="rh-row__val">
          <b className="cs-num">{d.r2.score.toFixed(1)}</b>
          <small className="cs-num">
            {d.r2.rank}위{dv !== null && <em data-dir={dirOf(dv)}> · {signed(dv)}</em>}
          </small>
        </span>
      </div>
      <div className="rh-row__panel" id={panelId} hidden={!open}>
        {vsSido !== null && (
          <p className="rh-row__ctx">
            {h.sido.name} {h.sido.count}곳 평균보다 <b className="cs-num">{signed(vsSido)}</b>
            {d.nationalMedian !== null && (
              <>
                , 전국 중앙값보다 <b className="cs-num">{signed(Math.round((d.r2.score - d.nationalMedian) * 10) / 10)}</b>
              </>
            )}
          </p>
        )}
        <ul className="rh-inds">
          {d.indicators.map(x => (
            <Indicator key={x.code} x={x} />
          ))}
        </ul>
      </div>
    </li>
  )
}

export default function RegionHealth({ id }: { id: string }) {
  const [state, setState] = useState<State>({ kind: 'loading' })

  useEffect(() => {
    if (!FEATURES.regionHealth) return
    const ac = new AbortController()
    fetch(`/api/notices/${id}/region-health`, { signal: ac.signal })
      .then(async r => {
        const j = await r.json().catch(() => null)
        if (!r.ok || !j) {
          setState({
            kind: 'error',
            message:
              j?.code === 'SOURCE_UNAVAILABLE'
                ? '국토연구원 자료에 지금 닿지 못했습니다. 잠시 뒤 다시 열어 주세요.'
                : '지역 진단을 불러오지 못했습니다.',
          })
          return
        }
        setState({ kind: 'ok', data: j as RegionHealthResponse })
      })
      .catch(e => {
        if ((e as Error).name !== 'AbortError') setState({ kind: 'error', message: '지역 진단을 불러오지 못했습니다.' })
      })
    return () => ac.abort()
  }, [id])

  if (!FEATURES.regionHealth) return null
  // 시·군·구를 정하지 못한 공고 — 자리를 접는다
  if (state.kind === 'ok' && (!state.data.available || !state.data.region?.ibp.r2)) return null

  const head = <h2 className="cs-sa-doc__h">이 지역의 생활 여건</h2>
  if (state.kind === 'loading') {
    return (
      <div className="rh" aria-busy="true">
        {head}
        <p className="rh-msg">국토연구원 국토건강지수에서 이 시·군·구를 찾는 중입니다.</p>
        <div className="rh-skel" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      </div>
    )
  }
  if (state.kind === 'error') {
    return (
      <div className="rh">
        {head}
        <p className="rh-msg">{state.message}</p>
      </div>
    )
  }

  const { source } = state.data
  const h = state.data.region!
  const r2 = h.ibp.r2!
  const dv = diff(h.ibp.r1, r2)

  return (
    <div className="rh">
      {head}
      <p className="rh-lead">
        <strong>{h.cityKey}</strong>
        {h.via && <span className="rh-lead__by"> · {h.via}</span>}
        {h.matchedBy === 'REGION_NAME' && <span className="rh-lead__by"> · 공고의 시·군·구 이름으로 찾음</span>}
      </p>

      <div className="rh-hero">
        <div className="rh-hero__score">
          <span className="rh-hero__k">국토건강지수 · 2차 진단</span>
          <b className="cs-num">{r2.score.toFixed(1)}</b>
          <span className="rh-hero__unit">/ 100</span>
        </div>
        <dl className="rh-hero__facts">
          <div>
            <dt>전국 순위</dt>
            <dd className="cs-num">
              {r2.rank}
              <small> / {h.total}</small>
            </dd>
          </div>
          <div>
            <dt>위치</dt>
            <dd>{topShare(r2.decile)}</dd>
          </div>
          {dv !== null && (
            <div>
              <dt>1차 대비</dt>
              <dd className="cs-num" data-dir={dirOf(dv)}>
                {signed(dv)}
              </dd>
            </div>
          )}
          {h.ibp.sidoMean !== null && (
            <div>
              <dt>{h.sido.name} 평균</dt>
              <dd className="cs-num">{h.ibp.sidoMean.toFixed(1)}</dd>
            </div>
          )}
        </dl>
        <div className="rh-hero__strip">
          <Strip
            label="국토건강지수(종합)"
            dist={h.ibp.dist}
            r1={h.ibp.r1}
            r2={r2}
            sidoMean={h.ibp.sidoMean}
            nationalMedian={h.ibp.nationalMedian}
            sidoName={h.sido.name}
            large
          />
          <span className="rh-axis cs-num" aria-hidden="true">
            <span>0</span>
            <span>50</span>
            <span>100</span>
          </span>
        </div>
      </div>

      {h.strongest.length > 0 && (
        <p className="rh-sum">
          전국 안에서 상대적으로 <b>{h.strongest.join(' · ')}</b>
          {iGa(h.strongest)} 앞서고, <b>{h.weakest.join(' · ')}</b>
          {iGa(h.weakest)} 뒤처집니다.
        </p>
      )}

      <ol className="rh-list" aria-label="10대 부문 — 줄을 누르면 세부 지표가 펼쳐집니다">
        {h.domains.map(d => (
          <DomainRow key={d.code} d={d} h={h} />
        ))}
      </ol>
      <p className="rh-legend" aria-hidden="true">
        <span>
          <i className="rh-key rh-key--me" />이 지역(2차)
        </span>
        <span>
          <i className="rh-key rh-key--r1" />
          1차
        </span>
        <span>
          <i className="rh-key rh-key--sido" />
          {h.sido.name} 평균
        </span>
        <span>
          <i className="rh-key rh-key--tick" />
          전국 {h.total}곳
        </span>
      </p>

      {h.peers.length > 0 && (
        <div className="rh-peers">
          <h3 className="rh-peers__h">10개 부문의 결이 닮은 지역</h3>
          <ul>
            {h.peers.map(p => (
              <li key={p.sigCode}>
                <span>{p.cityKey}</span>
                {p.score !== null && <b className="cs-num">{p.score.toFixed(1)}</b>}
              </li>
            ))}
          </ul>
          <p className="rh-peers__note">부문 점수의 차이가 가장 작은 순서입니다. 같은 값이라는 뜻은 아닙니다.</p>
        </div>
      )}

      <p className="rh-note">
        점수는 분석 시점 전국 229개 시·군·구 측정값을 0~100으로 옮긴 표준점수로, 절대 수준이 아니라 상대 위치입니다. 낮을수록 좋은
        지표도 점수는 높을수록 좋게 환산돼 있습니다. 부문마다 자료 연도가 다르고, 1차와 2차의 차이도 상대 위치의 변화입니다. 시·군·구
        평균이므로 이 단지의 입지 평가가 아니며, 일반구가 있는 시는 시 전체로 잽니다.
      </p>
      <p className="rh-src">
        출처:{' '}
        <a href={source.url} target="_blank" rel="noopener noreferrer">
          {source.publisher} 「{source.name}」
        </a>
        , 10대 부문 동일 가중.
      </p>
    </div>
  )
}
