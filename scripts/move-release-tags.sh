#!/usr/bin/env bash
# Moves the release tags `vX` and `vX.Y` to a stable release `vX.Y.Z`, so callers that pin a moving tag get it.
# A moving tag moves only when the release is the newest stable one of its line: releasing v0.24.3 after v0.25.0 moves
# v0.24 but leaves v0 on v0.25.0. Prereleases (`v1.0.0-rc.1`) move nothing.
#
# Usage: scripts/move-release-tags.sh <vX.Y.Z> [--dry-run] [--remote <name>]
# Run from a clone with every tag fetched (`git fetch --force --tags`). --dry-run prints what would move and pushes
# nothing.
set -euo pipefail

usage() {
  echo "Usage: $0 <vX.Y.Z> [--dry-run] [--remote <name>]" >&2
  exit 2
}

version=''
dry_run=false
remote=origin
while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run) dry_run=true ;;
    --remote)
      [ "$#" -ge 2 ] || usage
      remote="$2"
      shift
      ;;
    -*) usage ;;
    *)
      [ -z "$version" ] || usage
      version="$1"
      ;;
  esac
  shift
done
[ -n "$version" ] || usage

version="v${version#v}"
if [[ "$version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+- ]]; then
  echo "$version is a prerelease: no moving tag moves."
  exit 0
fi
if ! [[ "$version" =~ ^v([0-9]+)\.([0-9]+)\.[0-9]+$ ]]; then
  echo "::error::'$version' is not a stable release version (vMAJOR.MINOR.PATCH)." >&2
  exit 1
fi
major="v${BASH_REMATCH[1]}"
minor="v${BASH_REMATCH[1]}.${BASH_REMATCH[2]}"

if ! sha=$(git rev-parse -q --verify "refs/tags/$version^{commit}"); then
  echo "::error::Release tag $version does not exist; fetch the tags first." >&2
  exit 1
fi

# The newest stable release whose tag starts with the prefix (`v0.` or `v0.25.`); moving tags never match.
newest() {
  git tag --list "$1*" | { grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' || true; } | sed 's/^v//' \
    | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1 | sed 's/^./v&/'
}

for tag in "$minor" "$major"; do
  latest=$(newest "$tag.")
  if [ "$latest" != "$version" ]; then
    echo "$tag stays: ${latest:-no release} is the newest release of its line, not $version."
    continue
  fi
  current=$(git rev-parse -q --verify "refs/tags/$tag^{commit}" || true)
  if [ "$current" = "$sha" ]; then
    echo "$tag already points to $version ($sha)."
    continue
  fi
  if [ "$dry_run" = true ]; then
    echo "Would move $tag to $version ($sha): git tag --force $tag $sha && git push --force $remote refs/tags/$tag"
    continue
  fi
  git tag --force "$tag" "$sha" -m "Release $version"
  git push --force "$remote" "refs/tags/$tag"
  echo "Moved $tag to $version ($sha)."
done
