import json
import os
from pathlib import Path

from flask import Flask, abort, render_template

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
MOUNTS = {"wall"}  # "floor" / "tilted" to be added later
REQUIRED_STOP_KEYS = {"id", "name", "target", "targetImage", "mount", "posterWidthM", "model"}
REQUIRED_MODEL_KEYS = {"src", "heightM"}


def png_size(path: Path) -> tuple[int, int]:
    """(width, height) from a PNG's IHDR chunk; targetImage must be the PNG the .mind was compiled from."""
    with path.open("rb") as f:
        head = f.read(24)
    if head[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"{path.name} is not a PNG")
    return int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")


def load_config(path: Path) -> dict:
    """Load stops.json and fail fast on mistakes, so a bad stop never reaches a phone."""
    config = json.loads(path.read_text(encoding="utf-8"))
    seen = set()
    for stop in config["stops"]:
        sid = stop.get("id", "<missing id>")
        missing = REQUIRED_STOP_KEYS - stop.keys()
        if missing:
            raise ValueError(f"stop {sid!r} is missing keys: {sorted(missing)}")
        missing = REQUIRED_MODEL_KEYS - stop["model"].keys()
        if missing:
            raise ValueError(f"stop {sid!r} model is missing keys: {sorted(missing)}")
        if sid in seen:
            raise ValueError(f"duplicate stop id {sid!r}")
        if stop["mount"] not in MOUNTS:
            raise ValueError(f"stop {sid!r}: mount {stop['mount']!r} not supported (use one of {sorted(MOUNTS)})")
        for rel in (stop["target"], stop["targetImage"], stop["model"]["src"]):
            if not (STATIC_DIR / rel).is_file():
                raise ValueError(f"stop {sid!r}: file not found: static/{rel}")
        bottom = stop.get("posterBottomHeightM")
        if bottom is not None and not (isinstance(bottom, (int, float)) and bottom >= 0):
            raise ValueError(f"stop {sid!r}: posterBottomHeightM must be a number >= 0")
        width, height = png_size(STATIC_DIR / stop["targetImage"])
        stop["posterAspect"] = height / width  # artwork height / width, used for floor placement
        seen.add(sid)
    return config


CONFIG = load_config(BASE_DIR / "stops.json")
STOPS = {stop["id"]: stop for stop in CONFIG["stops"]}

# build.py sets a content-hashed path (/static/<hash>) so each deploy gets fresh URLs
# and phones never mix a new stops.json with cached old JavaScript.
app = Flask(__name__, static_url_path=os.environ.get("STATIC_URL_PATH", "/static"))


@app.route("/")
def index():
    return render_template("index.html", stops=CONFIG["stops"])


@app.route("/stop/<stop_id>")
def stop(stop_id):
    stop_config = STOPS.get(stop_id)
    if stop_config is None:
        abort(404)
    return render_template("stop.html", stop=stop_config, tracking=CONFIG.get("tracking", {}))


if __name__ == "__main__":
    app.run()
