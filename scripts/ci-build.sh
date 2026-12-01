#!/usr/bin/env bash
# CI build for Node-first pipelines (Amplify): render the Flask app to dist/.
# The build image has python3 but may lack pip, so bootstrap one in a private venv.
set -euo pipefail

VENV=.buildenv
python3 --version

if [ ! -d "$VENV" ]; then
  python3 -m venv "$VENV" 2>/dev/null || { rm -rf "$VENV"; python3 -m venv --without-pip "$VENV"; }
fi
PY="$VENV/bin/python"
[ -x "$PY" ] || PY="$VENV/Scripts/python"   # Windows (Git Bash) for local testing

if ! "$PY" -m pip --version >/dev/null 2>&1; then
  echo "pip missing: bootstrapping with get-pip.py"
  ver=$("$PY" -c 'import sys; print("%d.%d" % sys.version_info[:2])')
  # Older Pythons have a pinned get-pip under /pip/<ver>/; current ones use the main script.
  curl -fsSL "https://bootstrap.pypa.io/pip/$ver/get-pip.py" -o "$VENV/get-pip.py" 2>/dev/null \
    || curl -fsSL "https://bootstrap.pypa.io/get-pip.py" -o "$VENV/get-pip.py"
  "$PY" "$VENV/get-pip.py" --quiet
fi

# Only Flask is needed to render; let pip pick versions compatible with this Python.
"$PY" -m pip install --quiet --disable-pip-version-check "flask==3.0.3"
"$PY" build.py
