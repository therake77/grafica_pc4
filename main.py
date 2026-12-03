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
        regions = stop.get("targetRegions")
        if regions is not None:
            if not isinstance(regions, list) or not regions:
                raise ValueError(f"stop {sid!r}: targetRegions must be a non-empty list")
            for idx, region in enumerate(regions):
                if (
                    not isinstance(region, list)
                    or len(region) != 4
                    or any(isinstance(v, bool) or not isinstance(v, (int, float)) for v in region)
                ):
                    raise ValueError(f"stop {sid!r}: targetRegions[{idx}] must be [x, y, w, h]")
                x, y, w, h = region
                if not (0 <= x <= 1 and 0 <= y <= 1 and w > 0 and h > 0 and x + w <= 1 and y + h <= 1):
                    raise ValueError(f"stop {sid!r}: targetRegions[{idx}] out of [0, 1] bounds")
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


def load_targets_manifest() -> dict:
    """static/stops/targets.json: the shared multi-poster .mind and which index is which poster."""
    manifest = json.loads((STATIC_DIR / "stops" / "targets.json").read_text(encoding="utf-8"))
    for rel in [manifest["mind"], *(t["image"] for t in manifest["targets"])]:
        if not (STATIC_DIR / rel).is_file():
            raise ValueError(f"targets.json: file not found: static/{rel}")
    ids = [t["id"] for t in manifest["targets"]]
    if len(ids) != len(set(ids)):
        raise ValueError("targets.json: duplicate target id")
    return manifest


TARGETS = load_targets_manifest()


@app.route("/range-test")
def range_test():
    """Phone test page: real detection range of each printed poster (see README)."""
    return render_template("range-test.html", manifest=TARGETS, tracking=CONFIG.get("tracking", {}))


@app.route("/stop/<stop_id>")
def stop(stop_id):
    stop_config = STOPS.get(stop_id)
    if stop_config is None:
        abort(404)
    return render_template("stop.html", stop=stop_config, tracking=CONFIG.get("tracking", {}))


if __name__ == "__main__":
    app.run()
