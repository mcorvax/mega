#!/bin/sh
set -eu
cd "$(dirname "$0")"

version=v22.24.0
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) platform=linux-x64 ;;
  Linux-aarch64|Linux-arm64) platform=linux-arm64 ;;
  Darwin-x86_64) platform=darwin-x64 ;;
  Darwin-arm64) platform=darwin-arm64 ;;
  *) echo "MEGA requires x64 or ARM64 Linux or macOS." >&2; exit 1 ;;
esac

runtime="$PWD/.runtime"
name="node-$version-$platform"
mkdir -p "$runtime"
if [ ! -x "$runtime/$name/bin/npm" ]; then
  temp=$(mktemp -d "$runtime/install.XXXXXX")
  trap 'rm -rf "$temp"' EXIT
  echo "Downloading Node.js $version with npm..."
  curl -fSL --retry 2 "https://nodejs.org/dist/$version/$name.tar.gz" -o "$temp/$name.tar.gz"
  grep "  $name.tar.gz$" node-shasums.txt > "$temp/checksum"
  if command -v sha256sum >/dev/null; then
    (cd "$temp" && sha256sum -c checksum)
  else
    (cd "$temp" && shasum -a 256 -c checksum)
  fi
  tar -xzf "$temp/$name.tar.gz" -C "$temp"
  mv "$temp/$name" "$runtime/"
fi

export PATH="$runtime/$name/bin:$PATH"
export npm_config_cache="$runtime/npm-cache"
# The optional node package is only needed for the manual npm installation.
"$runtime/$name/bin/npm" ci --omit=optional --no-audit --no-fund
echo "MEGA installed. Start with .runtime/$name/bin/node server.js"
