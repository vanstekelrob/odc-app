import sys
from collections import deque
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB'); px = im.load(); W, H = im.size
# 1. Jaartallen wegwerken: binnen een strak vak elke pixel die afwijkt van de vlakkleur → vlakkleur.
for box, base in [((236, 287, 297, 313), px[225, 300]), ((397, 287, 462, 313), px[470, 300])]:
    x0, y0, x1, y1 = box
    for y in range(y0, y1):
        for x in range(x0, x1):
            if sum(abs(a - b) for a, b in zip(px[x, y], base)) > 30: px[x, y] = base
# 2. Schild vinden: samenhangende niet-witte, niet-gouden pixels vanaf een punt in het rode vlak.
def ink(p):
    r, g, b = p
    gold = r > 140 and g > 110 and b < 130 and r - b > 60 and g - b > 30
    return min(p) < 225 and not gold
seen = {(225, 300), (185, 300), (520, 300), (350, 147), (300, 462)}; q = deque(seen)
while q:
    x, y = q.popleft()
    for n in ((x+1, y), (x-1, y), (x, y+1), (x, y-1)):
        if 0 <= n[0] < W and 0 <= n[1] < H and n not in seen and ink(px[n]): seen.add(n); q.append(n)
xs = [p[0] for p in seen]; ys = [p[1] for p in seen]
bx = (min(xs), min(ys), max(xs) + 1, max(ys) + 1); print('schild', bx, len(seen))
# 3. Alles buiten het schild wit (krans/lint die in het vak vallen), dan vierkant op wit.
crop = Image.new('RGB', (bx[2] - bx[0], bx[3] - bx[1]), 'white'); cp = crop.load()
rows = {}
for x, y in seen: lo, hi = rows.get(y, (x, x)); rows[y] = (min(lo, x), max(hi, x))
for y, (lo, hi) in rows.items():
    for x in range(lo, hi + 1): cp[x - bx[0], y - bx[1]] = px[x, y]
crop.save(out); print('ok', crop.size)
