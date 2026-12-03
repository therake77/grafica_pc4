"""Render the Flask app to static files in dist/ for Amplify Hosting.

Importing main runs load_config(), so a broken stops.json fails the build
instead of reaching a phone.

Static files are published under /static/<content-hash>/, so any change to them
gives every URL (including JS module imports) a new path and phones can't keep
running cached old code against a new config.
"""
import hashlib
import os
import shutil
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DIST = BASE_DIR / "dist"


def static_hash(static_dir: Path) -> str:
    h = hashlib.sha256()
    for path in sorted(p for p in static_dir.rglob("*") if p.is_file()):
        h.update(path.relative_to(static_dir).as_posix().encode())
        h.update(path.read_bytes())
    return h.hexdigest()[:10]


def render(client, url: str, out: Path) -> None:
    resp = client.get(url)
    if resp.status_code != 200:
        raise SystemExit(f"GET {url} returned {resp.status_code}")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(resp.data)
    print(f"rendered {url} -> {out.relative_to(BASE_DIR)}")


def main() -> None:
    version = static_hash(BASE_DIR / "static")
    static_url_path = f"/static/{version}"
    os.environ["STATIC_URL_PATH"] = static_url_path
    from main import STATIC_DIR, STOPS, app  # after STATIC_URL_PATH is set

    shutil.rmtree(DIST, ignore_errors=True)
    shutil.copytree(STATIC_DIR, DIST / static_url_path.lstrip("/"))
    print(f"static files -> {static_url_path}/")
    with app.test_client() as client:
        render(client, "/", DIST / "index.html")
        render(client, "/range-test", DIST / "range-test" / "index.html")
        for stop_id in STOPS:
            render(client, f"/stop/{stop_id}", DIST / "stop" / stop_id / "index.html")


if __name__ == "__main__":
    main()
