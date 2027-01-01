#!/bin/sh
# Prints the Homebrew formula of a release: VERSION URL_OF_THE_FOLDER SHA256_ARM64 SHA256_X86_64
# A formula and not a cask: Homebrew quarantines the download of a cask, and macOS then
# refuses an app that is not notarized.
set -eu
cat <<EOF
class Bossylights < Formula
  desc "Live lighting desk for clubs, mobile rigs and DJ sets"
  homepage "https://github.com/abossard/bossylights"
  version "$1"
  license "GPL-3.0-only"

  depends_on :macos

  on_macos do
    on_arm do
      url "$2/bossylights-$1-arm64.tar.gz"
      sha256 "$3"
    end
    on_intel do
      url "$2/bossylights-$1-x86_64.tar.gz"
      sha256 "$4"
    end
  end

  def install
    prefix.install "Bossylights.app"
    (bin/"bossylights").write <<~SH
      #!/bin/sh
      exec /usr/bin/open "#{opt_prefix}/Bossylights.app"
    SH
  end

  def caveats
    <<~TEXT
      Start the app with:
        bossylights
    TEXT
  end

  test do
    assert_predicate prefix/"Bossylights.app/Contents/MacOS/bossylights-engine", :executable?
  end
end
EOF
