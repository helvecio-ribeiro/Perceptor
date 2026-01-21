import fs from 'fs';
import path from 'path';
import puppeteer from 'puppeteer';
import { PuppeteerRunnerExtension } from '@puppeteer/replay';
import { PuppeteerScreenRecorder } from 'puppeteer-screen-recorder';

/**
 * Puppeteer Engine Runner for Perceptor
 * 
 * Replays Chrome DevTools Recorder JSON files with video capture
 * Usage: node puppeteer-runner.js <path_to_flow.json>
 */

// Simple delay helper for pacing
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function pickReplaySuffix(logsDir, basePrefix) {
  if (!fs.existsSync(logsDir)) return null;
  const files = fs.readdirSync(logsDir);
  const hasExisting = files.some(
    f => f.startsWith(`${basePrefix}_replay`) || f.startsWith(`${basePrefix}_error-step`)
  );
  if (!hasExisting) {
    return null;
  }
  let suffix = 2;
  while (files.some(f => f === `${basePrefix}_replay_${suffix}.mp4`)) {
    suffix += 1;
  }
  return suffix;
}

// Parse CLI arguments
const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('❌ Usage: node puppeteer-runner.js <path_to_flow.json>');
  console.error('   Example: node puppeteer-runner.js ./scripts/wikipedia-flow.json');
  process.exit(1);
}

// Resolve the JSON file path
let jsonPath = args[0];

// Try multiple path resolutions:
// 1. As provided (absolute or relative to cwd)
// 2. Relative to scripts/ directory
// 3. With scripts/ prefix added
const possiblePaths = [
  jsonPath,
  path.join('scripts', jsonPath),
  path.resolve(process.cwd(), jsonPath),
  path.resolve(process.cwd(), 'scripts', jsonPath)
];

let resolvedPath = null;
for (const testPath of possiblePaths) {
  if (fs.existsSync(testPath)) {
    resolvedPath = testPath;
    break;
  }
}

if (!resolvedPath) {
  console.error(`❌ File not found: ${jsonPath}`);
  console.error(`   Tried paths:`);
  possiblePaths.forEach(p => console.error(`   - ${p}`));
  process.exit(1);
}

jsonPath = resolvedPath;

async function run() {
  // Load and validate flow file (path already validated above)

  console.log(`📂 Loading flow from: ${jsonPath}`);
  const raw = fs.readFileSync(jsonPath, 'utf8');
  let recording;
  
  try {
    recording = JSON.parse(raw);
  } catch (err) {
    console.error('❌ Invalid JSON file:', err.message);
    process.exit(1);
  }

  const steps = Array.isArray(recording.steps) ? recording.steps : [];
  const title = recording.title || '(no title)';
  
  console.log(`🔁 Loaded flow: "${title}"`);
  console.log(`📊 Total steps: ${steps.length}`);

  if (steps.length === 0) {
    console.warn('⚠️  Warning: Flow has no steps to execute');
  }

  // Get run ID from environment (set by Perceptor scheduler)
  const runId = process.env.PERCEPTOR_RUN_ID;
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  
  // Determine output directory and file naming
  const logsDir = 'logs';
  const basePrefix = runId ? `run_${runId}` : `replay-${timestamp}`;
  const suffix = runId ? pickReplaySuffix(logsDir, basePrefix) : null;
  const suffixPart = suffix ? `_replay_${suffix}` : '';
  let videoFile = runId
    ? `${logsDir}/${basePrefix}${suffixPart || '_replay'}.mp4`
    : `replay-${timestamp}.mp4`;
  let screenshotPrefix = runId ? `${basePrefix}${suffixPart || '_replay'}` : basePrefix;
  
  if (runId) {
    console.log(`📋 Run ID: ${runId}`);
  }

  // Launch browser in headless mode
  console.log('🌐 Launching Chromium (headless mode)…');
  const browser = await puppeteer.launch({
    headless: 'shell', // Use new headless mode (was 'true' for old mode)
    defaultViewport: null,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-dev-shm-usage', // Helps with Docker/CI environments
    ],
  });

  const page = await browser.newPage();

  // Set reasonable timeouts
  await page.setDefaultTimeout(15000);
  await page.setDefaultNavigationTimeout(15000);

  // Configure download directory - use absolute path
  const downloadDir = path.resolve(process.cwd(), logsDir, 'tmp');
  if (!fs.existsSync(downloadDir)) {
    fs.mkdirSync(downloadDir, { recursive: true });
  }
  console.log(`📥 Download directory (absolute): ${downloadDir}`);
  
  // Tell Chromium where to save downloads
  const cdp = await page.target().createCDPSession();
  
  // Enable download tracking
  await cdp.send('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: downloadDir,
    eventsEnabled: true,
  });
  
  await cdp.send("Page.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloadDir,
  });
  
  // Track downloads
  let downloadStarted = false;
  cdp.on('Browser.downloadWillBegin', (params) => {
    downloadStarted = true;
    console.log(`📥 Download will begin: ${params.suggestedFilename || params.url}`);
  });
  
  cdp.on('Browser.downloadProgress', (params) => {
    if (params.state === 'completed') {
      console.log(`✅ Download completed: ${params.guid}`);
    } else if (params.state === 'canceled') {
      console.log(`❌ Download canceled: ${params.guid}`);
    } else if (params.state === 'inProgress') {
      console.log(`⏬ Download in progress: ${params.receivedBytes}/${params.totalBytes} bytes`);
    }
  });

  // Set viewport - use recording viewport if available, otherwise default
  const viewport = {
    width: recording.viewport?.width || 1280,
    height: recording.viewport?.height || 720,
  };
  await page.setViewport(viewport);
  console.log(`🖥️  Viewport: ${viewport.width}x${viewport.height}`);

  // Start screen recording
  console.log(`🎥 Starting video recorder → ${videoFile}`);
  const recorder = new PuppeteerScreenRecorder(page, {
    followNewTab: true,
    fps: 30,
    videoFrame: {
      width: viewport.width,
      height: viewport.height,
    },
    videoCodec: 'libx264',
    videoCrf: 18,
    aspectRatio: '16:9',
  });
  
  try {
    await recorder.start(videoFile);
  } catch (err) {
    console.error('⚠️  Failed to start video recording:', err.message);
    console.log('   Continuing without video…');
  }

  // Create extension to execute recorder steps with increased timeout
  const extension = new PuppeteerRunnerExtension(browser, page, {
    timeout: 30000, // 30 seconds timeout for each step
  });

  console.log('');
  console.log('▶️  Replaying steps…');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  let successCount = 0;
  let failCount = 0;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const stepNum = i + 1;

    // Build detailed log line
    let detail = '';
    if (step.url) detail += ` url="${step.url}"`;
    if (step.value !== undefined) detail += ` value=${JSON.stringify(step.value)}`;
    if (step.selectors && step.selectors.length > 0) {
      try {
        // Show first selector (usually the most readable)
        const selector = step.selectors[0];
        if (Array.isArray(selector) && selector.length > 0) {
          detail += ` selector="${selector[0]}"`;
        } else if (typeof selector === 'string') {
          detail += ` selector="${selector}"`;
        }
      } catch (_) {
        // Ignore selector parse errors
      }
    }
    if (step.button !== undefined) detail += ` button="${step.button}"`;
    if (step.key) detail += ` key="${step.key}"`;

    console.log(`[${stepNum}/${steps.length}] ${step.type}${detail}`);

    try {
      // Execute step using PuppeteerRunnerExtension
      if (typeof extension.runStep === 'function') {
        await extension.runStep(step);
        successCount++;
      } else {
        // Fallback for basic step types if runStep doesn't exist
        switch (step.type) {
          case 'setViewport':
            if (step.width && step.height) {
              await page.setViewport({ width: step.width, height: step.height });
              successCount++;
            }
            break;
          case 'navigate':
            if (step.url) {
              await page.goto(step.url, { waitUntil: 'load' });
              successCount++;
            }
            break;
          default:
            console.warn(
              `    ⚠️  Unsupported step type "${step.type}" (PuppeteerRunnerExtension unavailable)`
            );
            failCount++;
        }
      }

      // Small delay for video capture and visual pacing
      await delay(250);

    } catch (err) {
      failCount++;
      console.error(`    ❌ Step ${stepNum} failed:`, err.message);
      
      // Take screenshot on error for debugging
      try {
        const screenshotPath = runId
          ? `${logsDir}/${screenshotPrefix}_error-step-${stepNum}.png`
          : `error-step-${stepNum}-${timestamp}.png`;
        await page.screenshot({ path: screenshotPath });
        console.log(`    📸 Screenshot saved: ${screenshotPath}`);
      } catch (screenshotErr) {
        // Ignore screenshot errors
      }

      // Continue with next step instead of stopping
      console.log(`    ⏩ Continuing to next step…`);
    }
  }

  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('');
  console.log('✅ Flow execution complete');
  console.log(`📊 Results: ${successCount} successful, ${failCount} failed`);

  // Wait for downloads to complete (check for .crdownload files)
  console.log('⏳ Waiting for downloads to complete...');
  const maxWaitTime = 30000; // 30 seconds max wait
  const startWait = Date.now();
  let downloadComplete = false;
  
  // First, give downloads a moment to start
  await delay(2000);
  
  // Count initial files in download directory
  let initialFiles = [];
  try {
    initialFiles = fs.readdirSync(downloadDir);
    console.log(`📂 Initial files in download directory: ${initialFiles.length}`);
  } catch (e) {
    console.log(`⚠️  Could not read download directory: ${e.message}`);
  }
  
  while (Date.now() - startWait < maxWaitTime) {
    // Check if there are any incomplete downloads (.crdownload files)
    const files = fs.readdirSync(downloadDir);
    const incompleteDownloads = files.filter(f => f.endsWith('.crdownload') || f.endsWith('.tmp'));
    
    if (incompleteDownloads.length === 0) {
      downloadComplete = true;
      break;
    }
    
    console.log(`⏳ Waiting for ${incompleteDownloads.length} download(s) to complete...`);
    await delay(1000); // Check every second
  }
  
  // Final verification - list downloaded files
  let finalFiles = [];
  try {
    finalFiles = fs.readdirSync(downloadDir);
    const downloadedFiles = finalFiles.filter(f => !initialFiles.includes(f));
    console.log(`📥 Downloaded files (${downloadedFiles.length}): ${downloadedFiles.join(', ') || 'none'}`);
    console.log(`📂 Total files in ${downloadDir}: ${finalFiles.length}`);
  } catch (e) {
    console.log(`⚠️  Could not verify downloads: ${e.message}`);
  }
  
  if (downloadComplete) {
    console.log('✅ Downloads completed');
  } else {
    console.log('⚠️  Download timeout - some files may still be downloading');
  }

  // Hold browser open briefly to capture final state
  console.log('⏳ Capturing final state (3 seconds)…');
  await delay(3000);

  // Stop recording
  console.log('🛑 Stopping video recorder…');
  try {
    await recorder.stop();
    console.log(`✅ Video saved: ${videoFile}`);
  } catch (err) {
    console.error('⚠️  Failed to stop recorder:', err.message);
  }

  // Close browser
  console.log('🔒 Closing browser…');
  await browser.close();

  console.log('');
  console.log('🏁 Done!');
  
  if (failCount > 0) {
    console.log(`⚠️  ${failCount} step(s) failed - review logs above`);
    process.exit(1); // Exit with error code if any steps failed
  }
}

// Execute with error handling
run().catch(err => {
  console.error('');
  console.error('💥 Fatal error during replay:');
  console.error(err);
  console.error('');
  console.error('Stack trace:');
  console.error(err.stack);
  process.exit(1);
});
