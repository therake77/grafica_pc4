"""Render the Flask app to static files in dist/ for Amplify Hosting.

Importing main runs load_config(), so a broken stops.json fails the build
instead of reaching a phone.
"""
import shutil
from pathlib import Path

from main import BASE_DIR, STATIC_DIR, STOPS, app

DIST = BASE_DIR / "dist"


def render(client, url: str, out: Path) -> None:
    resp = client.get(url)
    if resp.status_code != 200:
        raise SystemExit(f"GET {url} returned {resp.status_code}")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(resp.data)
    print(f"rendered {url} -> {out.relative_to(BASE_DIR)}")


def main() -> None:
    shutil.rmtree(DIST, ignore_errors=True)
    shutil.copytree(STATIC_DIR, DIST / "static")
    with app.test_client() as client:
        render(client, "/", DIST / "index.html")
        for stop_id in STOPS:
            render(client, f"/stop/{stop_id}", DIST / "stop" / stop_id / "index.html")


if __name__ == "__main__":
    main()
