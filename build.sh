#!/bin/zsh
# Builds dist/Broadside.app (native macOS wrapper around the game in ./game)
set -e
cd "$(dirname "$0")"
APP=dist/Broadside.app
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
swiftc -O -o "$APP/Contents/MacOS/Broadside" mac/main.swift -framework Cocoa -framework WebKit
cp -R game "$APP/Contents/Resources/game"
rm -f "$APP/Contents/Resources/game/t.html" "$APP/Contents/Resources/game/t.js"
TMP=$(mktemp -d)
swift mac/icon.swift "$TMP/Broadside.iconset"
iconutil -c icns "$TMP/Broadside.iconset" -o "$APP/Contents/Resources/Broadside.icns"
rm -rf "$TMP"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Broadside</string>
  <key>CFBundleDisplayName</key><string>Broadside</string>
  <key>CFBundleIdentifier</key><string>local.broadside.game</string>
  <key>CFBundleExecutable</key><string>Broadside</string>
  <key>CFBundleIconFile</key><string>Broadside</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.action-games</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>NSPrincipalClass</key><string>NSApplication</string>
</dict></plist>
PLIST
codesign --force --deep -s - "$APP" >/dev/null 2>&1 || true
echo "Built $APP"
