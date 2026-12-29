"""Turns the raw screenshots of tools/e2e/product-shots.js into what the website, the guide and the README show.
usage: python3 website/scripts/site-images.py <folder with the screenshots>   (needs Pillow)"""
import os, sys
from PIL import Image
src = sys.argv[1]; root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
site, guide, docs = (os.path.join(root, p) for p in ("website/public/assets/v9", "website/public/assets/guide", "docs/screenshots"))
os.makedirs(site, exist_ok=True)
shot = lambda n, t: Image.open(os.path.join(src, f"{n}-{t}.png")).convert("RGB")
for t in ("light", "dark"):
    for n in "editor preview search agents-new agents-ask agents-changes agents-list terminal termmode tour what welcome".split():
        shot(n, t).save(os.path.join(site, f"{n}-{t}.webp"), quality=82, method=6)
    for n, to in (("agents-new", "phone-agents"), ("agents-ask", "phone-agents-ask")):
        shot(n, t).crop((0, 0, 824, 1689)).resize((800, 1640), Image.LANCZOS).save(os.path.join(guide, f"{to}-{t}.jpg"), quality=78)
for n, to in (("desktop", "desktop.png"), ("desktop-agents", "desktop-agents.png")):
    shot(n, "dark").resize((1600, 1000), Image.LANCZOS).quantize(200).save(os.path.join(docs, to), optimize=True)
for n, to in (("editor", "phone-editor.png"), ("agents-ask", "phone-agents.png"), ("welcome", "phone-welcome.png")):
    shot(n, "dark").resize((520, 1085), Image.LANCZOS).quantize(200).save(os.path.join(docs, to), optimize=True)
