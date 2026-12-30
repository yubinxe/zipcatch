'use client'

import type { RegionHealth } from '@/lib/consumer/region-health'

/**
 * 비교표의 지역 진단 — 고른 공고들의 시·군·구를 10개 부문으로 나란히.
 *
 * 줄마다 가장 높은 칸만 굵게 둔다(색으로 순위를 칠하지 않는다). 시·군·구를 정하지 못한 공고는 열에 남기되
 * 칸을 비우고 이유를 적는다. 둘 이상이 같은 시·군·구면 같은 숫자가 되므로 그렇다고 적는다.
 */
export interface RegionColumn {
  id: string
  name: string
  region: RegionHealth | null
}

const short = (cityKey: string) => cityKey.split(' ').slice(-1)[0]

export default function RegionHealthCompare({ columns }: { columns: RegionColumn[] }) {
  const usable = columns.filter(c => c.region?.ibp.r2)
  if (usable.length < 2) return null
  const base = usable[0].region!
  const rows: { code: string; name: string; pick: (r: RegionHealth) => number | null }[] = [
    { code: 'IBP', name: '종합', pick: r => r.ibp.r2?.score ?? null },
    ...base.domains.map(d => ({
      code: d.code,
      name: d.name,
      pick: (r: RegionHealth) => r.domains.find(x => x.code === d.code)?.r2?.score ?? null,
    })),
  ]
  const sameSig = new Set(usable.map(c => c.region!.sigCode)).size < usable.length

  return (
    <section className="cs-battle rhc" aria-label="지역 진단 나란히">
      <h2 className="cs-battle__t">지역 진단 나란히</h2>
      <p className="rhc-lead">국토연구원 국토건강지수 2차(2025 기준) — 공고가 속한 시·군·구의 전국 229곳 중 상대 위치입니다.</p>
      <div className="rhc-scroll">
        <table className="rhc-t">
          <thead>
            <tr>
              <th scope="col">부문</th>
              {columns.map(c => (
                <th scope="col" key={c.id}>
                  <span className="rhc-t__sig">{c.region ? short(c.region.cityKey) : '시·군·구 미확정'}</span>
                  <span className="rhc-t__nm">{c.name}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const vals = columns.map(c => (c.region ? row.pick(c.region) : null))
              const nums = vals.filter((v): v is number => v !== null)
              const top = nums.length >= 2 ? Math.max(...nums) : null
              const tied = top !== null && nums.filter(v => v === top).length === nums.length
              return (
                <tr key={row.code} data-total={row.code === 'IBP' ? 'true' : undefined}>
                  <th scope="row">{row.name}</th>
                  {vals.map((v, i) => (
                    <td key={columns[i].id} data-top={v !== null && v === top && !tied ? 'true' : undefined}>
                      {v === null ? (
                        <span className="rhc-t__none">—</span>
                      ) : (
                        <>
                          <b className="cs-num">{v.toFixed(1)}</b>
                          <span className="rhc-t__bar" aria-hidden="true">
                            <i style={{ width: `${Math.max(0, Math.min(100, v))}%` }} />
                          </span>
                          {v === top && !tied && <span className="cs-sr-only">이 줄에서 가장 높음</span>}
                        </>
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="rhc-note">
        굵은 숫자가 그 줄에서 가장 높습니다.
        {sameSig && ' 같은 시·군·구에 속한 공고는 같은 값입니다.'} 단지 평가가 아니라 시·군·구 평균의 상대 위치이며, 부문마다 자료 연도가
        다릅니다.
      </p>
    </section>
  )
}
