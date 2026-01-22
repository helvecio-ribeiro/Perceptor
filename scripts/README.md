# Perceptor Engine Scripts

This directory contains wrapper scripts and execution engines for Perceptor.

## Available Wrappers

### 1. Bash Wrapper (`bash-wrapper.sh`)

**Purpose:** Execute shell commands with full bash syntax support (pipes, redirects, globs).

**Engine Setup in Perceptor:**
- **Name:** `Bash`
- **Spawn:** `scripts/bash-wrapper.sh`
- **Description:** Shell command execution with pipes, redirects, and full bash syntax

**Task Parameters:** Just the command string (single argument)

**Examples:**
```bash
# List files
ls -la | grep log

# Remove files with globs
rm ~/Downloads/*.pdf

# Chained commands
echo "Starting..." && date && echo "Done"

# Complex pipes
ps aux | grep node | awk '{print $2}'
```

**Why use wrapper?**
- Direct `spawn()` cannot handle pipes (`|`), redirects (`>`), or globs (`*`)
- Wrapper abstracts the `-c` flag and quoting complexity
- Users just write normal bash commands

---

### 2. Puppeteer Wrapper (`puppeteer-wrapper.sh`)

**Purpose:** Execute Chrome DevTools Recorder flows with video capture.

## Installation

1. **Install dependencies:**
   ```bash
   cd scripts/
   npm install
   ```

2. **Add Puppeteer engine to Perceptor:**
   
   Go to the Perceptor UI → **Engines** page and create a new engine with these settings:
   
   - **Name:** `Puppeteer`
   - **Spawn Command:** `scripts/puppeteer-wrapper.sh`
   - **Description:** `Chrome DevTools Recorder playback with video capture`
   
   The wrapper script (`puppeteer-wrapper.sh`) is provided to make spawn work correctly.
   It internally calls `node scripts/puppeteer-runner.js` with the task parameters.

## Usage

### 1. Create a Recording

Use Chrome DevTools Recorder to record browser interactions:

1. Open Chrome DevTools (F12)
2. Go to the **Recorder** tab
3. Click **Create a new recording**
4. Perform your actions
5. Click **Export** → **Export as JSON**
6. Save to `ui_flows/` directory
7. **⚠️ Important:** Rename the file to remove spaces from the filename

**File Naming Rules:**
- ✅ Use hyphens or underscores: `wikipedia-search.json`, `login_flow.json`
- ❌ No spaces allowed: `wikipedia search.json` will NOT work
- Reason: Parameter parsing splits on spaces, causing errors

**Settings Substitution:**
- Use `{SETTING_KEY}` in any string value (e.g., `{GBM_CREDENTIAL_1}`)
- Example: `"value": "{GBM_CREDENTIAL_1}"`
- The runner decrypts settings from `perceptor.db` and replaces tokens after JSON parsing

### 2. Create a Perceptor Job

1. Go to **Jobs** page in Perceptor
2. Create a new job or edit existing
3. Add a task with:
   - **Engine:** `Puppeteer`
   - **Parameters:** Path to your JSON file
   - Example: `ui_flows/my-flow.json` or `my-flow.json` (default `ui_flows/`)
   - Note: The wrapper already runs the Puppeteer runner internally

### 3. Run the Job

- Click **Run** on the job
- Monitor execution in the **Runs** page
- Video output will be saved as `logs/run_<runId>_replay*.mp4`
- Error screenshots saved as `logs/run_<runId>_error-step-*.png` if steps fail

## Task Parameters Format

The task parameters should contain the JSON file path only:

```
ui_flows/your-flow.json
```

Where:
- Path to your Chrome Recorder JSON file

**Per-step timeout override**

For long waits, add `timeoutMs` to a `waitForElement` step:

```json
{
  "type": "waitForElement",
  "selectors": [["aria/Mis cuentas"]],
  "timeoutMs": 30000
}
```

## Features

- ✅ Headless browser execution
- ✅ Video recording of playback (MP4 format)
- ✅ Detailed logging for debugging
- ✅ Automatic screenshot on step failure
- ✅ Configurable timeouts (15s default)
- ✅ Supports Chrome DevTools Recorder JSON format
- ✅ Graceful error handling - continues on step failure

## Video Output

When run within Perceptor (with PERCEPTOR_RUN_ID environment variable):
- Videos saved as: `logs/run_<runId>_replay.mp4`
- Screenshots saved as: `logs/run_<runId>_error-step-<N>.png`
- Files stored alongside corresponding `logs/run_<runId>.log`

If a replay file already exists for the run, additional replays are saved with a numeric suffix:
- `logs/run_<runId>_replay_2.mp4`, `logs/run_<runId>_replay_3.mp4`, etc.
- Screenshots use the same suffix to stay grouped with the replay.

When run standalone (manual testing):
- Videos saved as: `replay-<timestamp>.mp4` (project root)
- Screenshots saved as: `error-step-<N>-<timestamp>.png` (project root)

**Downloads:**
- The runner sets the browser download directory to `logs/tmp`

**Video Specifications:**
- Format: MP4 (H.264/libx264)
- FPS: 30
- Quality: CRF 18 (high quality)
- Aspect Ratio: 16:9

## Error Handling

- Failed steps generate screenshots in `logs/` directory (when run via Perceptor)
- Execution continues after step failures
- Exit code 1 if any steps fail
- Detailed error messages in console output
- Screenshots help identify visual issues at point of failure

## Troubleshooting

### Wrapper Script Not Executable

If you get a permission error:
```bash
chmod +x scripts/puppeteer-wrapper.sh
```

### Missing Dependencies

```bash
cd scripts/
npm install
```

### Video Recording Fails

Video recording requires FFmpeg. Install it:

**macOS:**
```bash
brew install ffmpeg
```

**Ubuntu/Debian:**
```bash
sudo apt-get install ffmpeg
```

**Windows:**
Download from https://ffmpeg.org/download.html

### Puppeteer Chrome Download Issues

If Puppeteer fails to download Chrome:

```bash
cd scripts/
PUPPETEER_SKIP_DOWNLOAD=false npm install puppeteer
```

### Permission Errors

Make sure the script is executable:

```bash
chmod +x scripts/puppeteer-runner.js
```

## Example Flow

See `ui_flows/wikipedia-claude.json` for an example Chrome DevTools Recorder flow.

## Advanced Configuration

Edit `puppeteer-runner.js` to customize:

- `headless`: Set to `false` for debugging (line 66)
- `defaultTimeout`: Change timeout duration (line 74)
- `fps`: Video frame rate (line 88)
- `videoCrf`: Video quality 0-51 (lower=better) (line 93)
- Step delay: Change `delay(250)` value (line 166)

## Test Scripts

### failing-task.sh
Tests retry logic by failing on first 2 attempts, succeeding on 3rd.

**Usage:**
```bash
# Requires max_retries >= 2 to succeed
bash scripts/failing-task.sh
```

**Output:**
```
Task execution attempt #1
Simulating failure on attempt 1
```

See [TASK_RETRY_FEATURE.md](../TASK_RETRY_FEATURE.md) for details.

### test-macros.sh
Tests macro substitution by displaying received arguments.

**Setup:**
1. Add test setting (Admin → Settings):
   - Key: `TEST_SECRET`
   - Value: `MySecretValue123`

2. Create job with task:
   ```json
   {
     "name": "Test Macros",
     "parameters": "[\"scripts/test-macros.sh\", \"--secret\", \"{TEST_SECRET}\", \"--key\", \"{API_KEY}\"]"
   }
   ```

**Expected Output:**
```
=== Macro Substitution Test ===
Script received the following arguments:
Total arguments: 4
Argument 1: --secret
Argument 2: MySecretValue123
Argument 3: --key
Argument 4: {API_KEY}
```

Note: `{API_KEY}` left as-is if not defined in settings.

See [MACRO_SUBSTITUTION.md](../MACRO_SUBSTITUTION.md) for details.

## Notes

- Videos and screenshots are automatically organized in `logs/` directory when run via Perceptor
- Files are named `run_<runId>_*` to match the corresponding run log file
- Standalone runs (manual testing) save files to project root with timestamps
- Headless mode uses less resources but you can't watch in real-time
- Each run generates a new video file
- Videos are ~5-50 MB depending on duration and quality
- Clean up old files periodically to manage disk space
