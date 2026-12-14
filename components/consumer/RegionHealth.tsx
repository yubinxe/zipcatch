'use client'

import { useEffect, useState } from 'react'
import { FEATURES } from '@/lib/features'
import type { DomainReading, Reading } from '@/lib/consumer/region-health'
import type { RegionHealthResponse } from '@/app/api/notices/[id]/region-health/route'

/**
 * 지역 진단 — 공고가 속한 시·군·구의 국토건강지수(국토연구원).
 *
 * 단지를 평가하지 않는다. 그 시·군·구가 전국 229곳 가운데 어디쯤 있는지를 10개 부문으로 보여 줄 뿐이다.
 * 시·군·구를 하나로 정하지 못하면(시·도만 아는 공고, 이름이 겹치는 구) 보이지 않는다 — 남의 지역 점수를
 * 붙이느니 비워 둔다.
 */

type State = { kind: 'loading' } | { kind: 'ok'; data: RegionHealthResponse } | { kind: 'error'; message: string }

const pct = (r: Reading) => Math.max(0, Math.min(100, r.score))

function delta(d: DomainReading | { r1: Reading | null; r2: Reading | null }): number | null {
  return d.r1 && d.r2 ? Math.round((d.r2.score - d.r1.score) * 10) / 10 : null
}

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(1)}`

/** 받침에 맞는 조사 — '재정건전성이' · '인구활력도가' */
function iGa(list: string[]): string {
  const last = list[list.length - 1] ?? ''
  const c = last.charCodeAt(last.length - 1) - 0xac00
  return c >= 0 && c <= 11171 && c % 28 !== 0 ? '이' : '가'
}

/** 분위 10 = 상위 10% */
const topShare = (decile: number) => `상위 ${(11 - decile) * 10}%`

function DomainRow({ d }: { d: DomainReading }) {
  const dv = delta(d)
  if (!d.r2) {
    return (
      <li className="rh-row" data-empty="true">
        <span className="rh-row__name">{d.name}</span>
        <span className="rh-row__none">자료 없음</span>
      </li>
    )
  }
  return (
    <li className="rh-row" data-decile={d.r2.decile}>
      <span className="rh-row__name">
        {d.name}
        <small className="cs-num">
          {d.years[1] && d.years[2] ? `${d.years[1]}→${d.years[2]}` : ''}
        </small>
      </span>
      <span
        className="rh-row__bar"
        role="img"
        aria-label={`${d.name} 2차 ${d.r2.score.toFixed(1)}점${d.r1 ? `, 1차 ${d.r1.score.toFixed(1)}점` : ''}`}
      >
        <i style={{ width: `${pct(d.r2)}%` }} />
        {d.r1 && <b className="rh-row__tick" style={{ left: `${pct(d.r1)}%` }} aria-hidden="true" />}
      </span>
      <span className="rh-row__val">
        <b className="cs-num">{d.r2.score.toFixed(1)}</b>
        <small className="cs-num">
          {d.r2.rank}위{dv !== null && <em data-dir={dv > 0 ? 'up' : dv < 0 ? 'down' : 'flat'}> · {signed(dv)}</em>}
        </small>
      </span>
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
  // 시·군·구를 정하지 못한 공고 — 자리를 접는다(이유는 응답에 있지만 화면에 빈 단락을 남기지 않는다)
  if (state.kind === 'ok' && (!state.data.available || !state.data.region)) return null

  const head = <h2 className="cs-sa-doc__h">이 지역의 생활 여건</h2>
  if (state.kind === 'loading') {
    return (
      <div className="rh" aria-busy="true">
        {head}
        <p className="rh-msg">국토연구원 국토건강지수에서 이 시·군·구를 찾는 중입니다.</p>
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

  const { region, source } = state.data
  const h = region!
  const r2 = h.ibp.r2!
  const dv = delta(h.ibp)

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
          <span className="rh-hero__k">국토건강지수</span>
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
              <dd className="cs-num" data-dir={dv > 0 ? 'up' : dv < 0 ? 'down' : 'flat'}>
                {signed(dv)}
              </dd>
            </div>
          )}
        </dl>
      </div>

      {h.strongest.length > 0 && (
        <p className="rh-sum">
          전국 안에서 상대적으로 <b>{h.strongest.join(' · ')}</b>
          {iGa(h.strongest)} 앞서고, <b>{h.weakest.join(' · ')}</b>
          {iGa(h.weakest)} 뒤처집니다.
        </p>
      )}

      <ol className="rh-list" aria-label="10대 부문 표준점수 — 막대는 2차, 세로 눈금은 1차">
        {h.domains.map(d => (
          <DomainRow key={d.code} d={d} />
        ))}
      </ol>
      <p className="rh-legend" aria-hidden="true">
        <span>
          <i className="rh-legend__bar" />
          2차 진단(2025 기준)
        </span>
        <span>
          <i className="rh-legend__tick" />
          1차 진단(2021 기준)
        </span>
      </p>

      <p className="rh-note">
        점수는 분석 시점 전국 229개 시·군·구 측정값을 0~100으로 옮긴 표준점수로, 절대 수준이 아니라 상대 위치입니다. 부문마다 자료 연도가
        다르고(막대 옆 연도), 1차와 2차의 차이도 상대 위치의 변화입니다. 시·군·구 평균이므로 이 단지의 입지 평가가 아니며, 일반구가 있는
        시는 시 전체로 잽니다.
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
