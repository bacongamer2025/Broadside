#!/bin/zsh
# Builds dist/Broadside-Windows.zip. Needs electron-v45.6.1-win32-x64.zip from github.com/electron/electron/releases
# usage: ./build-win.sh path/to/electron-win32-x64.zip
set -e
ZIP=${1:A}; cd "$(dirname "$0")"; OUT=dist/win/Broadside
rm -rf dist/win dist/Broadside-Windows.zip; mkdir -p $OUT; unzip -q "$ZIP" -d $OUT
mv $OUT/electron.exe $OUT/Broadside.exe; rm -f $OUT/resources/default_app.asar $OUT/version
mkdir -p $OUT/resources/app; cp pc/{main.js,preload.js,server.js,upnp.js,package.json} $OUT/resources/app/; cp -R game $OUT/resources/app/game; find $OUT -name .DS_Store -delete; find $OUT/locales -name '*.pak' ! -name 'en-US.pak' -delete
T=$(mktemp -d); swift mac/icon.swift "$T/i.iconset"; python3 -I pc/brand.py $OUT/Broadside.exe "$T/i.iconset"; rm -rf "$T"
printf 'Broadside for Windows\r\n\r\n1. Put this whole folder anywhere you like. Keep the files together.\r\n2. Double-click Broadside.exe.\r\n3. Windows may say it does not know the app, because it has no paid signature. Click "More info", then "Run anyway".\r\n4. If you host a match, Windows asks about the firewall. Click Allow. If your home network is set to Public in Windows, tick Public too, or friends cannot get in.\r\n\r\nPlaying with a friend somewhere else: both of you need this app. The host presses Online, then Host a match, and sends the game code it shows. The friend goes to Online, types the code under Join a match and presses Join. If no code appears, turn on UPnP in your router settings, or forward TCP port 8793 to the host PC. Invite codes work as a backup.\r\n\r\nF11 or Alt+Enter: full screen on and off. Quit is in the menu (Esc).\r\nGraphics: Settings, then pick a preset. Beast is the top one, for cards like the RTX 5070.\r\n' > "$OUT/Read me.txt"
(cd dist/win && zip -qr -X ../Broadside-Windows.zip Broadside); ls -lh dist/Broadside-Windows.zip
