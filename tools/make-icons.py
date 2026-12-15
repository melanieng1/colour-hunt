#!/usr/bin/env python3
"""Export the app icon PNGs from the source artwork in assets/brand/app-icon.svg.

Run from the repository root on macOS:  python3 tools/make-icons.py
Writes, all opaque (no alpha channel):
  assets/icon-512.png, icon-192.png, icon-180.png   the icon as drawn
  assets/icon-512-maskable.png                      the orb scaled to 90% so it and its shadow stay inside
                                                    the safe zone when Android crops the icon to a circle
  assets/brand/app-icon-1024.png                    1024 px master
Uses qlmanage and sips, which ship with macOS. Always look at the result: some rasterisers drop SVG gradients or filters.
"""
import os, subprocess, tempfile, shutil

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
assets = os.path.join(root, 'assets')
src = os.path.join(assets, 'brand', 'app-icon.svg')
tmp = tempfile.mkdtemp()
run = lambda *a: subprocess.run(a, check=True, capture_output=True)
def render(svg_path):
    run('qlmanage', '-t', '-s', '1024', '-o', tmp, svg_path)
    return os.path.join(tmp, os.path.basename(svg_path) + '.png')

big = render(src)
# Maskable variant: everything after the background rect is wrapped in a group scaled to 90% about the centre.
art = open(src).read()
head, rest = art.split('<rect width="100" height="100" fill="#F7F8FA"/>')
safe = os.path.join(tmp, 'maskable.svg')
open(safe, 'w').write(head + '<rect width="100" height="100" fill="#F7F8FA"/><g transform="translate(5 5) scale(0.9)">' + rest.replace('</svg>', '</g></svg>'))
big_safe = render(safe)

def drop_alpha(path):
    """Rewrite an 8-bit RGBA PNG as opaque RGB, flattened onto the icon's background colour. Lossless, no extra libraries."""
    import struct, zlib
    data = open(path, 'rb').read(); pos = 8; chunks = []
    while pos < len(data):
        n, kind = struct.unpack('>I4s', data[pos:pos + 8]); chunks.append((kind, data[pos + 8:pos + 8 + n])); pos += 12 + n
    w, h, depth, ctype = struct.unpack('>IIBB', dict(chunks)[b'IHDR'][:10])
    if ctype != 6 or depth != 8: return
    raw = zlib.decompress(b''.join(c for k, c in chunks if k == b'IDAT')); bpp, stride = 4, w * 4
    prev = bytearray(stride); out = bytearray(); i = 0
    for _ in range(h):
        f = raw[i]; line = bytearray(raw[i + 1:i + 1 + stride]); i += 1 + stride
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0; b = prev[x]; c = prev[x - bpp] if x >= bpp else 0
            if f == 1: line[x] = (line[x] + a) & 255
            elif f == 2: line[x] = (line[x] + b) & 255
            elif f == 3: line[x] = (line[x] + (a + b) // 2) & 255
            elif f == 4:
                p = a + b - c; pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        prev = line; out.append(0)
        for x in range(0, stride, 4):
            al = line[x + 3]
            out += bytes((line[x + k] * al + BG[k] * (255 - al) + 127) // 255 for k in range(3))
    chunk = lambda kind, body: struct.pack('>I', len(body)) + kind + body + struct.pack('>I', zlib.crc32(kind + body) & 0xffffffff)
    open(path, 'wb').write(data[:8] + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(bytes(out), 9)) + chunk(b'IEND', b''))

BG = (0xF7, 0xF8, 0xFA)
jobs = [(big, 1024, os.path.join(assets, 'brand', 'app-icon-1024.png')), (big, 512, os.path.join(assets, 'icon-512.png')), (big, 192, os.path.join(assets, 'icon-192.png')),
        (big, 180, os.path.join(assets, 'icon-180.png')), (big_safe, 512, os.path.join(assets, 'icon-512-maskable.png'))]
for source, size, out in jobs:
    run('sips', '-z', str(size), str(size), source, '--out', out)
    drop_alpha(out)
shutil.rmtree(tmp)
print('exported 1024, 512, 512 maskable, 192 and 180 px icons from assets/brand/app-icon.svg')
