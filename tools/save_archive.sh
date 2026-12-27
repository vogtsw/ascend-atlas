#!/usr/bin/env bash
# Run only in the disposable Actions checkout after sync_issues.py or sync_prs.py.
set -euo pipefail
case "$1" in
  issues|prs) archive="data/$1.json" ;;
  *) exit 2 ;;
esac
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
base=$(git rev-parse "HEAD:$archive")
cp "$archive" "$RUNNER_TEMP/$1.json"
git restore -- "$archive" data/progress.json
for attempt in 1 2 3; do
  git fetch origin main
  git checkout --detach origin/main
  if [[ $(git rev-parse "HEAD:$archive") != "$base" ]]; then
    echo "::error::Source archive changed during sync; retry with the current cursor."
    exit 1
  fi
  cp "$RUNNER_TEMP/$1.json" "$archive"
  python3 tools/progress.py
  python3 tools/build_evidence.py
  git add "$archive" data/progress.json data/scouting.json data/diagnostics.json data/solutions.json data/by-scene
  if git diff --cached --quiet; then break; fi
  git commit -m "Sync $1 and rebuild linked evidence"
  if git push origin HEAD:main; then break; fi
  if [[ $attempt == 3 ]]; then exit 1; fi
done
# Keep successful repositories, but never report a partial sync as green.
python3 - "$archive" <<'PY'
import json, sys
from pathlib import Path
data = json.loads(Path(sys.argv[1]).read_bytes())
print(len(data["records"]), "records;", len(data["synced"]), "repository cursors")
if data["failed"]:
    sys.exit("Incomplete sync: " + ", ".join(data["failed"]))
PY
