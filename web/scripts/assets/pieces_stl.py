"""Render the three physical-game STL models (Elephant, Dome, Tower level) as single-colour engraved/hatched orthographic
ink drawings (transparent webp, black ink in alpha; the UI tints with a CSS mask).
Run: /private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore web/scripts/assets/pieces_stl.py
Pure numpy z-buffer rasteriser; edges from depth / normal discontinuities, hatching from Lambert shade, supersampled 3x."""
import os, struct, json, numpy as np
from PIL import Image
from scipy import ndimage as ndi
ROOT = '/Users/haz3/code/experiments/jc2e'
HC = f'{ROOT}/assests/Hard Components'
OUT = f'{ROOT}/web/assets/pieces'
SS = 3

def load(p):
    b = open(p, 'rb').read()
    n = struct.unpack('<I', b[80:84])[0]
    dt = np.dtype([('n', '<3f4'), ('v', '<9f4'), ('a', '<u2')])
    a = np.frombuffer(b, dt, count=n, offset=84)
    return a['v'].reshape(-1, 3, 3).astype(float)

def rot_matrix(az, el):
    """world (x right, y forward, z up) -> camera (x right, y up, z toward viewer). az turns the model about z, el tilts down."""
    ca, sa, ce, se = np.cos(az), np.sin(az), np.cos(el), np.sin(el)
    Rz = np.array([[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]])
    # view from -y looking along +y with z up (side elevation of a y-facing model); then tilt about x by el
    V = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]])  # x->x, z->up, y->away
    Rx = np.array([[1, 0, 0], [0, ce, -se], [0, se, ce]])
    return Rx @ V @ Rz

def raster(tris, W, H, scale, off):
    """tris: (n,3,3) camera coords -> depth (H,W) (-inf = empty), normals (H,W,3)"""
    depth = np.full((H, W), -np.inf)
    nrm = np.zeros((H, W, 3))
    a, b, c = tris[:, 0], tris[:, 1], tris[:, 2]
    N = np.cross(b - a, c - a)
    ln = np.linalg.norm(N, axis=1, keepdims=True)
    N = N / np.where(ln == 0, 1, ln)
    # screen
    sx = tris[:, :, 0] * scale + off[0]
    sy = (-tris[:, :, 1]) * scale + off[1]
    for i in range(len(tris)):
        if ln[i, 0] < 1e-9 or N[i, 2] < -0.0001 and False:
            continue
        x0 = max(int(np.floor(sx[i].min())), 0); x1 = min(int(np.ceil(sx[i].max())), W - 1)
        y0 = max(int(np.floor(sy[i].min())), 0); y1 = min(int(np.ceil(sy[i].max())), H - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        (ax, ay), (bx, by), (cx, cy) = (sx[i, 0], sy[i, 0]), (sx[i, 1], sy[i, 1]), (sx[i, 2], sy[i, 2])
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12:
            continue
        l1 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / den
        l2 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / den
        l3 = 1 - l1 - l2
        m = (l1 >= -1e-6) & (l2 >= -1e-6) & (l3 >= -1e-6)
        if not m.any():
            continue
        z = l1 * a[i, 2] + l2 * b[i, 2] + l3 * c[i, 2]
        sub = depth[y0:y1 + 1, x0:x1 + 1]
        upd = m & (z > sub)
        sub[upd] = z[upd]
        n = N[i] if N[i, 2] >= 0 else -N[i]
        nrm[y0:y1 + 1, x0:x1 + 1][upd] = n
    return depth, nrm

def engrave(tris_world, az, el, width_px, name, light=(-0.55, 0.45, 0.7), period=4.2, shade_sigma=3.0, crease_thr=0.86, crease_sigma=0.7, depth_k=1.0, gamma=1.0, pad=0.03):
    R = rot_matrix(az, el)
    t = tris_world @ R.T
    mn = t.reshape(-1, 3).min(0); mx = t.reshape(-1, 3).max(0)
    span = mx - mn
    W = int(width_px * SS)
    scale = W / (span[0] * (1 + 2 * pad))
    H = int(span[1] * (1 + 2 * pad) * scale)
    off = (-mn[0] * scale + span[0] * pad * scale, mx[1] * scale + span[1] * pad * scale)
    depth, nrm = raster(t, W, H, scale, off)
    cov = np.isfinite(depth)
    cov = ndi.binary_closing(cov, iterations=1) | cov
    d = np.where(cov, depth, np.nanmin(depth[cov]))
    dz = d / (span[2] if span[2] > 0 else 1)
    # smoothed normals
    def unit(a):
        ln = np.linalg.norm(a, axis=2, keepdims=True); return a / np.where(ln == 0, 1, ln)
    ns = unit(np.stack([ndi.gaussian_filter(nrm[..., k], shade_sigma * SS) for k in range(3)], -1))   # for shading
    nc = unit(np.stack([ndi.gaussian_filter(nrm[..., k], crease_sigma * SS) for k in range(3)], -1))  # for creases
    L = np.array(light) / np.linalg.norm(light)
    shade = np.clip((ns @ L), 0, 1)
    shade = np.where(cov, shade, 1)
    shade = shade ** gamma
    # edges
    ds = ndi.gaussian_filter(np.where(cov, depth, d.min()), 0.8 * SS / 3)
    gx = ndi.sobel(ds, axis=1); gy = ndi.sobel(ds, axis=0)
    gmag = np.hypot(gx, gy) / (span[2] * scale if span[2] > 0 else 1) * 0 + np.hypot(gx, gy) / (span.max() / 1.0 * 0.0 + 1)
    dstep = np.hypot(gx, gy) / (span.max() * 0.02 * 8) / depth_k  # depth step relative to 2% of the model size
    dot_x = (nc[:, :-SS] * nc[:, SS:]).sum(2); dot_y = (nc[:-SS] * nc[SS:]).sum(2)
    crease = np.zeros_like(cov)
    crease[:, :-SS] |= dot_x < crease_thr; crease[:-SS] |= dot_y < crease_thr
    edge_depth = dstep > 1.0
    sil = cov ^ ndi.binary_erosion(cov, iterations=max(1, int(1.0 * SS)))
    lw = max(1, int(round(0.9 * SS)))
    ink = sil | ((edge_depth | crease) & cov)
    ink = ndi.binary_dilation(ink, iterations=lw // 2) if lw > 1 else ink
    # hatching (diagonal) from shade
    yy, xx = np.mgrid[0:H, 0:W]
    p = period * SS * 1.414
    lwid = 0.95 * SS * 1.414
    h1 = ((xx + yy) % p) < lwid
    h2 = ((xx - yy) % p) < lwid
    h3 = (yy % (p * 0.7)) < lwid
    hat = np.zeros_like(cov)
    hat |= h1 & (shade < 0.66)
    hat |= h2 & (shade < 0.46)
    hat |= h3 & (shade < 0.22)
    ink = (ink | (hat & cov)) & cov | (sil)
    a = (ink * 255).astype(np.uint8)
    im = Image.fromarray(a, 'L')
    outw = width_px
    outh = int(round(H / SS))
    im = im.resize((outw, outh), Image.LANCZOS)
    rgba = Image.new('RGBA', im.size, (35, 31, 32, 0))
    rgba.putalpha(im)
    f = f'{OUT}/{name}.webp'
    rgba.save(f, 'WEBP', quality=70, method=6, alpha_quality=70)
    # silhouette (coverage) for a flat wash under the ink
    fim = Image.fromarray((ndi.binary_fill_holes(cov) * 255).astype(np.uint8), 'L').resize((outw, outh), Image.LANCZOS)
    frgba = Image.new('RGBA', fim.size, (35, 31, 32, 0)); frgba.putalpha(fim)
    ff = f'{OUT}/{name}_fill.webp'
    frgba.save(ff, 'WEBP', quality=60, method=6, alpha_quality=60)
    print(name, im.size, os.path.getsize(f), os.path.getsize(ff))
    return {'file': f'pieces/{name}.webp', 'w': outw, 'h': outh, 'bytes': os.path.getsize(f), 'bbox_world': (span).round(1).tolist()}

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    import sys
    which = sys.argv[1:] or ['elephant', 'dome', 'tower']
    man = {}
    if 'elephant' in which:
        e = load(f'{HC}/1 Elephant.STL')
        # head faces -y in the model (trunk hangs in front); orient so the head looks right
        man['elephant'] = engrave(e, np.pi / 2, 0.0, 420, 'elephant', light=(-0.4, 0.45, 0.8), period=4.2, crease_thr=0.9, crease_sigma=0.6, shade_sigma=3.0, depth_k=0.045)
    if 'dome' in which:
        man['dome'] = engrave(load(f'{HC}/8 Dome.STL'), 0, 0.0, 300, 'dome', crease_thr=0.88, pad=0.0)
    if 'tower' in which:
        man['tower'] = engrave(load(f'{HC}/20 Tower levels.STL'), 0, 0.0, 300, 'tower', crease_thr=0.97, crease_sigma=0.5, depth_k=0.08, pad=0.0)
    json.dump(man, open('/private/tmp/claude-501/jc2e/pieces/stl_manifest_part.json', 'w'), indent=1)
