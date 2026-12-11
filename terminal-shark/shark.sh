#!/usr/bin/env bash
set -euo pipefail

source_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
build_dir="$(mktemp -d "${TMPDIR:-/tmp}/terminal-shark.XXXXXX")"
trap 'rm -rf -- "$build_dir"' EXIT
"${CC:-cc}" -std=c11 -O2 -Wall -Wextra -Wpedantic \
  "$source_dir/shark.c" -lm -o "$build_dir/shark"
"$build_dir/shark" "$@"
