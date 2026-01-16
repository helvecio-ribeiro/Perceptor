#!/bin/bash

# Test script to demonstrate macro substitution
# This script shows how macros are replaced with actual values

echo "=== Macro Substitution Test ==="
echo ""
echo "Script received the following arguments:"
echo "Total arguments: $#"
echo ""

# Display each argument
for i in $(seq 1 $#); do
    echo "Argument $i: ${!i}"
done

echo ""
echo "=== Environment Variables ==="
echo "PERCEPTOR_RUN_ID: $PERCEPTOR_RUN_ID"
echo "PERCEPTOR_TASK_ID: $PERCEPTOR_TASK_ID"
echo "PERCEPTOR_JOB_NAME: $PERCEPTOR_JOB_NAME"

echo ""
echo "=== Test Complete ==="

# Exit successfully
exit 0
