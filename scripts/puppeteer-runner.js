import fs from 'fs';
import path from 'path';
import sqlite3 from 'better-sqlite3';
import puppeteer from 'puppeteer';
import { PuppeteerScreenRecorder } from 'puppeteer-screen-recorder';
import { fileURLToPath } from 'url';
import uiImageTemplateStore from '../lib/ui-image-template-store.js';
import uiImageMatcher from '../lib/ui-image-matcher.js';
import domActions from '../lib/ui-flow-dom-actions.cjs';
import runtimeUtils from '../lib/ui-flow-runtime-utils.cjs';
import { createRequire } from 'module';

const {
  applyRecordedChange: applyRecordedChangeShared,
  clickPageElement: clickPageElementShared,
  pressStepKey: pressStepKeyShared,
  scrollToPageElement: scrollToPageElementShared,
  validatePageElement: validatePageElementShared,
  waitForPageElement: waitForPageElementShared,
  waitForRecordedSelector: waitForRecordedSelectorShared,
} = domActions;
const { delay, settlePage } = runtimeUtils;
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
const require = createRequire(import.meta.url);
const { decryptEncryptedValue } = require('../lib/security-config');

/**
 * Puppeteer Engine Runner for Versa
 * 
 * Replays Chrome DevTools Recorder JSON files with video capture
 * Usage: node puppeteer-runner.js <path_to_flow.json>
 */

function decryptSetting(encrypted) {
  return decryptEncryptedValue(encrypted, 'Puppeteer runner');
}

function defaultDbPath() {
  return path.join(ROOT_DIR, 'perceptor.db');
}

function loadSetting(dbPath, key) {
  const db = new sqlite3(dbPath, { readonly: true });
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    if (!row || !row.value) {
      throw new Error(`Missing setting: ${key}`);
    }
    return decryptSetting(row.value);
  } finally {
    db.close();
  }
}

function loadRunInput(dbPath, runId, key) {
  if (!runId || !key) {
    return null;
  }
  const db = new sqlite3(dbPath, { readonly: true });
  try {
    const row = db.prepare('SELECT value FROM run_inputs WHERE run_id = ? AND key = ?').get(runId, key);
    return row && row.value != null ? String(row.value) : null;
  } finally {
    db.close();
  }
}

function loadPreviousTaskOutputField(dbPath, runId, fieldName) {
  if (!runId || !fieldName) {
    return null;
  }
  const db = new sqlite3(dbPath, { readonly: true });
  try {
    const row = db.prepare(`
      SELECT output_text, output_file
      FROM run_task_outputs
      WHERE run_id = ?
      ORDER BY created_date DESC, id DESC
      LIMIT 1
    `).get(runId);
    if (!row) return null;
    const value = row[fieldName];
    return value != null ? String(value) : null;
  } finally {
    db.close();
  }
}

function resolveMacroValue(dbPath, runId, key, cache) {
  if (cache.has(key)) {
    return cache.get(key);
  }

  let resolved = null;
  if (key === 'ITEM' && process.env.PERCEPTOR_ITEM != null) {
    resolved = String(process.env.PERCEPTOR_ITEM);
  } else if (key === 'ITEM_INDEX' && process.env.PERCEPTOR_ITEM_INDEX != null) {
    resolved = String(process.env.PERCEPTOR_ITEM_INDEX);
  } else if (key === 'TASK_OUTPUT') {
    resolved = loadPreviousTaskOutputField(dbPath, runId, 'output_text');
  } else if (key === 'TASK_FILE') {
    resolved = loadPreviousTaskOutputField(dbPath, runId, 'output_file');
  } else if (key === 'RUN_TEMP_DIR' && process.env.PERCEPTOR_RUN_TEMP_DIR != null) {
    resolved = String(process.env.PERCEPTOR_RUN_TEMP_DIR);
  } else if (key === 'ETC_DIR' && process.env.PERCEPTOR_ETC_DIR != null) {
    resolved = String(process.env.PERCEPTOR_ETC_DIR);
  }

  if (resolved == null) {
    resolved = loadRunInput(dbPath, runId, key);
  }

  if (resolved == null) {
    resolved = loadSetting(dbPath, key);
  }

  cache.set(key, resolved);
  return resolved;
}

function substituteInString(text, dbPath, cache, runId) {
  if (!text || typeof text !== 'string') return text;
  return text.replace(/\{([A-Z0-9_]+)\}/g, (_, key) => {
    return resolveMacroValue(dbPath, runId, key, cache);
  });
}

function substituteInObject(value, dbPath, cache, runId) {
  if (typeof value === 'string') {
    return substituteInString(value, dbPath, cache, runId);
  }
  if (Array.isArray(value)) {
    return value.map(item => substituteInObject(item, dbPath, cache, runId));
  }
  if (value && typeof value === 'object') {
    const result = {};
    Object.entries(value).forEach(([key, val]) => {
      result[key] = substituteInObject(val, dbPath, cache, runId);
    });
    return result;
  }
  return value;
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

function resolveRunTempDir() {
  const explicit = process.env.PERCEPTOR_RUN_TEMP_DIR;
  if (explicit && explicit.trim()) {
    const resolved = path.resolve(explicit.trim());
    if (!fs.existsSync(resolved)) {
      fs.mkdirSync(resolved, { recursive: true });
    }
    return resolved;
  }
  const fallback = path.resolve(ROOT_DIR, 'logs', 'tmp');
  if (!fs.existsSync(fallback)) {
    fs.mkdirSync(fallback, { recursive: true });
  }
  return fallback;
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

const resolveFlowPath = (inputPath) => {
  if (!inputPath) return inputPath;
  if (path.dirname(inputPath) !== '.') {
    return path.resolve(ROOT_DIR, inputPath);
  }
  return path.resolve(ROOT_DIR, 'ui_flows', inputPath);
};

jsonPath = resolveFlowPath(jsonPath);

if (!fs.existsSync(jsonPath)) {
  console.error(`❌ File not found: ${jsonPath}`);
  process.exit(1);
}

function isRuntimeNavigationRace(error) {
  const message = String(error?.message || error || '');
  return (
    message.includes('Execution context was destroyed') ||
    message.includes('Cannot find context with specified id') ||
    message.includes('Navigating frame was detached')
  );
}

function isNavigationTimeout(error) {
  const message = String(error?.message || error || '');
  return error?.name === 'TimeoutError' && message.includes('Navigation timeout');
}

async function stopPageLoading(page) {
  let client;
  try {
    client = await page.target().createCDPSession();
    await client.send('Page.stopLoading');
  } catch (error) {
    console.log(`    ⚠️  Could not stop page loading after timeout: ${error.message}`);
  } finally {
    if (client) {
      await client.detach().catch(() => {});
    }
  }
}

async function navigateFlowPage(page, url, timeoutMs) {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
  } catch (error) {
    if (!isNavigationTimeout(error) || page.url() === 'about:blank') {
      throw error;
    }
    console.log(`    ⚠️  Navigation timed out after ${timeoutMs}ms; continuing at ${page.url()}`);
    await stopPageLoading(page);
  }
}

async function run() {
  // Load and validate flow file (path already validated above)

  console.log(`📂 Loading flow from: ${jsonPath}`);
  const raw = fs.readFileSync(jsonPath, 'utf8');
  let recording;
  let originalRecording;
  
  try {
    originalRecording = JSON.parse(raw);
    recording = originalRecording;
  } catch (err) {
    console.error('❌ Invalid JSON file:', err.message);
    process.exit(1);
  }
  const dbPath = process.env.PERCEPTOR_DB_PATH || defaultDbPath();
  const runId = process.env.PERCEPTOR_RUN_ID;
  recording = substituteInObject(recording, dbPath, new Map(), runId);

  const steps = Array.isArray(recording.steps) ? recording.steps : [];
  const title = recording.title || '(no title)';
  
  console.log(`🔁 Loaded flow: "${title}"`);
  console.log(`📊 Total steps: ${steps.length}`);

  if (steps.length === 0) {
    console.warn('⚠️  Warning: Flow has no steps to execute');
  }

  // Get run ID from environment (set by Versa scheduler)
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  
  // Determine output directory and file naming
  const logsDir = path.join(ROOT_DIR, 'logs');
  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
  }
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
  const browserContext = browser.defaultBrowserContext();

  // Set reasonable timeouts
  const defaultTimeoutMs = 15000;
  await page.setDefaultTimeout(defaultTimeoutMs);
  await page.setDefaultNavigationTimeout(defaultTimeoutMs);

  const isHttpUrl = (url) => typeof url === 'string' && /^https?:\/\//i.test(url);

  // Configure download directory - use absolute path
  const downloadDir = resolveRunTempDir();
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

  console.log('');
  console.log('▶️  Replaying steps…');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  let successCount = 0;
  let failCount = 0;

  const originalSteps = Array.isArray(originalRecording.steps) ? originalRecording.steps : [];

  const setGeolocationForUrl = async (url) => {
    if (!isHttpUrl(url)) return;
    try {
      const origin = new URL(url).origin;
      console.log(`    📍 Granting geolocation permission for ${origin}`);
      await browserContext.overridePermissions(origin, ['geolocation']);
      await page.setGeolocation({ latitude: 19.3617, longitude: -99.2729, accuracy: 50 });
      console.log(`    📍 Geolocation enabled for ${origin} (19.3617, -99.2729)`);
    } catch (error) {
      console.warn(`⚠️  Failed to set geolocation permissions for ${url}:`, error.message);
    }
  };

  const validateElement = async (match, value) => {
    const result = await validatePageElementShared(page, match, value);
    if (!result.ok) {
      throw new Error(result.message || 'Validation failed.');
    }
    console.log(`    ✅ Validation passed for ${(match || 'text')} "${String(value ?? '').trim()}"`);
  };

  const scrollToElement = async (match, value, block) => {
    const result = await scrollToPageElementShared(page, match, value, block);
    if (!result.ok) {
      throw new Error(result.message || 'Could not scroll to element');
    }
    await settlePage(page);
    console.log(`    ✅ Scrolled to ${(match || 'text')} "${String(value ?? '').trim()}" (${['start', 'center', 'end'].includes(block) ? block : 'center'})`);
  };

  const scrollPage = async (deltaY) => {
    const normalizedDelta = Number.isFinite(deltaY) ? Math.round(deltaY) : 0;
    if (!normalizedDelta) {
      throw new Error('scrollPage requires a non-zero deltaY');
    }
    await page.evaluate((scrollDeltaY) => {
      window.scrollBy(0, scrollDeltaY);
    }, normalizedDelta);
    await settlePage(page);
    console.log(`    ✅ Scrolled ${normalizedDelta < 0 ? 'up' : 'down'} ${Math.abs(normalizedDelta)}px`);
  };

  const clickRecordedStep = async (step) => {
    const selector = await waitForRecordedSelectorShared(page, step.selectors, defaultTimeoutMs);
    const handle = await page.waitForSelector(selector, { visible: true, timeout: defaultTimeoutMs });
    if (!handle) {
      throw new Error('Runtime could not resolve a recorded click target.');
    }
    const box = await handle.boundingBox();
    if (!box) {
      throw new Error('Runtime click target is not visible.');
    }
    const offsetX = Number.isFinite(step.offsetX) ? step.offsetX : Math.round(box.width / 2);
    const offsetY = Number.isFinite(step.offsetY) ? step.offsetY : Math.round(box.height / 2);
    const clickX = Math.round(box.x + Math.min(Math.max(offsetX, 1), Math.max(1, box.width - 1)));
    const clickY = Math.round(box.y + Math.min(Math.max(offsetY, 1), Math.max(1, box.height - 1)));
    await page.mouse.click(clickX, clickY);
    await settlePage(page);
    console.log(`    ✅ Clicked recorded selector "${selector}"`);
  };

  const applyRecordedChange = async (step) => {
    const selector = await applyRecordedChangeShared(page, step.selectors, step.value, defaultTimeoutMs);
    await settlePage(page);
    console.log(`    ✅ Changed recorded selector "${selector}"`);
  };

  const clickElement = async (match, value) => {
    const normalizedMatch = match || 'text';
    const normalizedValue = String(value ?? '').trim();
    await waitForPageElementShared(page, normalizedMatch, normalizedValue, defaultTimeoutMs);
    const target = await clickPageElementShared(page, normalizedMatch, normalizedValue);
    if (!target.ok) {
      throw new Error(target.message || `Could not click ${normalizedMatch} "${normalizedValue}"`);
    }
    await settlePage(page);
    console.log(`    ✅ Clicked ${normalizedMatch} "${normalizedValue}" via <${target.resolvedTag || 'element'}> [${target.clickMethod || 'mouse'}]`);
  };

  const clickImage = async (step, stepNum) => {
    const template = uiImageTemplateStore.getImageTemplateById(Number(step?.templateId));
    if (!template) {
      throw new Error(`Image template ${step?.templateId || ''} was not found.`);
    }

    const screenshotPath = path.join(downloadDir, `click-image-match-${stepNum}-${Date.now()}.png`);
    await page.screenshot({ path: screenshotPath, type: 'png', fullPage: false });
    try {
      const matchResult = await uiImageMatcher.runMatcher(
        path.resolve(screenshotPath),
        path.resolve(ROOT_DIR, template.imagePath),
        step?.threshold || uiImageMatcher.DEFAULT_THRESHOLD
      );
      if (!matchResult.found) {
        if (matchResult.error) {
          throw new Error(`Image template "${template.description}" could not be matched: ${matchResult.error}`);
        }
        throw new Error(
          `Image template "${template.description}" was not found with sufficient confidence (${Number(matchResult.confidence || 0).toFixed(3)} < ${Number(matchResult.threshold || step?.threshold || uiImageMatcher.DEFAULT_THRESHOLD).toFixed(3)}).`
        );
      }
      await uiImageMatcher.writeDebugOverlay(path.resolve(screenshotPath), matchResult, `run-${runId || 'manual'}-click-image`);
      const clickX = Math.round(matchResult.x + (Number(template.clickOffsetX) || Math.round(matchResult.width / 2)));
      const clickY = Math.round(matchResult.y + (Number(template.clickOffsetY) || Math.round(matchResult.height / 2)));
      await page.mouse.click(clickX, clickY);
      await settlePage(page);
      console.log(`    ✅ Clicked image template "${template.description}" (${Number(matchResult.confidence).toFixed(3)})`);
    } finally {
      fs.rmSync(screenshotPath, { force: true });
    }
  };

  const pressStepKey = async (key, modifiers = []) => {
    await pressStepKeyShared(page, key, modifiers);
    const activeModifiers = Array.isArray(modifiers) ? modifiers.filter(Boolean) : [];
    await settlePage(page);
    console.log(`    ✅ Pressed ${activeModifiers.length ? `${activeModifiers.join('+')}+` : ''}${key}`);
  };

  const keyDown = async (step) => {
    if (!step.key) {
      throw new Error('keyDown requires a key');
    }
    const hasNavigationAssertion = Array.isArray(step.assertedEvents)
      && step.assertedEvents.some((event) => event && event.type === 'navigation');

    if (hasNavigationAssertion) {
      const beforeUrl = page.url();
      try {
        await Promise.all([
          page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: defaultTimeoutMs }),
          page.keyboard.down(step.key),
        ]);
      } catch (error) {
        if (!isNavigationTimeout(error) || page.url() === beforeUrl) {
          throw error;
        }
        console.log(`    ⚠️  Navigation timed out after ${defaultTimeoutMs}ms; continuing at ${page.url()}`);
        await stopPageLoading(page);
      }
      await settlePage(page);
    } else {
      await page.keyboard.down(step.key);
    }
    console.log(`    ✅ Key down ${step.key}`);
  };

  const keyUp = async (step) => {
    if (!step.key) {
      throw new Error('keyUp requires a key');
    }
    await page.keyboard.up(step.key);
    console.log(`    ✅ Key up ${step.key}`);
  };

  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      void setGeolocationForUrl(frame.url());
    }
  });

  const executeStep = async (step, stepTimeoutOverride, stepNum) => {
    if (step.type === 'navigate' && step.url) {
      await setGeolocationForUrl(step.url);
    }
    if (step.type === 'setViewport') {
      if (!step.width || !step.height) {
        throw new Error('setViewport requires width and height');
      }
      await page.setViewport({ width: step.width, height: step.height });
      successCount++;
    } else if (step.type === 'navigate') {
      if (!step.url) {
        throw new Error('navigate requires url');
      }
      await navigateFlowPage(page, step.url, defaultTimeoutMs);
      successCount++;
    } else if (step.type === 'assertElement') {
      await validateElement(step.match, step.value);
      successCount++;
    } else if (step.type === 'click') {
      await clickRecordedStep(step);
      successCount++;
    } else if (step.type === 'change') {
      await applyRecordedChange(step);
      successCount++;
    } else if (step.type === 'clickElement') {
      await clickElement(step.match, step.value);
      successCount++;
    } else if (step.type === 'clickImage') {
      await clickImage(step, stepNum);
      successCount++;
    } else if (step.type === 'pressKey') {
      await pressStepKey(step.key, step.modifiers);
      successCount++;
    } else if (step.type === 'keyDown') {
      await keyDown(step);
      successCount++;
    } else if (step.type === 'keyUp') {
      await keyUp(step);
      successCount++;
    } else if (step.type === 'scrollToElement') {
      await scrollToElement(step.match, step.value, step.block);
      successCount++;
    } else if (step.type === 'scrollPage') {
      await scrollPage(step.deltaY);
      successCount++;
    } else if (step.type === 'waitForElement') {
      if (Array.isArray(step.selectors) && step.selectors.length > 0) {
        const selector = await waitForRecordedSelectorShared(page, step.selectors, stepTimeoutOverride || defaultTimeoutMs);
        await settlePage(page);
        console.log(`    ✅ waitForElement matched selector="${selector}"`);
      } else {
        await waitForPageElementShared(page, step.match, step.value, stepTimeoutOverride || defaultTimeoutMs);
        await settlePage(page);
        console.log(`    ✅ waitForElement matched ${(step.match || 'text')} "${String(step.value ?? '').trim()}"`);
      }
      successCount++;
    } else {
      throw new Error(`Unsupported step type "${step.type}"`);
    }
  };

  const executeStepWithRetry = async (step, stepTimeoutOverride, stepNum) => {
    try {
      await executeStep(step, stepTimeoutOverride, stepNum);
    } catch (error) {
      if (!isRuntimeNavigationRace(error)) {
        throw error;
      }
      await settlePage(page);
      await delay(400);
      await executeStep(step, stepTimeoutOverride, stepNum);
    }
  };

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const originalStep = originalSteps[i] || {};
    const stepNum = i + 1;

    // Build detailed log line
    let detail = '';
    if (step.url) detail += ` url="${step.url}"`;
    if (step.value !== undefined) {
      const rawValue = typeof originalStep.value === 'string' ? originalStep.value : null;
      const displayValue = rawValue && /\{[A-Z0-9_]+\}/.test(rawValue)
        ? rawValue
        : JSON.stringify(step.value);
      detail += ` value=${displayValue}`;
    }
    if (step.match) detail += ` match="${step.match}"`;
    if (step.deltaY !== undefined) detail += ` deltaY="${step.deltaY}"`;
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

    let stepTimeoutOverride = null;
    const shouldOverrideTimeout = step.type === 'waitForElement' && Number.isFinite(step.timeoutMs);
    if (shouldOverrideTimeout) {
      stepTimeoutOverride = Math.max(0, Math.floor(step.timeoutMs));
      if (stepTimeoutOverride > 0) {
        console.log(`    ⏱️  Using step timeout: ${stepTimeoutOverride}ms`);
        await page.setDefaultTimeout(stepTimeoutOverride);
      }
    }

    try {
      await executeStepWithRetry(step, stepTimeoutOverride, stepNum);
    } catch (err) {
      failCount++;
      console.error(`    ❌ Step ${stepNum} failed:`, err.message);
      
      // Take screenshot on error for debugging
      try {
        const screenshotPath = runId
          ? `${logsDir}/run_${runId}_error-step-${stepNum}${suffixPart}.png`
          : `error-step-${stepNum}-${timestamp}.png`;
        await page.screenshot({ path: screenshotPath });
        console.log(`    📸 Screenshot saved: ${screenshotPath}`);
      } catch (screenshotErr) {
        // Ignore screenshot errors
      }

      // Continue with next step instead of stopping
      console.log(`    ⏩ Continuing to next step…`);
    } finally {
      if (stepTimeoutOverride !== null) {
        await page.setDefaultTimeout(defaultTimeoutMs);
      }
      await delay(300);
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
