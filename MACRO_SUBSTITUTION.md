# Macro Substitution Feature

## Overview

Perceptor supports **macro substitution** in task parameters, allowing you to reference sensitive values (credentials, API keys, passwords) stored in the Settings table without hardcoding them in your scripts or task configurations.

## Why Use Macros?

**Security Benefits:**
- ✅ No credentials hardcoded in scripts or job definitions
- ✅ Centralized credential management via Settings page
- ✅ Easy credential rotation without modifying jobs
- ✅ Credentials stored encrypted in database (AES-256-GCM)
- ✅ Admin-only access to settings values

**Without Macros** (❌ Bad):
```json
{
  "name": "Fetch API Data",
  "parameters": "[\"https://api.example.com/data\", \"hardcoded-api-key-123\"]"
}
```

**With Macros** (✅ Good):
```json
{
  "name": "Fetch API Data",
  "parameters": "[\"https://api.example.com/data\", \"{API_KEY}\"]"
}
```

## How It Works

### 1. Define Settings

Add your credentials/secrets to the Settings table (Admin → Settings):

| Key | Value | Encrypted |
|-----|-------|-----------|
| `API_KEY` | `sk_live_abc123xyz789` | ✓ |
| `DATABASE_PASSWORD` | `MySecureP@ssw0rd` | ✓ |
| `GBM_CREDENTIAL_1` | `user:pass@host:port` | ✓ |
| `SLACK_WEBHOOK_URL` | `https://hooks.slack.com/...` | ✓ |

**Naming Convention:**
- Use UPPERCASE with underscores
- No spaces or special characters
- Descriptive names (e.g., `PROD_API_KEY` vs `KEY1`)

### 2. Reference in Task Parameters

Use macros in task parameters with the format `{MACRO_NAME}`:

#### Example 1: Array Parameters (JSON)
```json
{
  "name": "Run API Script",
  "engine_id": 1,
  "parameters": "[\"scripts/api-fetch.py\", \"--api-key\", \"{API_KEY}\", \"--db-pass\", \"{DATABASE_PASSWORD}\"]"
}
```

**Result**: Script receives actual values:
```bash
python3 scripts/api-fetch.py --api-key sk_live_abc123xyz789 --db-pass MySecureP@ssw0rd
```

#### Example 2: String Parameters (Space-separated)
```json
{
  "name": "Database Backup",
  "engine_id": 2,
  "parameters": "backup.sh {DATABASE_PASSWORD} {BACKUP_BUCKET}"
}
```

**Result**: Script receives:
```bash
bash backup.sh MySecureP@ssw0rd s3://prod-backups/
```

#### Example 3: Bash Commands
```json
{
  "name": "Send Notification",
  "engine_id": 3,
  "parameters": "curl -X POST {SLACK_WEBHOOK_URL} -d '{\"text\":\"Job completed\"}'"
}
```

**Result**: 
```bash
curl -X POST https://hooks.slack.com/services/T00/B00/xxx -d '{"text":"Job completed"}'
```

### 3. Execution Flow

When a task executes:

1. **Parse Parameters**: Read task.parameters from database
2. **Detect Macros**: Find all `{MACRO_NAME}` patterns
3. **Lookup Values**: Query settings table for each macro
4. **Substitute**: Replace macros with actual values
5. **Execute**: Spawn process with substituted parameters
6. **Log**: Log macro substitutions (not actual values)

**Console Output:**
```
[Macros] Substituted {API_KEY} with value from settings
[Macros] Substituted {DATABASE_PASSWORD} with value from settings
[Runner] Spawning python3 for task #1/3
```

**Important**: Actual credential values are NOT logged for security.

## Macro Format

### Valid Macro Names
- **Format**: `{UPPERCASE_WITH_UNDERSCORES}`
- **Pattern**: `/\{([A-Z0-9_]+)\}/g`
- **Examples**:
  - ✅ `{API_KEY}`
  - ✅ `{DATABASE_PASSWORD}`
  - ✅ `{GBM_CREDENTIAL_1}`
  - ✅ `{PROD_DB_HOST_123}`

### Invalid Macro Names
- ❌ `{api_key}` (lowercase)
- ❌ `{Api-Key}` (hyphen)
- ❌ `{API KEY}` (space)
- ❌ `{api.key}` (dot)

### Case Sensitivity
Macro names are **case-sensitive** and must match the setting key exactly:
- Setting key: `API_KEY`
- Macro: `{API_KEY}` ✅
- Macro: `{api_key}` ❌ (won't match, left as-is)

## Use Cases

### 1. API Authentication
```json
{
  "name": "Fetch Customer Data",
  "parameters": "[\"scripts/fetch-data.py\", \"--token\", \"{API_TOKEN}\"]"
}
```

**Script** (fetch-data.py):
```python
import sys
token = sys.argv[2]  # Receives actual token value
```

### 2. Database Connections
```json
{
  "name": "Run Database Migration",
  "parameters": "migrate.sh {DB_HOST} {DB_USER} {DB_PASSWORD}"
}
```

**Script** (migrate.sh):
```bash
#!/bin/bash
DB_HOST=$1
DB_USER=$2
DB_PASSWORD=$3
psql -h $DB_HOST -U $DB_USER -d mydb < migration.sql
```

### 3. Cloud Service Credentials
```json
{
  "name": "Upload to S3",
  "parameters": "[\"aws\", \"s3\", \"cp\", \"data.csv\", \"{S3_BUCKET_URL}\"]"
}
```

**Requires**: AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY in settings

### 4. Third-Party Integrations
```json
{
  "name": "Send Slack Alert",
  "parameters": "notify.sh '{SLACK_WEBHOOK}' 'Job completed successfully'"
}
```

### 5. Multiple Environments
Define environment-specific settings:

| Key | Value |
|-----|-------|
| `PROD_API_URL` | `https://api.production.com` |
| `STAGING_API_URL` | `https://api.staging.com` |
| `DEV_API_URL` | `http://localhost:8000` |

Use in tasks:
```json
{
  "parameters": "[\"test.sh\", \"{PROD_API_URL}\"]"
}
```

Change environment by updating settings, not jobs!

## Security Considerations

### ✅ Best Practices

1. **Always Use Encrypted Settings**
   - Settings page marks sensitive values as encrypted
   - Database stores them with AES-256-GCM encryption

2. **Limit Access**
   - Only admins can view/edit settings
   - Regular users cannot see setting values

3. **Rotate Credentials Regularly**
   - Update settings values periodically
   - No need to modify jobs or scripts

4. **Use Descriptive Names**
   - `PROD_API_KEY` better than `KEY1`
   - Helps identify which credential to rotate

5. **Avoid Logging Credentials**
   - Scripts should not echo credential parameters
   - Perceptor logs macro substitutions, not values

### ⚠️ Security Warnings

1. **Process Environment**
   - Credentials passed as command-line arguments
   - Visible in `ps` output while process runs
   - Consider using environment variables instead

2. **Log Files**
   - Script output is logged to run logs
   - Ensure scripts don't print credentials
   - Example: Use `curl -s` instead of `curl -v`

3. **Error Messages**
   - Some tools include args in error messages
   - Test error handling to avoid credential leaks

4. **Database Backups**
   - Settings table contains encrypted credentials
   - Secure your database backups appropriately

## Error Handling

### Macro Not Found
If a macro doesn't exist in settings:

**Behavior**: Macro is left as-is (not replaced)

**Log Output**:
```
[Macros] Warning: Macro {UNKNOWN_KEY} not found in settings, leaving as-is
[Runner] Spawning python3 for task #1/3
Command: python3 script.py {UNKNOWN_KEY}
```

**Task Execution**: Continues (may fail if script requires the value)

**Recommendation**: Always verify macros exist before scheduling jobs

### Empty Macro Value
If setting exists but value is empty:

**Behavior**: Macro replaced with empty string

**Example**:
```
Setting: API_KEY = ""
Parameter: "--key {API_KEY}"
Result: "--key "
```

### Database Error
If settings table cannot be accessed:

**Behavior**: Macro left as-is, error logged

**Log Output**:
```
[Macros] Error looking up {API_KEY}: SQLITE_BUSY
```

**Task Execution**: Continues with unsubstituted macros

## Testing Macros

### 1. Create Test Setting
Add a test setting in Settings page:
- Key: `TEST_MACRO`
- Value: `HelloWorld123`

### 2. Create Test Job
```json
{
  "name": "Test Macro Substitution",
  "tasks": [
    {
      "name": "Echo Test",
      "engine_id": 1,
      "parameters": "echo \"Macro value: {TEST_MACRO}\""
    }
  ]
}
```

### 3. Run and Verify
Check run logs for:
```
[Macros] Substituted {TEST_MACRO} with value from settings
[Task #1/1: Echo Test]
Command: bash -c echo "Macro value: HelloWorld123"
Macro value: HelloWorld123
```

### 4. Test Missing Macro
```json
{
  "parameters": "echo \"{NONEXISTENT_MACRO}\""
}
```

Should output:
```
[Macros] Warning: Macro {NONEXISTENT_MACRO} not found in settings, leaving as-is
{NONEXISTENT_MACRO}
```

## Advanced Usage

### Multiple Macros
```json
{
  "parameters": "backup.sh {DB_HOST} {DB_USER} {DB_PASS} {BACKUP_PATH}"
}
```

All macros are substituted independently.

### Same Macro Multiple Times
```json
{
  "parameters": "replicate.sh {API_KEY} source {API_KEY} destination"
}
```

Both instances are replaced with the same value.

### Macros in URLs
```json
{
  "parameters": "[\"curl\", \"https://{API_HOST}/data?key={API_KEY}\"]"
}
```

**Result**:
```
curl https://api.production.com/data?key=sk_live_abc123
```

### Escaped Braces
If you need literal braces in parameters:

**Problem**: `{` and `}` are treated as macro delimiters

**Solution**: Use double braces or escape differently:
```json
{
  "parameters": "echo '{{not_a_macro}}'"
}
```

**Note**: Current implementation doesn't support escape sequences. Use environment variables or wrapper scripts if literal braces are needed.

## Migration Guide

### Converting Existing Jobs

**Before** (Hardcoded):
```json
{
  "name": "Production API Call",
  "tasks": [
    {
      "name": "Fetch Data",
      "parameters": "[\"fetch.py\", \"--key\", \"sk_live_hardcoded123\"]"
    }
  ]
}
```

**After** (Macro):
1. Add setting:
   - Key: `PROD_API_KEY`
   - Value: `sk_live_hardcoded123`
   - Encrypted: ✓

2. Update job:
```json
{
  "name": "Production API Call",
  "tasks": [
    {
      "name": "Fetch Data",
      "parameters": "[\"fetch.py\", \"--key\", \"{PROD_API_KEY}\"]"
    }
  ]
}
```

3. Test in staging first
4. Verify logs show macro substitution
5. Rotate credentials to new value if compromised

## Troubleshooting

### Problem: Macro not substituted
**Symptoms**: Task receives literal `{MACRO_NAME}` instead of value

**Solutions**:
1. Check macro name is UPPERCASE with underscores
2. Verify setting exists: Admin → Settings
3. Check logs for warning messages
4. Ensure no typos in macro name

### Problem: Task fails after adding macro
**Symptoms**: Task worked with hardcoded value, fails with macro

**Solutions**:
1. Check setting value is correct
2. Verify no extra spaces in setting value
3. Test macro with simple `echo` command first
4. Check task logs for actual command executed

### Problem: Credential visible in logs
**Symptoms**: Actual credential value appears in run logs

**Solutions**:
1. Check if script is echoing parameters
2. Remove verbose flags (e.g., `curl -v` → `curl -s`)
3. Redirect stderr to /dev/null if needed
4. Review script for `set -x` or debug output

### Problem: Permission denied errors
**Symptoms**: Task fails with auth error after using macro

**Solutions**:
1. Verify setting value is correct credential
2. Check credential hasn't expired
3. Test credential manually outside Perceptor
4. Ensure setting is marked as encrypted

## Future Enhancements

Potential improvements to macro system:

1. **Nested Macros**: `{BASE_URL}/{API_VERSION}` → `https://api.com/v2`
2. **Default Values**: `{API_KEY:default_value}`
3. **Environment-Specific**: `{PROD:API_KEY}` vs `{DEV:API_KEY}`
4. **Macro Validation**: Warn if macros not found before job runs
5. **Escape Sequences**: Support literal braces `\{not_macro\}`
6. **Macro Library**: Pre-defined system macros (e.g., `{RUN_ID}`, `{JOB_NAME}`)

## Related Documentation

- [Settings Management](README.md#settings-management) - How to add/edit settings
- [Security Features](README.md#security-features) - Encryption and access control
- [Task Configuration](JOB_EDITOR_GUIDE.md) - Task parameter format
- [TRAINING.md](TRAINING.md) - Complete system documentation
