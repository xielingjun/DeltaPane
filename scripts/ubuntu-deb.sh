#!/bin/sh
# Native offline packaging for Ubuntu 24.04 arm64, after Vite and a release
# build with the custom-protocol feature. No installation or network requests.
set -eu
cd "$(dirname "$0")/.."
. /etc/os-release
[ "$ID" = ubuntu ] && [ "$VERSION_ID" = 24.04 ] && [ "$(dpkg --print-architecture)" = arm64 ] ||
  { echo 'Run on Ubuntu 24.04 arm64' >&2; exit 1; }
# In Debian version ordering a prerelease precedes its final release.
version=$(sed -n 's/^version = "\([0-9][0-9A-Za-z.+-]*\)"/\1/p' src-tauri/Cargo.toml | sed 's/-/~/')
test -n "$version"
out="target/release/bundle/deb/deltapane_${version}_arm64.deb"
mkdir -p "$(dirname "$out")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
install -Dm755 target/release/deltapane "$tmp/usr/bin/deltapane"
strip --strip-unneeded "$tmp/usr/bin/deltapane"
readelf -h "$tmp/usr/bin/deltapane" | grep -q AArch64
mkdir -p "$tmp/DEBIAN" "$tmp/usr/share/applications" "$tmp/usr/share/doc/deltapane"
for size in 32 64 128; do
  install -Dm644 "src-tauri/icons/${size}x${size}.png" "$tmp/usr/share/icons/hicolor/${size}x${size}/apps/deltapane.png"
done
install -Dm644 LICENSE "$tmp/usr/share/doc/deltapane/copyright"
install -Dm644 THIRD_PARTY_NOTICES.md "$tmp/usr/share/deltapane/THIRD_PARTY_NOTICES.md"
cp -R licenses "$tmp/usr/share/deltapane/"
cat >"$tmp/usr/share/applications/org.deltapane.desktop.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=DeltaPane
Comment=Compare and merge local files
Comment[zh_CN]=比较与合并本地文件
Exec=deltapane %F
TryExec=deltapane
Icon=deltapane
Categories=Development;Utility;
Terminal=false
DESKTOP
cat >"$tmp/DEBIAN/control" <<EOF
Package: deltapane
Version: $version
Section: devel
Priority: optional
Architecture: arm64
Maintainer: DeltaPane contributors
Depends: libc6 (>= 2.39), libgcc-s1, libgtk-3-0t64, libglib2.0-0t64, libwebkit2gtk-4.1-0, libjavascriptcoregtk-4.1-0, libsoup-3.0-0, libdbus-1-3, libcairo2, libcairo-gobject2, libgdk-pixbuf-2.0-0, libpango-1.0-0
Description: Offline file comparison and merge for text, JSON and folders
EOF
chmod 755 "$tmp" "$tmp/DEBIAN"
dpkg-deb --root-owner-group --build "$tmp" "$out"
