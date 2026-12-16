#!/usr/bin/env python3
"""Local server for the visual CV editor.

    python3 editor.py              # opens http://127.0.0.1:8765/ in your browser
    python3 editor.py --port 9000 --no-browser

It serves editor/, lib/ and assets/, and lets the editor read and save the *.json data
files in this folder, upload photos to assets/, and export to dist/. It only listens on
127.0.0.1. Stop it with Ctrl+C. Only the Python standard library is used.
"""

import argparse
import json
import mimetypes
import re
import shutil
import threading
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import build

ROOT = Path(__file__).resolve().parent
STATIC_DIRS = ("editor", "lib", "assets", "dist")
DATA_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*\.json$")
ASSET_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*\.(jpe?g|png|webp|gif|svg)$", re.I)
MAX_UPLOAD = 25 * 1024 * 1024


def data_files():
    return sorted(p.name for p in ROOT.glob("*.json") if p.is_file())


class Handler(BaseHTTPRequestHandler):
    server_version = "cv-editor"

    def log_message(self, fmt, *args):
        pass

    # -- helpers --

    def send(self, status, body=b"", ctype="application/json"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def fail(self, status, message):
        self.send(status, {"error": message})

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_UPLOAD:
            raise ValueError("upload too large")
        return self.rfile.read(n)

    def query(self):
        u = urlparse(self.path)
        return u.path, {k: v[0] for k, v in parse_qs(u.query).items()}

    def data_path(self, q):
        name = q.get("file", "")
        if not DATA_NAME.match(name):
            raise ValueError("bad file name (use letters, digits, '.', '_' or '-', ending in .json)")
        return ROOT / name

    # -- routes --

    def do_GET(self):
        path, q = self.query()
        try:
            if path in ("/", "/editor"):
                self.send_response(HTTPStatus.FOUND)
                self.send_header("Location", "/editor/")
                self.end_headers()
            elif path == "/api/files":
                self.send(200, {"files": data_files()})
            elif path == "/api/cv":
                p = self.data_path(q)
                if not p.exists():
                    return self.fail(404, f"{p.name} not found")
                self.send(200, p.read_bytes())
            else:
                self.static(path)
        except ValueError as e:
            self.fail(400, str(e))

    def do_PUT(self):
        path, q = self.query()
        try:
            if path != "/api/cv":
                return self.fail(404, "not found")
            p = self.data_path(q)
            data = json.loads(self.body())
            if p.exists():
                shutil.copyfile(p, p.with_name(p.name + ".bak"))
            p.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            self.send(200, {"saved": p.name})
        except (ValueError, json.JSONDecodeError) as e:
            self.fail(400, str(e))

    def do_POST(self):
        path, q = self.query()
        try:
            if path == "/api/asset":
                name = q.get("name", "")
                if not ASSET_NAME.match(name):
                    return self.fail(400, "bad image name")
                (ROOT / "assets").mkdir(exist_ok=True)
                (ROOT / "assets" / name).write_bytes(self.body())
                self.send(200, {"path": f"assets/{name}"})
            elif path == "/api/export":
                p = self.data_path(q)
                cv = json.loads(self.body())
                out = ROOT / "dist" / (p.stem + ".html")
                out.parent.mkdir(exist_ok=True)
                out.write_text(build.build_html(cv, ROOT), encoding="utf-8")
                result = {"html": str(out)}
                if q.get("pdf") == "1":
                    if not build.find_chrome():
                        result["pdf_error"] = "No Chrome, Edge, Brave or Chromium found. Use Print instead."
                    else:
                        result["pdf"] = str(build.write_pdf(out))
                self.send(200, result)
            else:
                self.fail(404, "not found")
        except (ValueError, json.JSONDecodeError) as e:
            self.fail(400, str(e))

    def static(self, path):
        parts = [x for x in path.split("/") if x]
        if not parts or parts[0] not in STATIC_DIRS or any(x.startswith(".") or x == ".." for x in parts):
            return self.fail(404, "not found")
        f = ROOT.joinpath(*parts)
        if f.is_dir():
            f = f / "index.html"
        if not f.is_file():
            return self.fail(404, "not found")
        ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "image/svg+xml"):
            ctype += "; charset=utf-8"
        self.send(200, f.read_bytes(), ctype)


def main():
    ap = argparse.ArgumentParser(description="Run the visual CV editor.")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true", help="do not open a browser window")
    args = ap.parse_args()

    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    url = f"http://127.0.0.1:{args.port}/editor/"
    print(f"CV editor running at {url}  (Ctrl+C to stop)")
    if not args.no_browser:
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")


if __name__ == "__main__":
    main()
