#!/bin/sh
# Downloads the TRAIL benchmark (148 agent traces + labelled errors, MIT licence) into data/trail.
# Source: https://github.com/patronus-ai/trail-benchmark  (also on Hugging Face, gated: PatronusAI/TRAIL).
# The dataset authors ask that it not be reshared outside gated/private repos: never commit data/.
set -e
dest="$(dirname "$0")/../data/trail"
[ -d "$dest/.git" ] && { git -C "$dest" pull -q; exit 0; }
git clone -q --depth 1 --filter=blob:none --sparse https://github.com/patronus-ai/trail-benchmark.git "$dest"
git -C "$dest" sparse-checkout set --no-cone '/benchmarking/data/' '/benchmarking/processed_annotations_*/' '/LICENSE'
