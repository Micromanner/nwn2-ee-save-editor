#!/bin/bash
# Build the Arch package inside an archlinux container, as root.
# release.yml and test-build.yml both call this after installing git and
# checking out the repo. Locally:
#   podman run --rm --network=host -v "$PWD":/src -w /src docker.io/library/archlinux:latest \
#     bash packaging/arch/ci-build.sh
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${root}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "ci-build.sh must run as root on Arch Linux" >&2
  exit 1
fi

package_version() {
  sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' "${root}/package.json"
}

requested="${1:-}"
detected="$(package_version)"
if [[ -z "${detected}" ]]; then
  echo "could not read version from package.json" >&2
  exit 1
fi
if [[ -n "${requested}" && "${requested}" != "${detected}" ]]; then
  echo "version ${requested} does not match package.json (${detected})" >&2
  exit 1
fi
version="${requested:-${detected}}"
if [[ ! "${version}" =~ ^[0-9A-Za-z._+-]+$ ]]; then
  echo "unsupported version '${version}'" >&2
  exit 1
fi
if [[ "$(uname -m)" != "x86_64" ]]; then
  echo "this build expects x86_64, found $(uname -m)" >&2
  exit 1
fi

if ! command -v runuser >/dev/null; then
  echo "runuser is missing (util-linux)" >&2
  exit 1
fi

sed -i 's/^#ParallelDownloads.*/ParallelDownloads = 8/' /etc/pacman.conf

retry() {
  local attempt
  for attempt in 1 2 3; do
    if "$@"; then
      return 0
    fi
    echo "attempt ${attempt} failed: $*" >&2
    sleep 10
  done
  return 1
}

retry pacman -Syu --noconfirm
retry pacman -S --noconfirm --needed \
  base-devel \
  nodejs \
  npm \
  rust \
  webkit2gtk-4.1 \
  gtk3 \
  librsvg \
  gst-plugins-base \
  gst-plugins-good \
  hicolor-icon-theme \
  desktop-file-utils \
  file \
  namcap

rustc --version
node --version
echo "webkit2gtk $(pkg-config --modversion webkit2gtk-4.1)"
pacman -Qi rust | grep -E '^(Name|Version|Provides)'
# `cargo` is a provide, not its own package. rust (and rustup) both provide it.
if ! pacman -T cargo nodejs npm >/dev/null; then
  echo "nodejs, npm, or the cargo provider is not installed" >&2
  pacman -T cargo nodejs npm || true
  exit 1
fi
gst-inspect-1.0 appsink >/dev/null
echo "gstreamer element appsink: present"

if ! id builder >/dev/null 2>&1; then
  useradd --create-home --user-group builder
fi

find "${root}/packaging/arch" -maxdepth 1 -type f -name '*.pkg.tar.zst' -delete
find "${root}" -maxdepth 1 -type f -name 'NWN2EE-Save-Editor-*-Arch-x86_64.pkg.tar.zst' -delete
chown -R builder:builder "${root}"

makepkg_env=(env "PACKAGER=NWN2EE Save Editor <https://github.com/Micromanner/nwn2-ee-save-editor>")
if [[ -n "${CARGO_BUILD_JOBS:-}" ]]; then
  makepkg_env+=("CARGO_BUILD_JOBS=${CARGO_BUILD_JOBS}")
fi

(
  cd "${root}/packaging/arch"
  runuser -u builder -- "${makepkg_env[@]}" makepkg --noconfirm --force --cleanbuild
)

mapfile -t built < <(find "${root}/packaging/arch" -maxdepth 1 -type f -name '*.pkg.tar.zst' | sort)
if (( ${#built[@]} != 1 )); then
  echo "expected one package, found ${#built[@]}" >&2
  printf '  %s\n' "${built[@]}" >&2
  exit 1
fi

asset="${root}/NWN2EE-Save-Editor-${version}-Arch-x86_64.pkg.tar.zst"
cp -f "${built[0]}" "${asset}"
sha256sum "${asset}"
du -h "${asset}"

bsdtar -xOf "${asset}" .PKGINFO | tee /tmp/nwn2ee-pkginfo.txt
bsdtar -xOf "${asset}" .BUILDINFO | tee /tmp/nwn2ee-buildinfo.txt

pkgver_sanitized="${detected//[^0-9A-Za-z._]/_}"
grep -q '^pkgname = nwn2ee-save-editor$' /tmp/nwn2ee-pkginfo.txt
grep -q "^pkgver = ${pkgver_sanitized}-1$" /tmp/nwn2ee-pkginfo.txt

require_depend() {
  if ! grep -q "^depend = ${1}$" /tmp/nwn2ee-pkginfo.txt; then
    echo "package is missing depend: ${1}" >&2
    exit 1
  fi
}
# Direct DT_NEEDED libraries, plus the GStreamer/SVG/icon packages WebKit
# loads at runtime. .BUILDINFO lists makepkg.conf OPTIONS, not the PKGBUILD
# overrides; a second *-debug-* archive is what `!debug` prevents, and the
# single-package check above is that assertion.
for dep in webkit2gtk-4.1 gtk3 glib2 cairo gdk-pixbuf2 libsoup3 dbus librsvg gst-plugins-base gst-plugins-good hicolor-icon-theme; do
  require_depend "${dep}"
done
if ! grep -q '^optdepend = libappindicator-gtk3:' /tmp/nwn2ee-pkginfo.txt; then
  echo "package is missing libappindicator-gtk3 optdepend" >&2
  exit 1
fi
if ! grep -q '^makedepend = cargo$' /tmp/nwn2ee-pkginfo.txt; then
  echo "package is missing cargo makedepend" >&2
  exit 1
fi

pacman -U --noconfirm "${asset}"
desktop-file-validate /usr/share/applications/nwn2ee-save-editor.desktop

required=(
  /usr/bin/nwn2ee-save-editor
  /usr/share/applications/nwn2ee-save-editor.desktop
  /usr/share/licenses/nwn2ee-save-editor/LICENSE
  /usr/share/licenses/nwn2ee-save-editor/THIRD_PARTY_LICENSES.md
  /usr/share/icons/hicolor/32x32/apps/nwn2ee-save-editor.png
  /usr/share/icons/hicolor/64x64/apps/nwn2ee-save-editor.png
  /usr/share/icons/hicolor/128x128/apps/nwn2ee-save-editor.png
  /usr/share/icons/hicolor/256x256/apps/nwn2ee-save-editor.png
  /usr/share/icons/hicolor/512x512/apps/nwn2ee-save-editor.png
)
installed="$(pacman -Ql nwn2ee-save-editor)"
for path in "${required[@]}"; do
  if ! grep -q " ${path}$" <<<"${installed}"; then
    echo "installed package is missing ${path}" >&2
    exit 1
  fi
done

file /usr/bin/nwn2ee-save-editor | tee /tmp/nwn2ee-file.txt
grep -q 'ELF 64-bit' /tmp/nwn2ee-file.txt

if ! ldd -r /usr/bin/nwn2ee-save-editor > /tmp/nwn2ee-ldd.txt 2>&1; then
  cat /tmp/nwn2ee-ldd.txt
  echo "ldd reported missing libraries or undefined symbols" >&2
  exit 1
fi
cat /tmp/nwn2ee-ldd.txt
if grep -q 'not found' /tmp/nwn2ee-ldd.txt; then
  echo "ldd reported a missing library" >&2
  exit 1
fi
grep -q '/usr/lib/libwebkit2gtk-4.1.so' /tmp/nwn2ee-ldd.txt
grep -q '/usr/lib/libgtk-3.so' /tmp/nwn2ee-ldd.txt

echo "---- namcap ----"
namcap "${asset}" || true

if [[ -z "${ARCH_KEEP_SRC:-}" ]]; then
  rm -rf "${root}/packaging/arch/src" "${root}/packaging/arch/pkg"
fi

if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  {
    echo "version=${version}"
    echo "asset=NWN2EE-Save-Editor-${version}-Arch-x86_64.pkg.tar.zst"
  } >> "${GITHUB_OUTPUT}"
fi

echo "built ${asset}"
