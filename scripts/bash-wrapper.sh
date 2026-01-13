#!/bin/bash
# Bash wrapper for Perceptor
# Allows users to pass raw commands without worrying about -c flag or quoting
# Usage: bash-wrapper.sh command args...

# Execute all arguments as a single command
exec bash -c "$*"
