#!/bin/bash
# Wrapper script for Puppeteer engine
# Allows engine spawn to be a single executable that handles the runner script internally

# Get the directory where this script is located
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Execute the puppeteer runner with all arguments passed through
exec node "$SCRIPT_DIR/puppeteer-runner.js" "$@"
