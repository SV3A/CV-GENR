#!/usr/bin/env python3
"""Build a self-contained HTML CV (and optionally a PDF) from a JSON data file.

Usage:
    python3 build.py                     # cv.json -> dist/cv.html
    python3 build.py cv-acme.json        # -> dist/cv-acme.html
    python3 build.py --no-photo          # leave out the photo
    python3 build.py --accent "#8b0000"  # change the accent colour
    python3 build.py --pdf               # also write a PDF (needs Chrome, Edge, Brave or Chromium)
    python3 build.py cv.json -o somewhere/cv.html

The page is laid out by lib/render.js when it opens, so it flows onto as many A4 pages
as the content needs. Everything (styles, script, data, photo) is embedded in the file.
Only the Python standard library is used. To edit the CV visually, run editor.py.
"""

import argparse
import base64
import json
import mimetypes
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LIB = ROOT / "lib"


def data_uri(path):
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode()}"


def script_json(obj):
    """JSON that is safe to put inside a <script> element."""
    return json.dumps(obj, ensure_ascii=True).replace("</", "<\\/")


def build_html(cv, base_dir=ROOT, photo=True, accent=None):
    cv = json.loads(json.dumps(cv))  # deep copy
    if not photo:
        cv["show_photo"] = False
    if accent:
        cv["accent"] = accent
    src = cv.get("photo")
    if src and cv.get("show_photo", True) and not src.startswith(("data:", "http:", "https:")):
        p = (base_dir / src).resolve()
        if p.exists():
            cv["photo"] = data_uri(p)
        else:
            print(f"warning: photo not found: {p}", file=sys.stderr)
            cv.pop("photo")

    for key in ("experience", "education"):
        for e in cv.get(key) or []:
            src = e.get("logo") if isinstance(e, dict) else None
            if not src or src.startswith(("data:", "http:", "https:")):
                continue
            p = (base_dir / src).resolve()
            if p.exists():
                e["logo"] = data_uri(p)
            else:
                print(f"warning: logo not found: {p}", file=sys.stderr)
                e.pop("logo")

    css = (LIB / "style.css").read_text(encoding="utf-8") + "\n" + (LIB / "themes.css").read_text(encoding="utf-8")
    js = (LIB / "render.js").read_text(encoding="utf-8")
    title = (cv.get("name") or "CV").replace("<", "").replace("&", "and")
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} - CV</title>
<style>
{css}
</style>
</head>
<body>
<div id="cv"></div>
<script>
{js}
</script>
<script>
CVRender.render({script_json(cv)}, document.getElementById("cv")).then(function (r) {{
  document.documentElement.setAttribute("data-pages", r.pages);
}});
</script>
</body>
</html>
"""


def find_chrome():
    candidates = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ]
    for c in candidates:
        if Path(c).exists():
            return c
    for name in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge", "chrome"):
        found = shutil.which(name)
        if found:
            return found
    return None


def write_pdf(html_path):
    chrome = find_chrome()
    if not chrome:
        sys.exit("no Chrome/Edge/Brave/Chromium found: open the HTML in a browser and use Print > Save as PDF "
                 "(A4, margins: none, background graphics: on)")
    pdf = html_path.with_suffix(".pdf")
    subprocess.run([chrome, "--headless", "--disable-gpu", "--no-pdf-header-footer",
                    "--virtual-time-budget=5000", f"--print-to-pdf={pdf}", html_path.as_uri()],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return pdf


def main():
    ap = argparse.ArgumentParser(description="Build an HTML CV from a JSON file.")
    default = ROOT / "cv.json"
    if not default.exists():
        default = ROOT / "example.json"
    ap.add_argument("data", nargs="?", default=str(default),
                    help="CV data file (default: cv.json, or example.json if there is no cv.json)")
    ap.add_argument("-o", "--out", help="output HTML file (default: dist/<data name>.html)")
    ap.add_argument("--no-photo", action="store_true", help="leave out the photo")
    ap.add_argument("--accent", help='accent colour, e.g. "#8b0000"')
    ap.add_argument("--pdf", action="store_true", help="also write a PDF next to the HTML (needs a Chromium-based browser)")
    args = ap.parse_args()

    data = Path(args.data).resolve()
    cv = json.loads(data.read_text(encoding="utf-8"))
    out = Path(args.out).resolve() if args.out else ROOT / "dist" / (data.stem + ".html")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(build_html(cv, data.parent, photo=not args.no_photo, accent=args.accent), encoding="utf-8")
    print(f"wrote {out}")
    if args.pdf:
        print(f"wrote {write_pdf(out)}")


if __name__ == "__main__":
    main()
