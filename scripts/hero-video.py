"""Re-render the home page's hero video: Friday's real pick for Man Friday.

The words are the pick's own (concept j97e5890…, made by Friday on 23 Nov
2026 from the trend template tool-demo-hook-video-lissalumutenga). Only the
b-roll changes: the site as it is now, captured at phone width, exactly as the
worker captures a founder's site. Nothing is written to Convex.

  worker/.venv/bin/python scripts/hero-video.py [site-url] [out-dir]

Default site: http://localhost:3123/ (a local `next start` of the build that is
about to ship, so the video shows the page it plays on). Needs the worker's
.env.local voice settings (FAL); costs about 1-2 cents of text-to-speech.
Then encode for the web (see docs/scratchpad.md, 11 Dec 2026):
  ffmpeg -i post.mp4 -vf scale=720:1280 -c:v libx264 -preset slow -crf 26 \
    -pix_fmt yuv420p -movflags +faststart -c:a aac -b:a 96k public/home/friday-pick.mp4
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "worker"))

import config  # noqa: E402,F401  (loads .env.local)
from pipeline.scrape import PHONE_VIEWPORT, SHOT_W, slice_page  # noqa: E402
from render.assets import BrandAssets  # noqa: E402
from render.formats import render_hook  # noqa: E402

TEMPLATE = ROOT / "worker" / "templates" / "lib"
SLOTS = {
    "hook_text": "Shipped the product but posted nothing? Do this FIRST",
    "vo_script": (
        "Copy your product URL. Paste it in. It reads your site and writes a brand brief, and you approve "
        "that once. Then the concepts come in, each one sitting beside the trending video it copies. Swipe "
        "left to skip, right to keep. Thirty seconds. Man Friday posts it to TikTok and YouTube Shorts."
    ),
    "cta": "Man Friday. Start free, no card.",
    "caption": "Shipped the product, posted nothing? Do this first. #buildinpublic #indiehackers",
}


def find_structure() -> dict:
    for f in sorted(TEMPLATE.glob("*.json")) + sorted((ROOT / "worker" / "templates").glob("*.json")):
        if f.name == "library.json":
            continue
        s = json.loads(f.read_text())
        if s.get("slug") == "tool-demo-hook-video-lissalumutenga":
            return s
    raise SystemExit("template tool-demo-hook-video-lissalumutenga not found")


def capture(url: str, outdir: Path) -> list[Path]:
    """The worker's phone-width capture (pipeline/scrape.py), pointed at a local
    preview. Reduced motion, so the hero video holds its poster frame."""
    from PIL import Image
    from playwright.sync_api import sync_playwright

    full = outdir / "page_full.png"
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        try:
            ctx = browser.new_context(
                viewport=PHONE_VIEWPORT,
                device_scale_factor=SHOT_W / PHONE_VIEWPORT["width"],
                is_mobile=True,
                has_touch=True,
                reduced_motion="reduce",
                color_scheme="dark",
            )
            page = ctx.new_page()
            page.goto(url, wait_until="networkidle", timeout=60_000)
            page.wait_for_timeout(1500)
            page.screenshot(path=str(full), full_page=True)
        finally:
            browser.close()
    paths = []
    for i, section in enumerate(slice_page(Image.open(full))):
        out = outdir / f"page_{i}.png"
        section.save(out)
        paths.append(out)
    return paths


def main() -> None:
    url = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3123/"
    outdir = Path(sys.argv[2] if len(sys.argv) > 2 else "hero-render").resolve()
    outdir.mkdir(parents=True, exist_ok=True)
    shots = capture(url, outdir)
    print(f"captured {len(shots)} phone-width sections of {url}")
    brand = BrandAssets(name="Man Friday", voice="female", page_shots=shots)
    result = render_hook(find_structure(), SLOTS, brand, "en", outdir, preview=False)
    print(f"video: {result['video']} ({result['durationSeconds']:.1f}s)")


if __name__ == "__main__":
    main()
