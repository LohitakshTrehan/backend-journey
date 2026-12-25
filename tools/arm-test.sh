#!/usr/bin/env bash
# Run a Part VII Java lab's tests on an ARM processor.
#
# Usage, from a lab's folder:   ../../tools/arm-test.sh
#        or from anywhere:      tools/arm-test.sh labs/ch58-concurrency
# REPEAT=5 runs the suite five times (default 1).
#
# Why: x86 never reorders two loads or two stores, and ARM may, so code with a missing memory
# barrier can pass on an x86 machine and fail on an ARM one, such as an M1 Mac.
#
# On an ARM machine with an ARM build of Java, it runs `mvn test` here. On anything else it says
# why the run here can't show ARM's reorderings, and asks whether to run the tests on GitHub's
# ARM runner instead: only `y` and Enter starts it. That needs the `gh` command-line tool,
# signed in (`brew install gh`, then `gh auth login`), and the branch pushed, since GitHub tests
# what was pushed. A private repo's runs count against its Actions allowance. Any other answer
# runs the tests here, on this machine's processor.
set -euo pipefail

workflow=part7-arm.yml
lab=${1:-.}
if [ ! -f "$lab/pom.xml" ]; then
  echo "no pom.xml in $lab: run this from a Java lab's folder, or name one, such as tools/arm-test.sh labs/ch58-concurrency" >&2
  exit 2
fi
lab=$(cd "$lab" && pwd)
root=$(git -C "$lab" rev-parse --show-toplevel)
rel=${lab#"$root"/}
repeat=${REPEAT:-1}

# The processor, not the shell: a shell under Rosetta reports x86_64 on an Apple silicon Mac.
arm_cpu() {
  if [ "$(uname -s)" = Darwin ]; then
    [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = 1 ]
  else
    case "$(uname -m)" in aarch64 | arm64) return 0 ;; *) return 1 ;; esac
  fi
}

# The JVM's own architecture: an x86 JDK on an M1 runs under Rosetta, which keeps x86's
# memory ordering, so it would hide ARM's reorderings too.
jvm_arch() {
  java -XshowSettings:properties -version 2>&1 | awk -F'= ' '/^ *os\.arch =/ {print $2; exit}'
}

run_here() {
  cd "$lab"
  for i in $(seq 1 "$repeat"); do
    [ "$repeat" -gt 1 ] && echo "== run $i of $repeat"
    mvn -q test
  done
  echo "$rel: every test passed ($repeat run(s), $1)."
}

if arm_cpu; then
  arch=$(jvm_arch)
  case "$arch" in
    aarch64 | arm64)
      echo "ARM processor, ARM Java ($arch): running $rel's tests here."
      run_here "ARM"
      exit 0
      ;;
    *)
      echo "This is an ARM machine, but java is an $arch build, which runs under Rosetta with x86's"
      echo "memory ordering. Point JAVA_HOME at an ARM JDK (Homebrew's openjdk@21 is one) and run again."
      exit 1
      ;;
  esac
fi

echo "This machine's processor is $(uname -m), not ARM, so a run here can't show ARM's reorderings."
answer=n
if [ -t 0 ]; then
  read -r -p "Run $rel's tests on GitHub's ARM runner instead? It uses the repo's Actions allowance. [y/N] " answer || answer=n
fi
case "$answer" in
  y | Y) ;;
  *)
    echo "Running the tests here, on $(uname -m)."
    run_here "$(uname -m)"
    exit 0
    ;;
esac

if ! command -v gh > /dev/null; then
  echo "This needs GitHub's gh tool: brew install gh, then gh auth login." >&2
  exit 1
fi
branch=$(git -C "$root" rev-parse --abbrev-ref HEAD)
upstream=$(git -C "$root" rev-parse --verify --quiet '@{u}' || true)
if [ -z "$upstream" ] || [ "$upstream" != "$(git -C "$root" rev-parse HEAD)" ] || [ -n "$(git -C "$root" status --porcelain -- "$rel")" ]; then
  echo "GitHub tests what was pushed: commit and push $branch first (git push -u origin $branch)." >&2
  exit 1
fi
url=$(git -C "$root" remote get-url origin)
repo=$(printf '%s\n' "$url" | sed -E 's#^(https://[^/]+/|git@[^:]+:)##; s#\.git$##')

since=$(date -u +%Y-%m-%dT%H:%M:%SZ)
gh api -X POST "repos/$repo/actions/workflows/$workflow/dispatches" \
  -f ref="$branch" -f "inputs[lab]=$rel" -f "inputs[repeat]=${REPEAT:-5}" > /dev/null
echo "Started $workflow on $branch for $rel. Waiting for GitHub to pick it up..."

run=""
for _ in $(seq 1 30); do
  sleep 5
  run=$(gh api "repos/$repo/actions/workflows/$workflow/runs?branch=$branch&event=workflow_dispatch&per_page=5" \
    --jq "[.workflow_runs[] | select(.created_at >= \"$since\")][0].id // empty")
  [ -n "$run" ] && break
done
if [ -z "$run" ]; then
  echo "GitHub hasn't listed the run yet: look in the repo's Actions tab." >&2
  exit 1
fi
echo "Run $run: https://github.com/$repo/actions/runs/$run"

while :; do
  status=$(gh api "repos/$repo/actions/runs/$run" --jq .status)
  [ "$status" = completed ] && break
  sleep 15
done
conclusion=$(gh api "repos/$repo/actions/runs/$run" --jq .conclusion)
for job in $(gh api "repos/$repo/actions/runs/$run/jobs" --jq '.jobs[].id'); do
  gh api "repos/$repo/actions/jobs/$job/logs" | grep -E 'tests, [0-9]+ failed|^.{29}(CAUGHT|ACCEPTED|TIMEOUT|NO-BUILD) |mutants, [0-9]+ accepted|::error::' |
    sed -E 's/^.{29}//' || true
done
echo "On GitHub's ARM runner: $conclusion."
[ "$conclusion" = success ]
