#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$(uname -s)" != Darwin ]]; then
  echo '需要 macOS、Xcode 和 iPhoneOS SDK。' >&2
  exit 2
fi
xcrun --sdk iphoneos --show-sdk-path
bash Scripts/dependencies.sh
mkdir -p Build
xcodebuild -project ServerManager.xcodeproj -scheme ServerManager -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath "$PWD/Build/Derived" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build
app="$PWD/Build/Derived/Build/Products/Release-iphoneos/ServerManager.app"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/Payload"
ditto "$app" "$stage/Payload/ServerManager.app"
product="$stage/Payload/ServerManager.app"
if codesign -dv "$product" >/dev/null 2>&1; then codesign --remove-signature "$product"; fi
test -x "$product/ServerManager"
test -f "$product/Web/index.html"
lipo "$product/ServerManager" -verify_arch arm64
xcrun vtool -show-build "$product/ServerManager" | grep -Eq 'platform +IOS$'
if codesign -dv "$product" >/dev/null 2>&1; then echo '检测到残留签名' >&2; exit 1; fi
/usr/libexec/PlistBuddy -c 'Print :CFBundleDisplayName' "$product/Info.plist" | grep -Fx '服务器管理'
(cd "$stage" && /usr/bin/zip -q -r -y ServerManager-unsigned.ipa Payload)
unzip -tq "$stage/ServerManager-unsigned.ipa"
mv "$stage/ServerManager-unsigned.ipa" Build/
(cd Build && shasum -a 256 ServerManager-unsigned.ipa > SHA256.txt)

