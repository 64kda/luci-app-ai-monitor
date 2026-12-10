#!/bin/sh
set -eu

version=${1:-0.2.1}
out_dir=${2:-"$(pwd)/dist"}
case "$version" in
  ''|*[!0-9.]*|.*|*.) echo 'Version must contain only digits and dots.' >&2; exit 2 ;;
esac

repo_dir=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
mkdir -p "$out_dir"
out_dir=$(CDPATH= cd -- "$out_dir" && pwd)
work_dir=$(mktemp -d)
trap 'rm -rf "$work_dir"' EXIT HUP INT TERM
stage="$work_dir/ai-monitor"
mkdir -p "$stage"
cp "$repo_dir/README.md" "$repo_dir/TEST-RESULTS.txt" "$repo_dir/install.sh" "$repo_dir/uninstall.sh" "$stage/"
cp -R "$repo_dir/root" "$stage/root"

archive="$out_dir/ai-monitor-$version.tar.gz"
tar --sort=name --mtime='UTC 1970-01-01' --owner=0 --group=0 --numeric-owner \
  -C "$work_dir" -cf - ai-monitor | gzip -n > "$archive"
(cd "$out_dir" && sha256sum "$(basename "$archive")" > "$(basename "$archive").sha256")
printf 'Created %s and checksum file.\n' "$archive"

