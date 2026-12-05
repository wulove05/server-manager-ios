#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD/Build/Dependencies"
prefix="$root/iphoneos"
openssl_version=3.5.10
ssh_version=1.11.1
sdk=$(xcrun --sdk iphoneos --show-sdk-path)
stamp="$prefix/complete-$openssl_version-$ssh_version-$(xcrun --sdk iphoneos --show-sdk-version)"
if [[ -f "$stamp" && -f "$prefix/lib/libcrypto.a" && -f "$prefix/lib/libssh2.a" ]]; then exit 0; fi
mkdir -p "$root" "$prefix"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
fetch(){ curl --fail --location --retry 3 --silent --show-error "$1" -o "$2"; }
archive="openssl-$openssl_version.tar.gz"
base="https://github.com/openssl/openssl/releases/download/openssl-$openssl_version"
fetch "$base/$archive" "$archive"
fetch "$base/$archive.sha256" openssl.sha256
hash=$(grep -Eo '[[:xdigit:]]{64}' openssl.sha256 | head -1)
echo "$hash  $archive" | shasum -a 256 -c -
tar -xzf "$archive"
(
  cd "openssl-$openssl_version"
  export CROSS_TOP="$(xcode-select -p)/Platforms/iPhoneOS.platform/Developer"
  export CROSS_SDK="$(basename "$sdk")"
  ./Configure ios64-xcrun no-shared no-tests no-module no-legacy \
    -miphoneos-version-min=16.0 --prefix="$prefix" --libdir=lib
  make -j"$(sysctl -n hw.logicalcpu)" build_libs
  make install_dev
)
fetch "https://libssh2.org/download/libssh2-$ssh_version.tar.xz" libssh2.tar.xz
echo "9954cb54c4f548198a7cbebad248bdc87dd64bd26185708a294b2b50771e3769  libssh2.tar.xz" | shasum -a 256 -c -
tar -xf libssh2.tar.xz
cmake -S "libssh2-$ssh_version" -B sshbuild \
  -DCMAKE_SYSTEM_NAME=iOS -DCMAKE_OSX_SYSROOT="$sdk" -DCMAKE_OSX_ARCHITECTURES=arm64 \
  -DCMAKE_OSX_DEPLOYMENT_TARGET=16.0 -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_INSTALL_PREFIX="$prefix" -DCMAKE_INSTALL_LIBDIR=lib -DBUILD_SHARED_LIBS=OFF -DBUILD_STATIC_LIBS=ON \
  -DBUILD_EXAMPLES=OFF -DBUILD_TESTING=OFF -DENABLE_ZLIB_COMPRESSION=OFF \
  -DCRYPTO_BACKEND=OpenSSL -DOPENSSL_ROOT_DIR="$prefix" -DOPENSSL_INCLUDE_DIR="$prefix/include" \
  -DOPENSSL_CRYPTO_LIBRARY="$prefix/lib/libcrypto.a" -DOPENSSL_SSL_LIBRARY="$prefix/lib/libssl.a"
cmake --build sshbuild --parallel
cmake --install sshbuild
lipo "$prefix/lib/libssh2.a" -verify_arch arm64
lipo "$prefix/lib/libcrypto.a" -verify_arch arm64
touch "$stamp"
