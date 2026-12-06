# Puts the game's own icon and name into the Windows exe. usage: brand.py exe iconset-folder
import sys, struct, zlib, os
exe, icons = sys.argv[1:3]; b = bytearray(open(exe, 'rb').read())
def png(p):
    d = open(p, 'rb').read(); i = 8; z = b''
    while i < len(d):
        n, t = struct.unpack_from('>I4s', d, i); q = d[i + 8:i + 8 + n]; i += 12 + n
        if t == b'IHDR': w, h, bd, ct, _, _, il = struct.unpack('>IIBBBBB', q)
        if t == b'IDAT': z += q
    assert ct in (2, 6) and not il and bd in (8, 16), (p, bd, ct); c = 4 if ct == 6 else 3; k = bd // 8; bp = c * k; raw = zlib.decompress(z); L = w * bp; prev = bytearray(L); out = []
    for y in range(h):
        f = raw[y * (L + 1)]; r = bytearray(raw[y * (L + 1) + 1:(y + 1) * (L + 1)])
        for x in range(L):
            a = r[x - bp] if x >= bp else 0; u = prev[x]; e = prev[x - bp] if x >= bp else 0
            if f == 1: r[x] = (r[x] + a) & 255
            elif f == 2: r[x] = (r[x] + u) & 255
            elif f == 3: r[x] = (r[x] + (a + u) // 2) & 255
            elif f == 4:
                v = a + u - e; pa, pb, pc = abs(v - a), abs(v - u), abs(v - e); r[x] = (r[x] + (a if pa <= pb and pa <= pc else u if pb <= pc else e)) & 255
        prev = r; out.append([tuple(r[x * bp + j * k] for j in range(c)) + ((255,) if c == 3 else ()) for x in range(w)])
    return out
def halve(px): n = len(px) // 2; return [[tuple(sum(px[2 * y + i][2 * x + j][c] * (px[2 * y + i][2 * x + j][3] if c < 3 else 1) for i in (0, 1) for j in (0, 1)) // (max(1, sum(px[2 * y + i][2 * x + j][3] for i in (0, 1) for j in (0, 1))) if c < 3 else 4) for c in range(4)) for x in range(n)] for y in range(n)]
def scale(px, n):
    m = len(px)
    while m // 2 >= n: px = halve(px); m //= 2
    return [[px[y * m // n][x * m // n] for x in range(n)] for y in range(n)]
def dib(px):
    n = len(px); row = ((n + 31) // 32) * 4; o = struct.pack('<IiiHHIIiiII', 40, n, n * 2, 1, 32, 0, 0, 0, 0, 0, 0)
    for r in reversed(px): o += b''.join(bytes((p[2], p[1], p[0], p[3])) for p in r)
    return o + b'\0' * (row * n)
def encode(px):
    n = len(px); raw = b''; prev = bytes(n * 4)
    for r in px:
        c = b''.join(bytes(p) for p in r); fl = []
        for f in (0, 1, 2, 4):
            o = bytearray()
            for x in range(n * 4):
                a = c[x - 4] if x >= 4 else 0; u = prev[x]; e = prev[x - 4] if x >= 4 else 0; v = a + u - e; pa, pb, pc = abs(v - a), abs(v - u), abs(v - e); P = 0 if f == 0 else a if f == 1 else u if f == 2 else (a if pa <= pb and pa <= pc else u if pb <= pc else e); o.append((c[x] - P) & 255)
            fl.append((sum(min(q, 256 - q) for q in o), bytes([f]) + bytes(o)))
        raw += min(fl)[1]; prev = c
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d)); return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', n, n, 8, 6, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw, 9)) + ch(b'IEND', b'')
pe = struct.unpack_from('<I', b, 0x3c)[0]; ns = struct.unpack_from('<H', b, pe + 6)[0]; st = pe + 24 + struct.unpack_from('<H', b, pe + 20)[0]; res = {}
for i in range(ns):
    o = st + 40 * i
    if bytes(b[o:o + 8]).strip(b'\0') == b'.rsrc': va, ro = struct.unpack_from('<I', b, o + 12)[0], struct.unpack_from('<I', b, o + 20)[0]
def walk(off, path):
    a, c = struct.unpack_from('<HH', b, ro + off + 12)
    for k in range(a + c):
        i_, d = struct.unpack_from('<II', b, ro + off + 16 + 8 * k)
        if d >> 31: walk(d & 0x7fffffff, path + (i_,))
        else: rva, sz = struct.unpack_from('<II', b, ro + d); res[path + (i_,)] = (ro + d, ro + rva - va, sz)
walk(0, ())
def put(key, data): e, o, sz = res[key]; assert len(data) <= sz, (key, len(data), sz); b[o:o + sz] = data + b'\0' * (sz - len(data)); struct.pack_into('<I', b, e + 4, len(data))
src = png(os.path.join(icons, 'icon_256x256.png')); s32 = png(os.path.join(icons, 'icon_32x32.png')); s16 = png(os.path.join(icons, 'icon_16x16.png'))
grp = next(k for k in res if k[0] == 14); go = res[grp][1]; lang = grp[2]
for j, (n, px) in enumerate([(16, s16), (32, s32), (48, None), (256, None)]):
    if n == 48: # average 256 down to 48 properly
        m = 256; px = []
        for y in range(48):
            r = []
            for x in range(48):
                A = [src[v][u] for v in range(y * m // 48, (y + 1) * m // 48) for u in range(x * m // 48, (x + 1) * m // 48)]; w = sum(p[3] for p in A) or 1; r.append((sum(p[0] * p[3] for p in A) // w, sum(p[1] * p[3] for p in A) // w, sum(p[2] * p[3] for p in A) // w, sum(p[3] for p in A) // len(A)))
            px.append(r)
    ent = go + 6 + 14 * j; rid = struct.unpack_from('<H', b, ent + 12)[0]; cap = res[(3, rid, lang)][2]
    if n == 256:
        for px in (src, halve(src)):
            data = encode(px)
            if len(data) <= cap: n = len(px); break
    else: data = dib(px)
    put((3, rid, lang), data); struct.pack_into('<BBBBHHI', b, ent, n & 255, n & 255, 0, 0, 1, 32, len(data)); print('icon', n, len(data), 'of', cap)
# name shown by Windows in the task manager and the firewall question
pad = lambda d: d + b'\0' * (-len(d) % 4); u = lambda s: (s + '\0').encode('utf-16le')
def node(key, val, kids=b'', text=True): h = pad(struct.pack('<HHH', 0, 0, 1 if text else 0) + u(key)); body = h + (pad(val) if kids else val) + kids; return struct.pack('<HH', len(body), len(val) // 2 if text else len(val)) + body[4:]
v = next(k for k in res if k[0] == 16); fixed = struct.pack('<13I', 0xFEEF04BD, 0x10000, 0x10000, 0, 0x10000, 0, 0x3f, 0, 0x40004, 1, 0, 0, 0)
tab = node('040904b0', b'', b''.join(pad(node(k, u(x))) for k, x in [('FileDescription', 'Broadside'), ('ProductName', 'Broadside'), ('FileVersion', '1.0'), ('ProductVersion', '1.0'), ('OriginalFilename', 'Broadside.exe')]))
put(v, node('VS_VERSION_INFO', fixed, pad(node('StringFileInfo', b'', tab)) + node('VarFileInfo', b'', node('Translation', struct.pack('<HH', 0x409, 1200), text=False)), text=False))
open(exe, 'wb').write(b); print('branded')
