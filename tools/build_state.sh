#!/bin/bash
# Rebuilds the starting state of chapter N (6 to 13): the reference app at the end of chapter N-1,
# plus starters/chNN. Use it to recount a chapter's failing tests after a change.
#
# Usage: REF=<reference-solutions worktree>/solutions MODULES=<a node_modules folder> \
#          tools/build_state.sh N DEST
#   REF      the reference branch's solutions/ folder (git worktree add <dir> reference-solutions)
#   MODULES  a node_modules folder with every package the app uses, linked into DEST
#   DEST     a new folder; it must not exist yet
# Then: cd DEST && TEST_DATABASE_URL=... npm test
set -e
N=$1; DEST=$2
: "${REF:?set REF to the solutions folder of a reference-solutions worktree}"
: "${MODULES:?set MODULES to a node_modules folder}"
STARTERS=$(cd "$(dirname "$0")/.." && pwd)/starters
mkdir "$DEST"
(cd "$REF/notes-app" && tar --exclude=node_modules -cf - .) | (cd "$DEST" && tar -xf -)
# Remove every file that chapter N or a later one adds.
for c in $(seq "$N" 13); do
  dir=$STARTERS/ch$(printf "%02d" "$c")
  [ -d "$dir" ] || continue
  (cd "$dir" && find . -type f) | while read -r f; do rm -f "$DEST/$f"; done
done
# Put back the files a later chapter changed, as they were at the end of chapter N-1.
P=$(printf "%02d" $((N - 1)))
if [ "$N" = 7 ]; then
  cp "$REF/earlier-versions/ch06-app.mjs" "$DEST/app.mjs"
  for f in config server store-pg; do cp "$REF/earlier-versions/ch07-$f.mjs" "$DEST/$f.mjs"; done
  cp "$REF/earlier-versions/ch07-package.json" "$DEST/package.json"
else
  for f in "$REF"/earlier-versions/ch$P-*; do
    [ -e "$f" ] || continue
    b=$(basename "$f"); cp "$f" "$DEST/${b#ch$P-}"
  done
fi
# Files the learner writes in a chapter, which no starter brings.
if [ "$N" -le 12 ]; then rm -f "$DEST/migrations/004_note_tags_by_tag.sql"; fi
cp -R "$STARTERS/ch$(printf "%02d" "$N")/." "$DEST/"
ln -s "$MODULES" "$DEST/node_modules"
