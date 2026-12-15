#!/usr/bin/env python3
"""Generate the installed app icon files from the mark in js/mark.js.

Run from the repository root on macOS:  python3 tools/make-icons.py
Writes assets/icon.svg, icon-512.png, icon-192.png and icon-180.png, with the dot in the first palette colour.
Uses qlmanage and sips, which ship with macOS.
"""
import os, re, subprocess, tempfile, shutil

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
mark = open(os.path.join(root, 'js', 'mark.js')).read()
template = re.search(r"MARK-TEMPLATE-START \*/\s*const TEMPLATE = '(.*?)';", mark, re.S).group(1)
ink = re.search(r"INK = '(#[0-9a-fA-F]{6})'", mark).group(1)
threshold = float(re.search(r"< ([\d.]+);", mark[mark.index('needsRing'):]).group(1))
name, dot = re.search(r"\['([a-z ]+)', '(#[0-9A-Fa-f]{6})'\]", open(os.path.join(root, 'js', 'util.js')).read()).groups()

def lum(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    r, g, b = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b

ring = 1.05 / (lum(dot) + 0.05) < threshold
body = (template.replace('{ink}', ink).replace('{dot}', dot).replace('{ring}', ink if ring else 'none')
        .replace('{rw}', '2.5' if ring else '0').replace('{r}', '13.75' if ring else '15'))
svg = ('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 100 100">'
       '<rect width="100" height="100" fill="#ffffff"/><g transform="translate(22 22) scale(0.56)">' + body + '</g></svg>\n')
assets = os.path.join(root, 'assets')
open(os.path.join(assets, 'icon.svg'), 'w').write(svg)
tmp = tempfile.mkdtemp()
subprocess.run(['qlmanage', '-t', '-s', '512', '-o', tmp, os.path.join(assets, 'icon.svg')], check=True, capture_output=True)
shutil.move(os.path.join(tmp, 'icon.svg.png'), os.path.join(assets, 'icon-512.png'))
for size in (192, 180):
    subprocess.run(['sips', '-z', str(size), str(size), os.path.join(assets, 'icon-512.png'), '--out', os.path.join(assets, f'icon-{size}.png')], check=True, capture_output=True)
shutil.rmtree(tmp)
print(f'icons written with the dot in {name} {dot}' + (' (outlined)' if ring else ''))