#!/bin/bash
# Günlük uygulamasını Uygulamalar klasörüne kurar. Yeniden çalıştırmak
# uygulamayı günceller; günlük yazılarına dokunmaz.
# Yalnızca macOS ile hazır gelen araçları kullanır.
set -euo pipefail

SURUM="45.8.2"
OZET="4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e"
DOSYA="electron-v${SURUM}-darwin-arm64.zip"
ADRES="https://github.com/electron/electron/releases/download/v${SURUM}/${DOSYA}"

KAYNAK="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HEDEF_KLASOR="${GUNLUK_HEDEF:-/Applications}"

dur() { echo "HATA: $*" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || dur "Bu betik yalnızca macOS içindir."
[ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = "1" ] || dur "Apple işlemcili (M1/M2/M3…) bir Mac gerekiyor."
[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 13 ] || dur "macOS 13 (Ventura) veya daha yenisi gerekiyor."

if [ ! -w "$HEDEF_KLASOR" ]; then
  HEDEF_KLASOR="$HOME/Applications"
  mkdir -p "$HEDEF_KLASOR"
fi
HEDEF="$HEDEF_KLASOR/Gunluk.app"
if pgrep -f "$HEDEF/Contents/MacOS/" >/dev/null; then
  dur "Günlük şu anda açık. Kapatıp yeniden dene."
fi

GECICI="$(mktemp -d)"
trap 'rm -rf "$GECICI"' EXIT

echo "1/3  Uygulama altyapısı indiriliyor (yaklaşık 120 MB, yalnızca kurulumda)…"
curl -fL --retry 3 --progress-bar -o "$GECICI/$DOSYA" "$ADRES" || dur "İndirilemedi. İnternet bağlantını kontrol et."
echo "$OZET  $GECICI/$DOSYA" | shasum -a 256 -c - >/dev/null || dur "İndirilen dosya doğrulanamadı."

echo "2/3  Uygulama hazırlanıyor…"
ditto -x -k "$GECICI/$DOSYA" "$GECICI/acik"
APP="$GECICI/acik/Electron.app"
PLIST="$APP/Contents/Info.plist"
rm -f "$APP/Contents/Resources/default_app.asar" "$APP/Contents/Resources/electron.icns"
cp -R "$KAYNAK/uygulama" "$APP/Contents/Resources/app"
cp "$KAYNAK/simge.icns" "$APP/Contents/Resources/simge.icns"
plutil -replace CFBundleName -string "Günlük" "$PLIST"
plutil -replace CFBundleDisplayName -string "Günlük" "$PLIST"
plutil -replace CFBundleIdentifier -string "local.gunluk" "$PLIST"
plutil -replace CFBundleIconFile -string "simge.icns" "$PLIST"
plutil -replace LSApplicationCategoryType -string "public.app-category.lifestyle" "$PLIST"
plutil -remove ElectronAsarIntegrity "$PLIST"
xattr -cr "$APP"
# Bu Mac'e özel yerel imza; Apple geliştirici hesabı gerekmez.
codesign --force --deep --sign - "$APP" 2>/dev/null || dur "Uygulama imzalanamadı."
codesign --verify --deep "$APP" || dur "Uygulama imzası doğrulanamadı."

echo "3/3  Kuruluyor: $HEDEF"
rm -rf "$HEDEF"
ditto "$APP" "$HEDEF"

echo "Tamam. Günlük açılıyor; sonra Launchpad veya Spotlight'tan \"Gunluk\" diye bulabilirsin."
open "$HEDEF"
