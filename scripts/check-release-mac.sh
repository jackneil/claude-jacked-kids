#!/usr/bin/env bash
set -euo pipefail
# Installs the published Mac download the way a parent does and starts it once.
# Run it on a Mac with Apple silicon that has never seen the signing key, so that
# only Apple's own records can vouch for the app. Without a tag it takes the latest release.
#
#   bash scripts/check-release-mac.sh [tag]
TAG=${1:-}
RELEASES=https://github.com/jackneil/claude-jacked-kids/releases
if [ -n "$TAG" ]; then FROM="$RELEASES/download/$TAG"; else FROM="$RELEASES/latest/download"; fi
WORK=$(/usr/bin/mktemp -d)
DMG="$WORK/Jacked-Kids-Mac.dmg"
APP="$WORK/Applications/Jacked Kids.app"
PID=
cleanup() {
  [ -z "$PID" ] || kill "$PID" 2>/dev/null || true
  /usr/bin/hdiutil detach -force "$WORK/volume" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

/usr/bin/curl -fsSL -o "$WORK/SHA256SUMS.txt" "$FROM/SHA256SUMS.txt"
/usr/bin/curl -fsSL -o "$DMG" "$FROM/Jacked-Kids-Mac.dmg"
(cd "$WORK" && /usr/bin/grep '  Jacked-Kids-Mac.dmg$' SHA256SUMS.txt | /usr/bin/shasum -a 256 -c -)
/usr/bin/xcrun stapler validate "$DMG"
/usr/sbin/spctl --assess --type open --context context:primary-signature -vv "$DMG"

mkdir "$WORK/volume" "$WORK/Applications" "$WORK/home"
/usr/bin/hdiutil attach -nobrowse -readonly -mountpoint "$WORK/volume" "$DMG" >/dev/null
/usr/bin/ditto "$WORK/volume/Jacked Kids.app" "$APP"
/usr/bin/hdiutil detach "$WORK/volume" >/dev/null
/usr/sbin/spctl --assess --type execute -vv "$APP"
VERSION=$(/usr/bin/defaults read "$APP/Contents/Info" CFBundleShortVersionString)
[ -z "$TAG" ] || [ "v$VERSION" = "$TAG" ] || { echo "The download is version $VERSION, not $TAG." >&2; exit 1; }

# A throwaway home makes this a first start and keeps this machine's own files out of it.
HOME="$WORK/home" CFFIXED_USER_HOME="$WORK/home" "$APP/Contents/MacOS/Jacked Kids" > "$WORK/app.log" 2>&1 &
PID=$!
sleep 20
cat "$WORK/app.log"
kill -0 "$PID" 2>/dev/null || { echo "The app did not stay open." >&2; exit 1; }
if /usr/bin/grep -qE "Uncaught Exception|A JavaScript error occurred" "$WORK/app.log"; then
  echo "The app reported an error while starting." >&2
  exit 1
fi
kill "$PID"
wait "$PID" 2>/dev/null || true
PID=
# Starting it must not have changed a file inside it.
/usr/bin/codesign --verify --deep --strict "$APP"
echo "KIDS_DMG_OK $VERSION (checksum, signed and notarized, installed, started, seal intact)"
