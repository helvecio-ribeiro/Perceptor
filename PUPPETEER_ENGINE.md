# Puppeteer Engine Quick Start

## What It Does

The Puppeteer engine allows you to:
- ✅ Replay Chrome DevTools Recorder flows automatically
- ✅ Record video (MP4) of browser automation
- ✅ Generate detailed logs for debugging
- ✅ Take screenshots when steps fail
- ✅ Run in headless mode (no visible browser)

## Quick Setup

### 1. Install Dependencies

```bash
cd scripts/
npm install
brew install ffmpeg  # macOS (or apt-get install ffmpeg on Linux)
```

### 2. Add Engine to Perceptor

In Perceptor UI → **Engines** page:
- **Name:** Puppeteer
- **Spawn:** scripts/puppeteer-wrapper.sh
- **Description:** Chrome DevTools Recorder playback

### 3. Create a Recording

1. Open Chrome → DevTools (F12) → **Recorder** tab
2. Click **Create a new recording**
3. Perform your browser actions
4. Click **Export** → **Export as JSON**
5. Save to `scripts/` directory
6. **⚠️ Rename file to remove spaces:** Use `my-flow.json` not `my flow.json`

### 4. Create a Task

In Perceptor → **Jobs** → Add Task:
- **Engine:** Puppeteer
- **Parameters:** `scripts/my-test.json`
- Note: The runner script is in the engine's spawn field

### 5. Run It!

- Click **Run** on your job
- Check **Runs** page for logs
- Video saved as `replay-<timestamp>.mp4` in project root

## Example Task Parameters

```
scripts/wikipedia-flow.json
```

Just the JSON file path - the wrapper script handles calling `node scripts/puppeteer-runner.js` internally.

**⚠️ File Naming Requirement:**
- Filenames must NOT contain spaces
- Use hyphens or underscores instead: `wikipedia-flow.json`, `login_test.json`
- Files with spaces (e.g., `my flow.json`) will fail with parsing errors

## Output Files

When running via Perceptor jobs:
- **Video:** `logs/run_<runId>_replay.mp4`
- **Error Screenshots:** `logs/run_<runId>_error-step-<N>.png`
- **Logs:** `logs/run_<runId>.log` (Perceptor run log)

All files for a run are grouped together in the `logs/` directory with the same `run_<runId>` prefix.

When running manually (testing):
- **Video:** `replay-<timestamp>.mp4` (project root)
- **Error Screenshots:** `error-step-<N>-<timestamp>.png` (project root)

## Troubleshooting

### FFmpeg Not Found
```bash
# macOS
brew install ffmpeg

# Ubuntu/Debian
sudo apt-get install ffmpeg
```

### Puppeteer Chrome Download Failed
```bash
cd scripts/
PUPPETEER_SKIP_DOWNLOAD=false npm install puppeteer
```

### Need to Debug Visually
Edit `scripts/puppeteer-runner.js`:
- Change `headless: true` to `headless: false` (line 66)
- See browser in action while recording

### Video Quality Too Low
Edit `scripts/puppeteer-runner.js`:
- Change `videoCrf: 18` to lower value (0-17 = higher quality)

## Advanced Usage

See [scripts/README.md](scripts/README.md) for:
- Detailed configuration options
- Custom timeout settings
- Video format customization
- Error handling strategies

## Video Management

Videos and screenshots are automatically organized in the `logs/` directory:

**View files for a specific run:**
```bash
ls -lh logs/run_123_*
# Example output:
# logs/run_123.log               (Perceptor run log)
# logs/run_123_replay.mp4        (Video recording)
# logs/run_123_error-step-4.png  (Error screenshot)
# logs/run_123_error-step-4_replay_2.png  (Error screenshot for replay 2)
```

**Downloads:**
- The Puppeteer runner sets the browser download directory to `logs/tmp`

**Clean up old runs:**
```bash
# Delete all files for runs older than 7 days
find logs/ -name "run_*" -mtime +7 -delete

# Or delete specific run
rm logs/run_123_*
```

**Manual test cleanup:**
```bash
# Clean up standalone test files from project root
rm replay-*.mp4 error-*.png
```

## Notes

- Headless mode uses less RAM but you can't watch in real-time
- Each run generates a new video file
- Videos are ~5-50 MB depending on duration and quality
- Error screenshots help debug specific step failures

## Settings Substitution

You can reference encrypted settings inside a JSON flow using the token:

```
{YOUR_KEY}
```

Example:
```json
{
  "type": "type",
  "selectors": [["#password"]],
  "value": "{GBM_CREDENTIAL_1}"
}
```

The runner replaces tokens by decrypting values from `perceptor.db` after parsing the JSON.

## Step-Specific Timeout

To override the default timeout for a single wait step, add `timeoutMs` to a
`waitForElement` step in your JSON:

```json
{
  "type": "waitForElement",
  "selectors": [["aria/Mis cuentas"]],
  "timeoutMs": 30000
}
```
