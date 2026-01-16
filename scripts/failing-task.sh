#!/bin/bash

# Simple script that fails on first 2 attempts, succeeds on 3rd
# Used to test retry logic

COUNTER_FILE="/tmp/perceptor_retry_counter_${PERCEPTOR_TASK_ID}"

# Create counter file if it doesn't exist
if [ ! -f "$COUNTER_FILE" ]; then
    echo "0" > "$COUNTER_FILE"
fi

# Read and increment counter
ATTEMPT=$(cat "$COUNTER_FILE")
ATTEMPT=$((ATTEMPT + 1))
echo "$ATTEMPT" > "$COUNTER_FILE"

echo "Task execution attempt #$ATTEMPT"
echo "PERCEPTOR_RUN_ID: $PERCEPTOR_RUN_ID"
echo "PERCEPTOR_TASK_ID: $PERCEPTOR_TASK_ID"
echo "PERCEPTOR_JOB_NAME: $PERCEPTOR_JOB_NAME"

# Fail on first 2 attempts, succeed on 3rd
if [ "$ATTEMPT" -lt 3 ]; then
    echo "Simulating failure on attempt $ATTEMPT"
    exit 1
else
    echo "Success on attempt $ATTEMPT!"
    # Clean up counter file
    rm -f "$COUNTER_FILE"
    exit 0
fi
