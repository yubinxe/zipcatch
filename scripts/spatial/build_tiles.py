#!/usr/bin/env python3
"""
동네 공간 자산 만들기 — 방문자가 누를 때 바깥 지도 서버에 묻지 않도록, 미리 만들어 정적 파일로 둔다.

  원천   Protomaps Basemap 일일 빌드(OpenStreetMap 파생, ODbL 1.0) — PMTiles 를 HTTP 범위 요청으로 읽는다.
         전 세계 파일(약 140GB)을 내려받지 않고 필요한 z15 타일만 읽는다.
         빌드 날짜는 실행할 때 고른다(--build auto) — 날짜를 박아 두면 그 빌드가 배포에서 내려가는 날
         (Protomaps 보관: 지난 일주일 전부, 그 뒤로는 주간 빌드만) 404 가 되고, 그때부터 새 타일을 하나도 못 만든다.
         2026-12-04 이후 spatial-tiles 워크플로가 매일 실패한 원인이 이것이었다(20261113 만료).
  단위   z15 웹 메르카토르 타일(한국에서 가로세로 약 1km). 인접 공고는 같은 타일을 함께 쓴다.
         공고 id 와 공간 자산 id(15/x/y)는 따로다.
  정제   타일 경계로 자르기(가장자리 겹침 제거) · 형상 바로잡기(make_valid) · 0.25m 단순화
         · 아주 작은 조각 버리기 · 높이는 0 초과 600m 미만의 수치만(그 밖은 높이 없음 → 바닥 윤곽)
  출력   public/spatial/<version>/15/<x>/<y>.json · public/spatial/<version>/manifest.json

원천 시점
  한 버전(<version>) 안의 타일은 언제나 같은 원천 빌드 하나에서 나온다(매니페스트의 build).
  - 매니페스트의 build 를 아직 받을 수 있으면 그 빌드를 그대로 써서 빠진 타일만 채운다 — 있는 타일은 다시 만들지 않는다.
  - 그 빌드가 배포에서 내려갔으면(--build auto 로 고른 최신 빌드와 다르면) 그 버전의 타일을 전부 새 원천으로 다시 만든다.
    이때 한 장이라도 실패하면 매니페스트를 쓰지 않고 실패로 멈춘다 — 두 원천 시점이 섞인 버전을 만들지 않는다.
    새 원천에 그 자리 자료가 아예 없으면 예전 타일은 지운다(남기면 원천이 둘이 된다).
    매니페스트의 build 를 그대로 --build 로 넘겼는데 그것이 내려갔으면, 멈추지 않고 최신 빌드로 대신하고 경고를 남긴다
    (워크플로가 매니페스트 값을 넘기는 구조라 여기서 멈추면 매일 같은 실패만 쌓인다).
    사람이 다른 날짜를 정해 넘겼는데 없으면, 추측하지 않고 쓸 수 있는 날짜를 알려 주고 멈춘다.
    (--only-missing 을 주면 섞이는 것을 알면서 빠진 타일만 채운다. 복구용.)
  - 원천 시점 자체를 바꾸지 않고 새 판을 옆에 두고 싶으면 --version v2 로 만들고 앱의 매니페스트 import 를 함께 옮긴다.

필요한 자리: 운영 공개 API(/api/notices/map?range=all)의 공고 가운데 위치 등급이 필지·주소·공고명인 것.
공고명 좌표는 범위가 넓어 반경 600m, 그 밖 450m 를 덮는다(화면의 불확실 범위와 같다). 이미 있는 타일은 다시 만들지 않는다(--force 로 다시).

실행
  python3 -m venv .venv && .venv/bin/pip install pmtiles mapbox-vector-tile shapely requests
  .venv/bin/python scripts/spatial/build_tiles.py --build auto          # 지금 받을 수 있는 최신 원천으로
  .venv/bin/python scripts/spatial/build_tiles.py --build 20261208      # 날짜를 정해서(받을 수 없으면 이유를 적고 멈춘다)
  .venv/bin/python scripts/spatial/build_tiles.py --verify              # 만들지 않고 매니페스트↔파일 검사만(네트워크 없음)
"""
import argparse, gzip, json, math, os, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta

import requests
import mapbox_vector_tile as mvt
from pmtiles.reader import Reader
from shapely.geometry import shape, Polygon, MultiPolygon, LineString, MultiLineString, GeometryCollection
from shapely.validation import make_valid

Z = 15
EXTENT = 4096
ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'spatial')
HOST = 'https://build.protomaps.com'
# Protomaps 가 공개하는 일일 빌드 색인 — 어떤 날짜를 지금 받을 수 있는지 여기서 먼저 본다
INDEX = 'https://build-metadata.protomaps.dev/builds.json'
MAJOR = {'highway', 'major_road'}
MINOR = {'minor_road'}
PARK = {'park', 'forest', 'wood', 'grass', 'garden', 'nature_reserve', 'recreation_ground', 'golf_course', 'cemetery', 'meadow', 'village_green'}
# 일반 지역 고정 좌표(고덕강일 3단지 현장 기준점 — lib/consumer/sites/godeok-gangil-3.ts 의 origin)
EXTRA = [{'id': 'godeok-gangil-3', 'lat': 37.5724007, 'lng': 127.1701512, 'provenance': 'PARCEL_CONFIRMED'}]


def pmtiles_url(build):
    return f'{HOST}/{build}.pmtiles'


def build_index(sess):
    """색인에 실린 빌드 날짜 — 오래된 것부터. 못 읽으면 빈 목록(그때는 날짜를 거꾸로 확인한다)."""
    try:
        r = sess.get(INDEX, timeout=30)
        r.raise_for_status()
        return sorted(
            d for d in (str(x.get('key', ''))[:-len('.pmtiles')] for x in r.json() if str(x.get('key', '')).endswith('.pmtiles'))
            if len(d) == 8 and d.isdigit()
        )
    except Exception as e:
        print(f'warn: 빌드 색인을 읽지 못했습니다({e}) — 날짜를 거꾸로 확인합니다', file=sys.stderr)
        return []


def serves(sess, build):
    """그 날짜 파일이 실제로 받아지는가 — 한 바이트만 요청해 본다(404 면 내려간 빌드)."""
    try:
        r = sess.get(pmtiles_url(build), headers={'Range': 'bytes=0-0'}, timeout=30)
        return r.status_code in (200, 206)
    except Exception:
        return False


def candidates(sess):
    """받아 볼 만한 날짜 — 최신부터. 색인을 못 읽었으면 오늘부터 30일을 거꾸로."""
    dates = build_index(sess)
    if dates:
        return list(reversed(dates))
    today = datetime.now(timezone.utc).date()
    return [(today - timedelta(days=i)).strftime('%Y%m%d') for i in range(30)]


def resolve_build(sess, want, pinned=None):
    """이번에 쓸 원천 빌드 날짜. want 가 auto/빈 값이면 지금 받을 수 있는 최신 빌드.

    want 가 이 버전의 원천 시점(pinned = 매니페스트의 build)인데 그 빌드가 배포에서 내려갔다면,
    최신 빌드로 대신하고 대신했다고 크게 알린다. 워크플로가 매니페스트의 build 를 그대로 넘기는
    구조라 여기서 멈추면 매일 같은 실패만 쌓이고 새 타일은 하나도 못 만든다(2026-12-04 실제).
    사람이 다른 날짜를 정해 넘겼는데 그 빌드가 없으면, 추측하지 않고 쓸 수 있는 날짜를 알려 주고 멈춘다.
    """
    if want and want != 'auto':
        if not (len(want) == 8 and want.isdigit()):
            raise SystemExit(f'--build 은 YYYYMMDD 또는 auto 입니다: {want}')
        if serves(sess, want):
            return want, None
        if pinned and want == pinned:
            for d in candidates(sess):
                if serves(sess, d):
                    return d, f'매니페스트의 원천 빌드 {pinned} 이(가) 배포에서 내려갔습니다(404) — {d} 로 이 버전 타일을 다시 만듭니다.'
            raise SystemExit(f'원천 빌드 {want} 이(가) 내려갔고, 받을 수 있는 다른 빌드도 찾지 못했습니다 — Protomaps 배포 상태를 확인하세요.')
        usable = [d for d in candidates(sess) if serves(sess, d)][:3]
        raise SystemExit(
            f'원천 빌드 {want} 은(는) 더 이상 배포되지 않습니다(Protomaps 보관 기간이 지났습니다). '
            f"지금 받을 수 있는 빌드: {', '.join(usable) or '없음'} — --build auto 로 최신 빌드를 쓰세요."
        )
    for d in candidates(sess):
        if serves(sess, d):
            return d, None
    raise SystemExit('지금 받을 수 있는 Protomaps 빌드를 찾지 못했습니다 — 배포 상태를 확인하세요.')


def read_manifest(path):
    try:
        with open(path) as fh:
            return json.load(fh)
    except Exception:
        return None


def walk_tiles(root):
    """이 버전 폴더에 실제로 있는 타일 열쇠('15/x/y')"""
    d = os.path.join(root, str(Z))
    if not os.path.isdir(d):
        return set()
    return {
        f'{Z}/{x}/{os.path.splitext(f)[0]}'
        for x in os.listdir(d) if os.path.isdir(os.path.join(d, x))
        for f in os.listdir(os.path.join(d, x)) if f.endswith('.json')
    }


def verify(version):
    """매니페스트 ↔ 파일 ↔ 타일 형식이 서로 맞는지 검사한다(바깥 서버를 부르지 않는다 — CI·손 검사용)."""
    root = os.path.join(ROOT, version)
    m = read_manifest(os.path.join(root, 'manifest.json'))
    out = {'version': version, 'ok': False, 'problems': []}
    if not m:
        out['problems'].append('매니페스트가 없습니다: ' + os.path.join(root, 'manifest.json'))
        print(json.dumps(out, ensure_ascii=False))
        return 1
    listed = set(m.get('tiles') or [])
    on_disk = walk_tiles(root)
    if listed - on_disk:
        out['problems'].append(f'목록에 있으나 파일이 없음 {len(listed - on_disk)}개: {sorted(listed - on_disk)[:3]}')
    if on_disk - listed:
        out['problems'].append(f'파일이 있으나 목록에 없음 {len(on_disk - listed)}개: {sorted(on_disk - listed)[:3]}')
    bad = []
    for k in sorted(listed & on_disk):
        try:
            with open(os.path.join(root, *k.split('/')) + '.json') as fh:
                t = json.load(fh)
        except Exception as e:
            bad.append(f'{k}({e})')
            continue
        if not (
            t.get('v') == 1 and t.get('z') == Z and t.get('extent') == EXTENT
            and f"{Z}/{t.get('x')}/{t.get('y')}" == k
            and all(isinstance(t.get(f), list) for f in ('b', 'r', 'w', 'p'))
        ):
            bad.append(k)
    if bad:
        out['problems'].append(f'형식이 어긋난 타일 {len(bad)}개: {bad[:3]}')
    if not m.get('build'):
        out['problems'].append('매니페스트에 원천 build 가 없습니다 — 이 버전의 원천 시점을 알 수 없습니다')
    out.update({
        'ok': not out['problems'], 'build': m.get('build'), 'source': m.get('source'),
        'tiles': len(listed), 'files': len(on_disk),
    })
    print(json.dumps(out, ensure_ascii=False))
    return 0 if out['ok'] else 1


def tile_of(lat, lng, z=Z):
    n = 2 ** z
    x = int((lng + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return x, y


def cover(lat, lng, r_m, z=Z):
    dlat = r_m / 110540
    dlng = r_m / (111320 * math.cos(math.radians(lat)))
    x0, y0 = tile_of(lat + dlat, lng - dlng, z)
    x1, y1 = tile_of(lat - dlat, lng + dlng, z)
    return {(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)}


def polys(g):
    if g.is_empty:
        return []
    if isinstance(g, Polygon):
        return [g]
    if isinstance(g, (MultiPolygon, GeometryCollection)):
        return [p for gg in g.geoms for p in polys(gg)]
    return []


def lines(g):
    if g.is_empty:
        return []
    if isinstance(g, LineString):
        return [g]
    if isinstance(g, (MultiLineString, GeometryCollection)):
        return [l for gg in g.geoms for l in lines(gg)]
    return []


def flat(coords):
    out = []
    for x, y in coords:
        out += [int(round(x)), int(round(y))]
    return out


def ring_list(p):
    # 바깥 고리 + 구멍 — 시작점=끝점 중복은 뺀다
    rs = [flat(list(p.exterior.coords)[:-1])]
    for h in p.interiors:
        c = list(h.coords)[:-1]
        if len(c) >= 3:
            rs.append(flat(c))
    return rs


def clean_poly(geom, min_area=4.0):
    g = make_valid(geom) if not geom.is_valid else geom
    g = g.intersection(BOX)
    out = []
    for p in polys(g):
        p = p.simplify(1.0, preserve_topology=True)
        if p.is_empty or p.area < min_area or len(p.exterior.coords) < 4:
            continue
        out.append(p)
    return out


BOX = Polygon([(0, 0), (EXTENT, 0), (EXTENT, EXTENT), (0, EXTENT)])


def height_of(props):
    h = props.get('height')
    if isinstance(h, (int, float)) and math.isfinite(h) and 0 < h < 600:
        return round(float(h), 1)
    return None


def process(raw):
    t = mvt.decode(raw, default_options={'y_coord_down': True})
    out = {'b': [], 'r': [], 'w': [], 'p': []}
    seen = set()
    for f in t.get('buildings', {}).get('features', []):
        if f['geometry']['type'] not in ('Polygon', 'MultiPolygon'):
            continue
        h = height_of(f.get('properties', {}))
        for p in clean_poly(shape(f['geometry'])):
            key = (round(p.centroid.x), round(p.centroid.y), round(p.area))
            if key in seen:  # 같은 건물이 두 번 실린 경우
                continue
            seen.add(key)
            out['b'].append([h, ring_list(p)])
    for f in t.get('roads', {}).get('features', []):
        kind = f.get('properties', {}).get('kind')
        if kind not in MAJOR and kind not in MINOR:
            continue
        g = shape(f['geometry']).intersection(BOX)
        for l in lines(g):
            l = l.simplify(1.0)
            if l.length < 4:
                continue
            out['r'].append([1 if kind in MAJOR else 0, flat(l.coords)])
    for f in t.get('water', {}).get('features', []):
        if f['geometry']['type'] in ('Polygon', 'MultiPolygon'):
            for p in clean_poly(shape(f['geometry']), 16):
                out['w'].append(ring_list(p))
    for f in t.get('landuse', {}).get('features', []):
        if f.get('properties', {}).get('kind') in PARK and f['geometry']['type'] in ('Polygon', 'MultiPolygon'):
            for p in clean_poly(shape(f['geometry']), 16):
                out['p'].append(ring_list(p))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--build', default='auto', help='Protomaps 일일 빌드 날짜(YYYYMMDD) 또는 auto — auto 면 지금 받을 수 있는 최신 빌드')
    ap.add_argument('--version', default='v1')
    ap.add_argument('--api', default='https://zipcatch.vercel.app/api/notices/map?range=all')
    ap.add_argument('--pins', help='공고 좌표 JSON 파일({"pins":[…]}) — 주면 --api 를 부르지 않는다(시험·오프라인용)')
    ap.add_argument('--force', action='store_true', help='있는 타일도 다시 만든다')
    ap.add_argument('--only-missing', action='store_true', help='원천 빌드가 바뀌어도 있는 타일은 두고 빠진 타일만 만든다(한 버전에 두 원천 시점이 섞인다 — 복구용)')
    ap.add_argument('--verify', action='store_true', help='만들지 않고 매니페스트와 타일 파일이 맞는지만 검사한다')
    a = ap.parse_args()

    if a.verify:
        return verify(a.version)

    local = threading.local()

    def sess():
        if not hasattr(local, 's'):
            local.s = requests.Session()
            local.s.headers['User-Agent'] = 'zipcatch-spatial-build/1.0 (+https://zipcatch.vercel.app)'
        return local.s

    root = os.path.join(ROOT, a.version)
    prev = read_manifest(os.path.join(root, 'manifest.json')) or {}
    build, substituted = resolve_build(sess(), a.build, prev.get('build'))
    if substituted:
        # 매니페스트가 가리키던 원천이 내려가 최신 빌드로 대신했다 — 실행 화면과 요약에 남긴다
        print(f'::warning title=원천 빌드 대체::{substituted}')
        print(f'warn: {substituted}', file=sys.stderr)
        if os.environ.get('GITHUB_STEP_SUMMARY'):
            with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as fh:
                fh.write(f'### 원천 빌드 대체\n\n{substituted}\n')
    url = pmtiles_url(build)

    def get(off, ln):
        for i in range(4):
            try:
                r = sess().get(url, headers={'Range': f'bytes={off}-{off + ln - 1}'}, timeout=60)
                r.raise_for_status()
                return r.content
            except Exception:
                if i == 3:
                    raise
                time.sleep(2 ** i)

    rd = Reader(get)
    meta = rd.metadata()
    s = sess()

    # 이 버전의 원천 시점이 달라졌으면(또는 알 수 없으면) 그 버전 타일을 전부 새 원천으로 다시 만든다
    refresh = bool(prev) and prev.get('build') != build and not a.only_missing

    def fetch_pins():
        # 운영 공개 API — 잠깐의 5xx·시간 초과로 하루를 잃지 않게 몇 번 다시 물어본다.
        # (2026-12-09 수동 실행에서 200 이 아닌 응답을 받고 'pins' 가 없어 KeyError 로 죽었다)
        why = '아직 묻지 못함'
        for i in range(4):
            try:
                r = s.get(a.api, timeout=90)
                if r.status_code == 200:
                    body = r.json()
                    if isinstance(body.get('pins'), list):
                        return body['pins']
                    why = '200 이지만 pins 없음: ' + json.dumps(body, ensure_ascii=False)[:200]
                else:
                    why = f'HTTP {r.status_code}: {r.text[:200]}'
            except Exception as e:
                why = f'{type(e).__name__}: {e}'
            if i < 3:
                time.sleep(2 ** (i + 1))
        raise SystemExit(f'공고 좌표를 읽지 못했습니다 — {a.api} ({why})')

    pins = json.load(open(a.pins))['pins'] if a.pins else fetch_pins()
    need = {}
    for p in pins + EXTRA:
        pv = p.get('provenance')
        if pv not in ('PARCEL_CONFIRMED', 'ADDRESS_GEOCODED', 'NAME_GEOCODED'):
            continue
        r = 600 if pv == 'NAME_GEOCODED' else 450
        for xy in cover(p['lat'], p['lng'], r):
            need.setdefault(xy, []).append(p['id'])

    os.makedirs(root, exist_ok=True)
    targets = set(need)
    if refresh:
        # 다시 만들 대상은 '지금 필요한 자리'뿐 아니라 이 버전에 이미 있는 타일 전부 — 좌표가 바뀌어 덜 필요해진 타일도 원천은 하나여야 한다
        targets |= {(int(k.split('/')[1]), int(k.split('/')[2])) for k in walk_tiles(root)}
    counts = {'made': 0, 'skipped': 0, 'empty': 0, 'dropped': 0, 'failed': 0}
    failures = []
    lock = threading.Lock()

    def one(xy):
        x, y = xy
        path = os.path.join(root, str(Z), str(x), f'{y}.json')
        if not refresh and os.path.exists(path) and not a.force:
            k = 'skipped'
        else:
            try:
                raw = Reader(get).get(Z, x, y)
                if not raw:
                    k = 'empty'
                    # 전체 재생성인데 새 원천에 이 자리가 없다 — 예전 원천의 타일을 남기면 한 버전이 두 시점으로 갈라진다
                    if refresh and os.path.exists(path):
                        os.remove(path)
                        k = 'dropped'
                else:
                    if raw[:2] == b'\x1f\x8b':
                        raw = gzip.decompress(raw)
                    body = {'v': 1, 'z': Z, 'x': x, 'y': y, 'extent': EXTENT, **process(raw)}
                    os.makedirs(os.path.dirname(path), exist_ok=True)
                    with open(path, 'w') as fh:
                        json.dump(body, fh, separators=(',', ':'))
                    k = 'made'
            except Exception as e:
                print('fail', x, y, e, file=sys.stderr)
                k = 'failed'
                with lock:
                    failures.append(f'{x}/{y}: {e}')
        with lock:
            counts[k] += 1

    # 원천 서버에 무리를 주지 않게 동시 요청은 여섯까지
    with ThreadPoolExecutor(max_workers=6) as ex:
        list(ex.map(one, sorted(targets)))

    if refresh and counts['failed']:
        # 한 장이라도 실패하면 매니페스트를 쓰지 않는다 — 이 버전이 두 원천 시점으로 갈라지지 않게.
        # (이미 덮어쓴 파일은 커밋하지 않으면 사라진다. 다음 실행이 같은 원천으로 다시 채운다.)
        print(json.dumps({
            'build': build, 'mode': 'refresh', 'needed': len(need), **counts,
            'error': '원천을 바꾸는 전체 재생성에서 타일을 만들지 못했습니다 — 매니페스트를 쓰지 않았습니다', 'failures': failures[:5],
        }, ensure_ascii=False))
        return 1

    # 매니페스트는 지금 필요한 것만이 아니라 이 버전에 있는 자산 전부 — 좌표가 바뀌어 덜 필요해진 타일도 유효하다
    tiles = sorted(
        f'{Z}/{x}/{os.path.splitext(f)[0]}'
        for x in os.listdir(os.path.join(root, str(Z)))
        for f in os.listdir(os.path.join(root, str(Z), x))
        if f.endswith('.json')
    )
    manifest = {
        'version': a.version,
        'source': f"{meta.get('name', 'Protomaps Basemap')} {meta.get('version', '')}".strip(),
        'build': build,
        'origin': 'OpenStreetMap',
        'license': 'ODbL 1.0 — © OpenStreetMap 기여자. 이 타일 묶음은 OSM 파생 데이터베이스이며 ODbL 로 다시 배포한다.',
        'attribution': '© OpenStreetMap 기여자 (ODbL) · Protomaps',
        'z': Z,
        'extent': EXTENT,
        'generatedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'tiles': tiles,
    }
    with open(os.path.join(root, 'manifest.json'), 'w') as fh:
        json.dump(manifest, fh, ensure_ascii=False, separators=(',', ':'))
    print(json.dumps({
        'build': build, 'requested': a.build, 'mode': 'refresh' if refresh else 'add', 'prevBuild': prev.get('build') or None,
        'needed': len(need), **counts, 'tiles': len(tiles),
    }, ensure_ascii=False))
    if counts['failed']:
        # 빠진 타일만 채우는 실행에서 한 장이 실패해도, 만든 것은 잃지 않고 커버리지가 드러나게 둔다(원래 동작)
        print(f'warn: 타일 {counts["failed"]}장을 만들지 못했습니다 — 다음 실행이 다시 시도합니다', file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main())
