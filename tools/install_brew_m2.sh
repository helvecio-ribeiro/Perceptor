#!/bin/bash
set -euo pipefail

# install_brew_m2.sh
# Homebrew install helper for Apple Silicon (M1/M2/M3)
# Uses curl --ipv4 to avoid IPv6-related curl issues.

BREW_BIN="/opt/homebrew/bin/brew"
INSTALL_URL="https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh"

echo "==> Checking macOS + Apple Silicon..."
ARCH="$(uname -m)"
if [[ "$ARCH" != "arm64" ]]; then
  echo "This script is intended for Apple Silicon (arm64). Detected: $ARCH"
  exit 1
fi

echo "==> Checking Xcode Command Line Tools..."
if ! xcode-select -p >/dev/null 2>&1; then
  echo "Xcode Command Line Tools are not installed."
  echo "Opening the installer now..."
  xcode-select --install || true
  echo
  echo "After the install finishes, re-run this script:"
  echo "  bash $0"
  exit 1
fi

if [[ -x "$BREW_BIN" ]]; then
  echo "==> Homebrew already installed at: $BREW_BIN"
else
  echo "==> Installing Homebrew..."
  /bin/bash -c "$(curl --ipv4 -fsSL "$INSTALL_URL")"
fi

echo "==> Ensuring brew is on PATH for zsh (default macOS shell)..."
SHELLENV_LINE='eval "$(/opt/homebrew/bin/brew shellenv)"'

add_line_if_missing () {
  local file="$1"
  mkdir -p "$(dirname "$file")" 2>/dev/null || true
  touch "$file"
  if ! grep -Fqs "$SHELLENV_LINE" "$file"; then
    echo "$SHELLENV_LINE" >> "$file"
    echo "Added to $file"
  else
    echo "Already present in $file"
  fi
}

add_line_if_missing "$HOME/.zprofile"
add_line_if_missing "$HOME/.zshrc"

echo "==> Activating brew in this session..."
eval "$(/opt/homebrew/bin/brew shellenv)"

echo "==> Verifying..."
brew --version
brew doctor || true

echo
echo "Done. Open a new Terminal tab/window, or run:"
echo '  eval "$(/opt/homebrew/bin/brew shellenv)"'