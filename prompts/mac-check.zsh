STRESS=180 zsh <<'EOF'
# Can this Mac run Part V's models? Uses only what macOS has: downloads, installs and sends nothing.
# Change STRESS on the first line for a shorter or longer all-core test (seconds). Ctrl-C stops it.
typeset -F SECONDS
tmp=$(mktemp -d); mkdir "$tmp/out"
trap 'kill $(cat "$tmp/pids" 2>/dev/null) 2>/dev/null; rm -rf "$tmp"' EXIT  # stop the workers, remove the scratch folder
trap 'print "\nStopped."; exit 130' INT
gb() { printf '%.1f' $(( $1 / 1e9 )) }          # disk, in the GB Finder shows
gib() { printf '%.1f' $(( $1 / 1073741824. )) }  # memory, in the GB Apple quotes (16 GB)

chip=$(sysctl -n machdep.cpu.brand_string); model=$(sysctl -n hw.model); arch=$(uname -m)
mem=$(sysctl -n hw.memsize); cores=$(sysctl -n hw.ncpu)
pcores=$(sysctl -n hw.perflevel0.physicalcpu 2>/dev/null); ecores=$(sysctl -n hw.perflevel1.physicalcpu 2>/dev/null)
gpu=$(system_profiler SPDisplaysDataType 2>/dev/null | awk -F': ' '/Total Number of Cores/ {print $2; exit}')
os=$(sw_vers -productVersion); major=${os%%.*}
page=$(vm_stat | awk '/page size of/ {print $8}')
avail=$(vm_stat | awk -v p="$page" '/Pages (free|inactive|speculative):/ {gsub(/\./, "", $NF); s += $NF} END {print s * p}')
disk=$(( $(df -k ~ | awk 'NR == 2 {print $4}') * 1024 ))
power=$(pmset -g batt | sed -n "s/.*drawing from '\(.*\)'.*/\1/p"); lowpower=$(pmset -g | awk '/lowpowermode/ {print $2}')
chrome=$(defaults read "/Applications/Google Chrome.app/Contents/Info" CFBundleShortVersionString 2>/dev/null)

print "This Mac: $model, $chip ($arch), $cores CPU cores ($pcores performance, $ecores efficiency), ${gpu:-?} GPU cores"
print "Memory: $(gib $mem) GB in total, about $(gib $avail) GB free now. Disk: $(gb $disk) GB free. macOS $os."
print "Power: ${power:-unknown}${lowpower:+, Low Power Mode $([[ $lowpower == 1 ]] && print on || print off)}. Chrome: ${chrome:-not found}."
for t in brew node ollama; do command -v $t >/dev/null && print "  $t: installed" || print "  $t: not installed"; done

print "\nRequirements:"
[[ $arch == arm64 ]] && print "  Apple silicon: yes (Ollama uses the GPU; MLX works)" || print "  Apple silicon: NO (Ollama runs on the CPU only; MLX won't run)"
(( major >= 14 )) && print "  Ollama needs macOS 14 or later: OK" || print "  Ollama needs macOS 14 or later: update macOS first"
(( major >= 15 )) && print "  MLX (Chapter 45) needs macOS 15 or later: OK" || print "  MLX (Chapter 45) needs macOS 15 or later: update before Chapter 45"
if [[ -n $chrome ]]; then (( ${chrome%%.*} >= 148 )) && print "  Gemini Nano's Prompt API on web pages needs Chrome 148 or later: OK" || print "  Gemini Nano's Prompt API on web pages needs Chrome 148 or later: update Chrome"; fi

print "\nModels (sizes from Ollama's library, checked 2026-12-19; ~ marks an estimate):"
budget=$(( mem * 0.75 ))  # roughly what a model may use and still leave macOS room (approximate)
check() {  # name, download GB, in-use GB, in-use label
  local verdict
  if (( $3 * 1e9 > budget )); then verdict="too big for this Mac"
  elif (( $3 * 1e9 > avail )); then verdict="fits, but quit other apps first (only $(gib $avail) GB free now)"
  else verdict="fits"; fi
  printf '  %-15s %4.1f GB download, %4s GB in use: %s\n' $1 $2 $4 $verdict
}
check gemma4:e2b 4.6 7.5 7.5
check gemma4:e4b 6.6 9.5 9.5
check qwen3:4b 2.5 4 '~4'
check embeddinggemma 0.6 1 '~1'
need=14.3e9
(( disk > need )) && print "  All four need about 14.3 GB of disk: OK, $(gb $(( disk - need ))) GB left after" \
                  || print "  All four need about 14.3 GB of disk: free $(gb $(( need - disk ))) GB more"
(( disk - need < 10e9 )) && print "  Chrome removes Gemini Nano below 10 GB free: you'd go below it"
print "  Run one model at a time."

print "\nStress test: one core for 10 s, then all $cores cores for $STRESS s (the Mac gets warm)."
burn() { local -i n=0; local -F end=$(( SECONDS + $1 )); while (( SECONDS < end )); do repeat 2000; do (( n++ )); done; done; print $n }
window() {  # $1 workers, $2 seconds: prints millions of steps per second
  local i; rm -f "$tmp"/out/*(N)
  for i in {1..$1}; do burn $2 > "$tmp/out/$i" & print $! >> "$tmp/pids"; done; wait
  awk -v s="$2" '{t += $1} END {printf "%.1f", t / s / 1e6}' "$tmp"/out/*
}
single=$(window 1 10); print "  One core: $single M steps/s"
rates=()
for (( w = 0; w * 10 < STRESS; w++ )); do rates+=$(window $cores 10); printf '\r  All cores: %3d/%d s, %s M steps/s ' $(( (w + 1) * 10 )) $STRESS ${rates[-1]}; done
print
q=$(( ${#rates} >= 4 ? ${#rates} / 4 : 1 ))
first=$(print -l ${rates[1,q]} | awk '{s += $1} END {printf "%.1f", s / NR}')
last=$(print -l ${rates[-q,-1]} | awk '{s += $1} END {printf "%.1f", s / NR}')
drop=$(awk -v a="$first" -v b="$last" 'BEGIN {printf "%.0f", (a > 0 ? (1 - b / a) * 100 : 0)}')
print "  All cores: $first M steps/s in the first quarter, $last in the last ($( (( drop > 0 )) && print "$drop% slower" || print 'no slower' ))"
(( drop >= 15 )) && print "  It slows down as it heats: keep model runs short, and plug in." || print "  It held its speed under load."
print "\nDone. Copy everything above and send it to me."
EOF
