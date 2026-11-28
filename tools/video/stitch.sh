#!/usr/bin/env bash
# Normalize and stitch the recorded segments into assets/demo/qlarc-demo.mp4.
#
# Playwright writes one webm per context with its own length and frame rate, so
# concatenating raw files drifts and breaks the 2:55 cap. This script instead
# forces every segment to the exact duration in tools/video/segments.json, at the
# same size and frame rate, and only then concatenates.
#
#   tools/video/stitch.sh [--audio narration.wav] [--allow-blank]
#
# Expects: assets/demo/raw/<segment-id>.webm (record.mjs renames each capture).
# Exits non-zero on a missing segment or a blank segment, unless --allow-blank.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RAW="$ROOT/assets/demo/raw"
WORK="$ROOT/assets/demo/.work"
OUT="$ROOT/assets/demo/qlarc-demo.mp4"
AUDIO=""
ALLOW_BLANK=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --audio) AUDIO="$2"; shift 2 ;;
    --allow-blank) ALLOW_BLANK=1; shift ;;
    *) echo "unknown flag: $1" >&2; exit 2 ;;
  esac
done

command -v ffmpeg >/dev/null || { echo "ffmpeg not installed" >&2; exit 2; }
mkdir -p "$WORK" "$(dirname "$OUT")"
rm -f "$WORK"/*.mp4 "$WORK"/list.txt

# id<TAB>target-seconds, straight from the plan.
PLAN="$(node -e '
const p = require(process.argv[1]);
for (const s of p.segments) console.log(`${s.id}\t${s.target}`);
' "$ROOT/tools/video/segments.json")"

FAILED=0
TOTAL=0
: > "$WORK/list.txt"

while IFS=$'\t' read -r id target; do
  src="$RAW/$id.webm"
  [[ -f "$src" ]] || src="$RAW/$id.mp4"
  if [[ ! -f "$src" ]]; then
    echo "MISSING  $id (expected $RAW/$id.webm)" >&2
    FAILED=1
    continue
  fi

  norm="$WORK/$id.mp4"
  ffmpeg -nostdin -y -v error -i "$src" \
    -vf "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30,tpad=stop_mode=clone:stop_duration=${target}" \
    -t "$target" -an -c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p "$norm"

  # Blank gate: a page with nothing painted has no spatial contrast, so luma
  # YMAX-YMIN collapses (white blank) or the clip is mostly black. Sample one
  # frame every half second and count the flat ones.
  stats="$(ffmpeg -nostdin -v error -i "$norm" \
    -vf "select='not(mod(n,15))',signalstats,metadata=print:file=-" \
    -f null - 2>/dev/null | awk -F= '
      /lavfi.signalstats.YMIN=/{ymin=$2}
      /lavfi.signalstats.YMAX=/{ymax=$2; n++; if (ymax-ymin < 30) flat++}
      END{ if(!n){print "0 0 0 0"; exit}
        printf "%.1f %.3f %d %d\n", (ymin+ymax)/2, flat/n, flat, n }')"
  read -r ymean flat frac_flat samples <<<"$stats"
  black="$(ffmpeg -nostdin -v info -i "$norm" -vf "blackdetect=d=0.4:pix_th=0.10" -an -f null - 2>&1 \
    | awk '/black_duration:/{for(i=1;i<=NF;i++) if($i ~ /black_duration:/){split($i,a,":"); t+=a[2]}} END{print t+0}')"

  flag=""
  awk -v f="$flat" 'BEGIN{exit !(f > 0.4)}' && flag="blank frames ($frac_flat of $samples)"
  awk -v b="$black" -v t="$target" 'BEGIN{exit !(b > t*0.5)}' && flag="${flag:+$flag + }mostly black"

  printf '%-16s %2ss  luma=%5.1f flat=%s black=%4.1fs %s\n' "$id" "$target" "$ymean" "$frac_flat" "$black" "${flag:+  <-- $flag}"
  if [[ -n "$flag" ]]; then
    if [[ $ALLOW_BLANK -eq 1 ]]; then
      echo "  allowed by --allow-blank"
    else
      echo "  BLANK: re-record this segment (or pass --allow-blank if it is intentional)" >&2
      FAILED=1
    fi
  fi

  echo "file '$norm'" >> "$WORK/list.txt"
  TOTAL=$((TOTAL + target))
done <<< "$PLAN"

[[ $FAILED -eq 0 ]] || { echo "not stitching: fix the segments above" >&2; exit 1; }

if [[ -n "$AUDIO" ]]; then
  [[ -f "$AUDIO" ]] || { echo "audio not found: $AUDIO" >&2; exit 2; }
  ffmpeg -nostdin -y -v error -f concat -safe 0 -i "$WORK/list.txt" -i "$AUDIO" \
    -c:v copy -c:a aac -b:a 160k -shortest -movflags +faststart "$OUT"
else
  ffmpeg -nostdin -y -v error -f concat -safe 0 -i "$WORK/list.txt" \
    -c:v copy -movflags +faststart "$OUT"
fi

echo
echo "wrote $OUT (plan: ${TOTAL}s)"
ffprobe -v error -show_entries format=duration:stream=codec_type,width,height,r_frame_rate \
  -of default=nw=1 "$OUT"

DUR="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT")"
awk -v d="$DUR" 'BEGIN{ if (d > 175) { printf "over the hard limit: %.1fs > 175s\n", d; exit 1 } }'
