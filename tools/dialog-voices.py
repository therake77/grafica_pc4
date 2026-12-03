# /// script
# requires-python = ">=3.10"
# dependencies = ["piper-tts>=1.3"]
# ///
"""Generate the guides' dialog clips from stops.json with Piper TTS (offline).

    uv run tools/dialog-voices.py            # only lines whose text changed
    uv run tools/dialog-voices.py --force    # everything

Each stop's "dialog" line becomes static/stops/<id>/audio/dialog-NN.mp3 (mono, 64 kbps).
A line may carry "speech" to change how it is said (e.g. how to pronounce a club's acronym)
without changing the subtitle ("text"). tools/dialog-voices.lock.json remembers what each
clip says, so unchanged lines are not regenerated. Needs ffmpeg on PATH.
"""

import argparse
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STOPS = ROOT / "stops.json"
STATIC = ROOT / "static"
LOCK = ROOT / "tools" / "dialog-voices.lock.json"
VOICE = "es_AR-daniela-high"  # CC BY-SA 4.0 (OpenSLR 61): credited on the start screen
VOICE_DIR = Path.home() / ".cache" / "piper-voices"
# Slightly slower than Piper's default: easier to follow in a noisy hallway.
LENGTH_SCALE = "1.08"


def clip_path(stop_id: str, index: int) -> Path:
    # Must match dialogAudioPath() in static/js/dialog.js.
    return STATIC / "stops" / stop_id / "audio" / f"dialog-{index + 1:02d}.mp3"


def ensure_voice() -> Path:
    model = VOICE_DIR / f"{VOICE}.onnx"
    if not model.exists():
        VOICE_DIR.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            [sys.executable, "-m", "piper.download_voices", "--download-dir", str(VOICE_DIR), VOICE],
            check=True,
        )
    return model


def synthesize(model: Path, speech: str, out: Path) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "line.wav"
        subprocess.run(
            [sys.executable, "-m", "piper", "-m", str(model), "--length-scale", LENGTH_SCALE, "-f", str(wav)],
            input=speech.encode(),
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-y", "-i", str(wav), "-ac", "1", "-b:a", "64k", "-map_metadata", "-1", str(out)],
            check=True,
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--force", action="store_true", help="regenerate every clip")
    args = parser.parse_args()

    stops = json.loads(STOPS.read_text(encoding="utf-8"))["stops"]
    lock = {} if args.force or not LOCK.exists() else json.loads(LOCK.read_text(encoding="utf-8"))
    new_lock = {}
    model = None
    made = kept = removed = 0

    for stop in stops:
        lines = stop.get("dialog") or []
        for i, line in enumerate(lines):
            speech = line.get("speech") or line["text"]
            out = clip_path(stop["id"], i)
            key = out.relative_to(STATIC).as_posix()
            digest = hashlib.sha256(f"{VOICE}|{LENGTH_SCALE}|{speech}".encode()).hexdigest()[:16]
            new_lock[key] = {"hash": digest, "speech": speech}
            if lock.get(key, {}).get("hash") == digest and out.exists():
                kept += 1
                continue
            model = model or ensure_voice()
            print(f"{key}: {speech}")
            synthesize(model, speech, out)
            made += 1
        # Clips left over from lines that were removed.
        audio_dir = STATIC / "stops" / stop["id"] / "audio"
        for old in sorted(audio_dir.glob("dialog-*.mp3")) if audio_dir.exists() else []:
            if old.relative_to(STATIC).as_posix() not in new_lock:
                old.unlink()
                removed += 1

    LOCK.write_text(json.dumps(new_lock, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{made} generated, {kept} unchanged, {removed} removed")


if __name__ == "__main__":
    main()
