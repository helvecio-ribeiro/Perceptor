# Task Retry Feature

## Overview

Perceptor includes automatic task retry functionality to handle transient failures. When a task fails, the system can automatically retry it based on the configured `max_retries` setting for that task.

## Understanding Retry Counts

**Important**: `max_retries` specifies the number of **additional attempts after the initial failure**.

**Total Attempts = 1 (initial) + max_retries**

Examples:
- `max_retries: 0` → 1 total attempt (no retries)
- `max_retries: 1` → 2 total attempts (1 initial + 1 retry)
- `max_retries: 3` → 4 total attempts (1 initial + 3 retries)

When you see log output like:
```
Task #41 failed with exit code 1 (Attempt 4/4)
```

This means:
- The task has `max_retries: 3`
- This is the 4th and final attempt (1 initial + 3 retries)
- If this attempt fails, the run will be marked as error

## How It Works

### Configuration

Each task in a job can be configured with a `max_retries` value:
- **0** (default): No retries - task failure immediately fails the run
- **1-10**: Number of retry attempts **after the initial failure**

### Retry Behavior

When a task fails (non-zero exit code or spawn error):

1. **Check Retry Count**: System checks if retries remain (`current_retry_count < max_retries`)
2. **Log Attempt**: Logs the failure with attempt number (e.g., "Attempt 1/3")
3. **Retry Delay**: Waits 5 seconds before retrying
4. **Re-queue Task**: Adds task back to queue with incremented retry count
5. **Retry Execution**: Task executes again with same parameters

If all retries are exhausted:
- Run is marked as 'error'
- Error notification email is sent
- Remaining tasks in run are cancelled
- Detailed failure log is saved

### Example Scenarios

#### Scenario 1: Task Succeeds After 2 Retries
```
Task configured with max_retries: 2
Total attempts: 3 (1 initial + 2 retries)

Execution Timeline:
- Attempt 1/3: FAILED (exit code 1) → Wait 5s → Retry
- Attempt 2/3: FAILED (exit code 1) → Wait 5s → Retry
- Attempt 3/3: SUCCESS (exit code 0) → Continue to next task

Result: Task succeeded on the 3rd attempt (after 2 retries)
```

#### Scenario 2: Task Fails After All Retries
```
Task configured with max_retries: 1
Total attempts: 2 (1 initial + 1 retry)

Execution Timeline:
- Attempt 1/2: FAILED (exit code 1) → Wait 5s → Retry
- Attempt 2/2: FAILED (exit code 1) → All retries exhausted
- Run marked as ERROR, remaining tasks cancelled

Result: Task failed after 2 total attempts (1 initial + 1 retry)
```

## Configuration in Job Editor

### Via UI (Job Editor)

1. Open the Job Editor
2. Select a task
3. Set **Max Retries** field (0-10)
4. Save the job

### Via JSON (Manual Edit)

```json
{
  "name": "My Job",
  "tasks": [
    {
      "name": "Flaky API Call",
      "engine_id": 1,
      "parameters": "[\"https://api.example.com/data\"]",
      "max_retries": 3,
      "task_order": 0
    }
  ]
}
```

## Use Cases

### 1. Network-Dependent Tasks
Tasks that make API calls or download resources may fail due to temporary network issues.
```
max_retries: 2-3
```

### 2. Resource Contention
Tasks that access shared resources (databases, file systems) may fail if resources are locked.
```
max_retries: 2
```

### 3. External Service Timeouts
Tasks that depend on external services may experience transient timeouts.
```
max_retries: 3-5
```

### 4. Critical Tasks (No Retries)
Tasks that should not be retried (e.g., destructive operations, one-time actions).
```
max_retries: 0
```

## Log Output

### Successful Retry Example
```
Task configured with max_retries: 3
Total possible attempts: 4 (1 initial + 3 retries)

[Task #2/5: API Data Fetch]
Command: bash scripts/fetch-api.sh
Started: 2026-01-15T10:30:00.000Z

Task #2 FAILED with exit code: 1 (Attempt 1/4)
Retrying task in 5 seconds...

[Task #2/5: API Data Fetch]
Command: bash scripts/fetch-api.sh
Started: 2026-01-15T10:30:05.123Z

Task #2 completed successfully (exit code: 0)

Result: Task succeeded on 2nd attempt (after 1 retry)
```

### Failed After Retries Example
```
Task configured with max_retries: 2
Total possible attempts: 3 (1 initial + 2 retries)

[Task #2/5: API Data Fetch]
Command: bash scripts/fetch-api.sh
Started: 2026-01-15T10:30:00.000Z

Task #2 FAILED with exit code: 1 (Attempt 1/3)
Retrying task in 5 seconds...

[Task #2/5: API Data Fetch]
Command: bash scripts/fetch-api.sh
Started: 2026-01-15T10:30:05.123Z

Task #2 FAILED with exit code: 1 (Attempt 2/3)
Retrying task in 5 seconds...

[Task #2/5: API Data Fetch]
Command: bash scripts/fetch-api.sh
Started: 2026-01-15T10:30:10.456Z

Task #2 FAILED with exit code: 1 (Attempt 3/3)
Task #2 FAILED after 3 attempts. Run terminated.

Result: Task failed after 3 total attempts (1 initial + 2 retries)
```

## Implementation Details

### Retry Tracking
- **In-Memory Queue**: Retry count tracked in task queue object (`current_retry_count`)
- **No Database Persistence**: Retry state is not persisted to database
- **Server Restart**: Interrupted runs start from last completed task (no mid-retry recovery)

### Retry Delay
- **Fixed Delay**: 5 seconds between retry attempts
- **Purpose**: Allows transient issues to resolve (network reconnection, resource release)
- **No Exponential Backoff**: Current implementation uses constant delay

### Task Queue Behavior
- **Priority**: Retried tasks are added to front of queue (LIFO for retries)
- **Isolation**: Each task's retries are independent
- **Run Integrity**: Retrying one task doesn't affect other runs in queue

### Crash Recovery
If server crashes during retry:
- Task is recovered from database without retry history
- Will start fresh (attempt 1/N) when server restarts
- Previous failed attempts are not counted

## Limitations

1. **No Retry History**: Database doesn't track individual retry attempts
2. **Fixed Delay**: Cannot configure per-task retry delay
3. **No Exponential Backoff**: All retries use same 5-second delay
4. **No Partial Success**: Task must complete fully successfully (exit 0)
5. **No Conditional Retries**: All non-zero exit codes trigger retry

## Reading Log Output

### Understanding Attempt Numbers

When you see log output like `(Attempt X/Y)`, here's what it means:

**Format**: `(Attempt [current]/[total])`
- **current**: Which attempt is currently executing
- **total**: Maximum possible attempts (1 initial + max_retries)

**Examples**:

| max_retries | Total Attempts | Log Output Pattern |
|-------------|----------------|--------------------|
| 0 | 1 | Attempt 1/1 |
| 1 | 2 | Attempt 1/2, Attempt 2/2 |
| 2 | 3 | Attempt 1/3, Attempt 2/3, Attempt 3/3 |
| 3 | 4 | Attempt 1/4, Attempt 2/4, Attempt 3/4, Attempt 4/4 |
| 5 | 6 | Attempt 1/6 ... Attempt 6/6 |

**Key Points**:
- Attempt 1 is always the **initial attempt** (not a retry)
- Attempts 2+ are the **retry attempts**
- If you see "Attempt 4/4", the task has `max_retries: 3`
- The last number tells you the maximum attempts configured

## Best Practices

### 1. Set Appropriate Retry Counts
- **Fast-failing tasks**: 1-2 retries (2-3 total attempts)
- **Network operations**: 2-3 retries (3-4 total attempts)
- **Critical operations**: 0 retries (1 attempt, fail fast)

### 2. Make Tasks Idempotent
Ensure tasks can be safely retried without side effects:
```bash
# Good: Check if file exists before downloading
if [ ! -f "data.csv" ]; then
    curl -o data.csv https://example.com/data.csv
fi

# Bad: Appends on every retry
echo "data" >> output.txt
```

### 3. Log Retry Context
Include attempt information in task output:
```bash
echo "Attempt $RETRY_COUNT of $MAX_RETRIES"
```

### 4. Use Exit Codes Wisely
- **Exit 0**: Success - no retry
- **Exit 1-255**: Failure - triggers retry
- Consider using different exit codes for retryable vs non-retryable errors

### 5. Test Retry Behavior
Use the provided `failing-task.sh` script to test retry logic:
```bash
# Task fails twice, succeeds on 3rd attempt
bash scripts/failing-task.sh
```

## Future Enhancements

Potential improvements to retry functionality:

1. **Exponential Backoff**: Increase delay between retries (5s, 10s, 20s)
2. **Configurable Delays**: Per-task retry delay settings
3. **Retry Conditions**: Only retry specific exit codes
4. **Max Retry Time**: Timeout for total retry duration
5. **Retry History**: Track attempt details in database
6. **Partial Success**: Continue after partial task completion

## Troubleshooting

### Problem: Task retries but shouldn't
**Solution**: Reduce `max_retries` to 0 for deterministic failures

### Problem: Task exhausts retries quickly
**Solution**: Increase `max_retries` or fix underlying transient issue

### Problem: Logs show multiple attempts but task never succeeds
**Solution**: Check if task has fundamental issue (not transient failure)

### Problem: Server crashes during retry
**Solution**: Task will restart from attempt 1 after recovery (expected behavior)
