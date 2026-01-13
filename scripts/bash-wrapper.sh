#!/bin/bash
# Bash wrapper for Perceptor
# Allows users to pass raw commands without worrying about -c flag or quoting
# Usage: bash-wrapper.sh "command to execute"

# Execute the command passed as the first argument
exec bash -c "$1"
