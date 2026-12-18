#!/bin/sh
# Downloads the lab's corpus: twelve public-domain books from Project Gutenberg, as plain text,
# into this folder. Run it once; it skips a book it already has. The books stay on your machine:
# .gitignore keeps them out of the repo.
#
# Project Gutenberg asks automated tools to use a mirror rather than its website, and to wait
# between files, so this script reads PGLAF's mirror and waits 2 seconds after each download.
# Set GUTENBERG_MIRROR to use another mirror that serves the same cache/epub paths.
set -eu
cd "$(dirname "$0")"
MIRROR=${GUTENBERG_MIRROR:-https://gutenberg.pglaf.org}
# Pride and Prejudice, Moby Dick, Sherlock Holmes, Frankenstein, Alice in Wonderland, A Tale of
# Two Cities, Dracula, The Picture of Dorian Gray, War and Peace, Don Quixote, Great Expectations,
# and Huckleberry Finn.
for id in 1342 2701 1661 84 11 98 345 174 2600 996 1400 76; do
  if [ -s "pg$id.txt" ]; then
    continue
  fi
  echo "downloading book $id"
  curl -sSf -o "pg$id.txt.part" "$MIRROR/cache/epub/$id/pg$id.txt"
  mv "pg$id.txt.part" "pg$id.txt"
  sleep 2
done
ls -l pg*.txt | awk '{ total += $5 } END { printf "%d books, %.1f MB\n", NR, total / 1e6 }'
