#!/usr/bin/env bash
set -euo pipefail
# Builds, signs and notarizes the Jacked Kids Mac release from a source tarball,
# on the Mac that holds the Developer ID key. This is how a release is made until the
# signing secrets of the desktop workflow exist. Over SSH the keychain is closed: start
# it through packaging/macos/run_in_desktop_session.sh of the Jacked repository.
#   APPLE_KEYCHAIN_PROFILE=<profile> bash scripts/release-mac-local.sh <source.tar.gz> <version> <out-dir>
SRC=${1:?source tarball}
VERSION=${2:?version, e.g. 1.1.0}
OUT=${3:?output directory}
: "${APPLE_KEYCHAIN_PROFILE:?APPLE_KEYCHAIN_PROFILE (a notarytool keychain profile) is required}"
export PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin
IDENTITY="Developer ID Application: Jack Neil (H8935EWUM5)"
# The keychain also holds development and App Store identities: name the one to use.
export CSC_NAME="Jack Neil (H8935EWUM5)"
# What the installed 1.0.0 demands of an update: its own designated requirement.
INSTALLED_RULE='=identifier "com.jackmd.jackedkids" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "H8935EWUM5"'

WORK=$(/usr/bin/mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/src" "$OUT"
[ -z "$(ls -A "$OUT")" ] || { echo "$OUT is not empty." >&2; exit 1; }
/usr/bin/tar -xzf "$SRC" -C "$WORK/src"
cd "$WORK/src"

node --version
[ "$(node -p "require('./package.json').version")" = "$VERSION" ] || { echo "The source is not version $VERSION." >&2; exit 1; }
npm ci --ignore-scripts
node node_modules/electron/install.js
npm test
npm run build:mac -- --config.forceCodeSigning=true

APP="dist/mac-arm64/Jacked Kids.app"
DMG=dist/Jacked-Kids-Mac.dmg
ZIP=dist/Jacked-Kids-Mac.zip
/usr/bin/codesign --verify --deep --strict "$APP"
/usr/bin/codesign --verify -R "$INSTALLED_RULE" "$APP"
/usr/bin/codesign -dv --verbose=4 "$APP" 2>&1 | /usr/bin/grep -E "^(Identifier|Authority|TeamIdentifier|Timestamp)="
/usr/bin/xcrun stapler validate "$APP"
/usr/sbin/spctl --assess --type execute -vv "$APP"

# electron-builder signs and notarizes the app, not the disk image around it.
/usr/bin/codesign --sign "$IDENTITY" --timestamp "$DMG"
/usr/bin/xcrun notarytool submit "$DMG" --keychain-profile "$APPLE_KEYCHAIN_PROFILE" --wait | /usr/bin/tee "$WORK/notary.txt"
/usr/bin/grep -q "status: Accepted" "$WORK/notary.txt" || { echo "Apple did not accept the disk image." >&2; exit 1; }
/usr/bin/xcrun stapler staple "$DMG"
/usr/bin/xcrun stapler validate "$DMG"
/usr/sbin/spctl --assess --type open --context context:primary-signature -vv "$DMG"

# The app inside the updater ZIP is the notarized one, and an installed 1.0.0 takes it.
mkdir "$WORK/unzipped"
/usr/bin/ditto -x -k "$ZIP" "$WORK/unzipped"
/usr/bin/codesign --verify --deep --strict "$WORK/unzipped/Jacked Kids.app"
/usr/bin/codesign --verify -R "$INSTALLED_RULE" "$WORK/unzipped/Jacked Kids.app"
/usr/bin/xcrun stapler validate "$WORK/unzipped/Jacked Kids.app"
[ "$(/usr/bin/defaults read "$WORK/unzipped/Jacked Kids.app/Contents/Info" CFBundleShortVersionString)" = "$VERSION" ]

cp "$DMG" "$ZIP" "$ZIP.blockmap" "$OUT/"
# Updater metadata names the ZIP only, as 1.0.0 did: the disk image changed when it was signed.
# The ZIP lines must be the ones electron-builder wrote itself.
echo "--- electron-builder's own latest-mac.yml"
cat dist/latest-mac.yml
ZIP="$OUT/Jacked-Kids-Mac.zip" VERSION="$VERSION" node -e '
const fs = require("node:fs"), crypto = require("node:crypto");
const zip = fs.readFileSync(process.env.ZIP);
const sha512 = crypto.createHash("sha512").update(zip).digest("base64");
const built = fs.readFileSync(process.argv[2], "utf8");
for (const line of ["version: " + process.env.VERSION, "sha512: " + sha512, "size: " + zip.length, "path: Jacked-Kids-Mac.zip"]) {
  if (!built.includes(line)) { console.error("electron-builder disagrees: " + line); process.exit(1); }
}
const lines = ["version: " + process.env.VERSION, "files:", "  - url: Jacked-Kids-Mac.zip", "    sha512: " + sha512,
  "    size: " + zip.length, "path: Jacked-Kids-Mac.zip", "sha512: " + sha512, "releaseDate: \u0027" + new Date().toISOString() + "\u0027", ""];
fs.writeFileSync(process.argv[1], lines.join("\n"));
' "$OUT/latest-mac.yml" "$WORK/src/dist/latest-mac.yml"
cd "$OUT"
/usr/bin/shasum -a 256 Jacked-Kids-Mac.dmg Jacked-Kids-Mac.zip latest-mac.yml Jacked-Kids-Mac.zip.blockmap > SHA256SUMS.txt
echo "--- the release's latest-mac.yml and SHA256SUMS.txt"
cat latest-mac.yml SHA256SUMS.txt
echo "KIDS_RELEASE_READY $OUT $VERSION"
