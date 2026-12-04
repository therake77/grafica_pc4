import json
import os
import sys
from pathlib import Path
from typing import Optional

from flask import Flask, abort, render_template

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
MOUNTS = {"wall"}  # "floor" / "tilted" to be added later
REQUIRED_STOP_KEYS = {"id", "name", "targetIndex", "targetImage", "mount", "posterWidthM", "model"}
REQUIRED_MODEL_KEYS = {"src", "heightM"}
GESTURES = {"greet", "jump"}  # ACTIONS in static/js/actions.js


def png_size(path: Path) -> tuple[int, int]:
    """(width, height) from a PNG's IHDR chunk; targetImage must be the PNG the .mind was compiled from."""
    with path.open("rb") as f:
        head = f.read(24)
    if head[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"{path.name} is not a PNG")
    return int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")


def check_dialog(stop: dict, sid: str) -> None:
    # Optional: the guide's name, shown in the dialog sheet's chip (hidden without it).
    if "guideName" in stop and (not isinstance(stop["guideName"], str) or not stop["guideName"].strip()):
        raise ValueError(f"stop {sid!r}: guideName must be a non-empty string")
    dialog = stop.get("dialog")
    if dialog is None:
        return
    if not isinstance(dialog, list):
        raise ValueError(f"stop {sid!r}: dialog must be a list of lines")
    missing = []
    for idx, line in enumerate(dialog):
        if not isinstance(line, dict) or not isinstance(line.get("text"), str) or not line["text"].strip():
            raise ValueError(f"stop {sid!r}: dialog[{idx}] needs a non-empty \"text\"")
        if "gesture" in line and line["gesture"] not in GESTURES:
            raise ValueError(f"stop {sid!r}: dialog[{idx}] gesture must be one of {sorted(GESTURES)}")
        # Must match dialogAudioPath() in static/js/dialog.js. A missing clip is not fatal: the page
        # shows the subtitle for its reading time instead.
        line["hasAudio"] = (STATIC_DIR / f"stops/{sid}/audio/dialog-{idx + 1:02d}.mp3").exists()
        if not line["hasAudio"]:
            missing.append(f"dialog-{idx + 1:02d}.mp3")
    if missing:
        which = "none of its" if len(missing) == len(dialog) else ", ".join(missing) + " of its"
        print(f"warning: static/stops/{sid}/audio/ has {which} {len(dialog)} dialog clips: subtitles only", file=sys.stderr)


def load_config(path: Path) -> dict:
    """Load stops.json and fail fast on mistakes, so a bad stop never reaches a phone."""
    config = json.loads(path.read_text(encoding="utf-8"))
    # One .mind holds every poster; each stop owns targetIndex .. targetIndex + len(targetRegions) - 1.
    if not (STATIC_DIR / config.get("targets", "")).is_file():
        raise ValueError(f"targets file not found: static/{config.get('targets')}")
    seen = set()
    used_indexes: dict[int, str] = {}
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
        for rel in filter(None, (stop["targetImage"], stop["model"]["src"], stop.get("gameIcon"))):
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
        base = stop["targetIndex"]
        if isinstance(base, bool) or not isinstance(base, int) or base < 0:
            raise ValueError(f"stop {sid!r}: targetIndex must be an integer >= 0")
        for index in range(base, base + len(regions or [None])):
            if index in used_indexes:
                raise ValueError(f"stop {sid!r}: target index {index} already used by {used_indexes[index]!r}")
            used_indexes[index] = sid
        check_dialog(stop, sid)
        width, height = png_size(STATIC_DIR / stop["targetImage"])
        stop["posterAspect"] = height / width  # artwork height / width, used for floor placement
        seen.add(sid)
    return config


CONFIG = load_config(BASE_DIR / "stops.json")
STOPS = {stop["id"]: stop for stop in CONFIG["stops"]}

# build.py sets a content-hashed path (/static/<hash>) so each deploy gets fresh URLs
# and phones never mix a new stops.json with cached old JavaScript.
app = Flask(__name__, static_url_path=os.environ.get("STATIC_URL_PATH", "/static"))


def render_scanner(initial_stop_id: Optional[str]):
    """The AR scanner: recognizes any stop's poster and shows that stop's guide."""
    return render_template(
        "stop.html",
        stops=CONFIG["stops"],
        targets=CONFIG["targets"],
        initial_stop_id=initial_stop_id,
        tracking=CONFIG.get("tracking", {}),
    )


@app.route("/")
def index():
    return render_scanner(None)


@app.route("/stop/<stop_id>")
def stop(stop_id):
    """Old QR-code links: same scanner, with this stop's guide loading first."""
    if stop_id not in STOPS:
        abort(404)
    return render_scanner(stop_id)


@app.route("/range-test")
def range_test():
    """Phone test page: real detection range of each printed poster (see README)."""
    return render_template(
        "range-test.html", stops=CONFIG["stops"], targets=CONFIG["targets"], tracking=CONFIG.get("tracking", {})
    )


if __name__ == "__main__":
    app.run()
