"""Write the ElevenLabs recording sheet (.docs/frontend/dialog-lines.md) from stops.json.

    python3 tools/dialog-sheet.py

One entry per dialog line: the file name it must be saved as and the exact text to generate.
Run it again after changing any "dialog" in stops.json.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / ".docs" / "frontend" / "dialog-lines.md"


def main() -> None:
    stops = json.loads((ROOT / "stops.json").read_text(encoding="utf-8"))["stops"]
    out = [
        "# Líneas de diálogo para ElevenLabs",
        "",
        "Generado por `tools/dialog-sheet.py` desde `stops.json`: no editar a mano.",
        "",
        "Cada línea es **un audio aparte**. Pegar el texto tal cual (es también el subtítulo), descargar y guardar",
        "con el nombre indicado; luego comprimir (ver [guide-dialog.md](guide-dialog.md)). Usar la misma voz y los",
        "mismos ajustes en todas las líneas de un club para que suenen continuas. Las líneas que empiezan en",
        "minúscula o terminan en coma continúan la frase anterior: generarlas con ese tono.",
        "",
    ]
    total = 0
    for stop in stops:
        lines = stop.get("dialog") or []
        if not lines:
            continue
        chars = sum(len(line["text"]) for line in lines)
        total += chars
        out += [f"## {stop['name']} (`{stop['id']}`)", ""]
        if stop.get("guideName"):
            out += [f"**Guía:** {stop['guideName']}", ""]
        if stop.get("character"):
            out += [f"**Personaje:** {stop['character']}", ""]
        out += [f"{len(lines)} líneas · {chars} caracteres", ""]
        for i, line in enumerate(lines):
            out += [f"{i + 1}. `static/stops/{stop['id']}/audio/dialog-{i + 1:02d}.mp3`", "", f"   {line['text']}", ""]
    out += [f"**Total:** {total} caracteres.", ""]
    OUT.write_text("\n".join(out), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({total} characters)")


if __name__ == "__main__":
    main()
