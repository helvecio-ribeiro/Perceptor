# Puppeteer Engine Setup

This directory contains the Puppeteer engine runner for Perceptor, which allows you to execute Chrome DevTools Recorder JSON files with video capture.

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
6. Save to `scripts/` directory
7. **⚠️ Important:** Rename the file to remove spaces from the filename

**File Naming Rules:**
- ✅ Use hyphens or underscores: `wikipedia-search.json`, `login_flow.json`
- ❌ No spaces allowed: `wikipedia search.json` will NOT work
- Reason: Parameter parsing splits on spaces, causing errors

### 2. Create a Perceptor Job

1. Go to **Jobs** page in Perceptor
2. Create a new job or edit existing
3. Add a task with:
   - **Engine:** `Puppeteer`
   - **Parameters:** Path to your JSON file
   - Example: `scripts/my-flow.json`
   - Note: The runner script is already in the engine's spawn command

### 3. Run the Job

- Click **Run** on the job
- Monitor execution in the **Runs** page
- Video output will be saved as `replay-<timestamp>.mp4` in the project root
- Error screenshots saved as `error-step-<N>-<timestamp>.png` if steps fail

## Task Parameters Format

The task parameters should contain two arguments:

```
scripts/puppeteer-runner.js scripts/your-flow.json
```

Where:
- First argument: Path to the runner script
- Second argument: Path to your Chrome Recorder JSON file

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

When run standalone (manual testing):
- Videos saved as: `replay-<timestamp>.mp4` (project root)
- Screenshots saved as: `error-step-<N>-<timestamp>.png` (project root)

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

See `wikipedia-claude.json` for an example Chrome DevTools Recorder flow.

## Advanced Configuration

Edit `puppeteer-runner.js` to customize:

- `headless`: Set to `false` for debugging (line 66)
- `defaultTimeout`: Change timeout duration (line 74)
- `fps`: Video frame rate (line 88)
- `videoCrf`: Video quality 0-51 (lower=better) (line 93)
- Step delay: Change `delay(250)` value (line 166)

## Notes

- Videos and screenshots are automatically organized in `logs/` directory when run via Perceptor
- Files are named `run_<runId>_*` to match the corresponding run log file
- Standalone runs (manual testing) save files to project root with timestamps
- Headless mode uses less resources but you can't watch in real-time
- Each run generates a new video file
- Videos are ~5-50 MB depending on duration and quality
- Clean up old files periodically to manage disk space
