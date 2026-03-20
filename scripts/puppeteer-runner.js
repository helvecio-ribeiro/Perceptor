import fs from 'fs';
import path from 'path';
import sqlite3 from 'better-sqlite3';
import crypto from 'crypto';
import puppeteer from 'puppeteer';
import { PuppeteerRunnerExtension } from '@puppeteer/replay';
import { PuppeteerScreenRecorder } from 'puppeteer-screen-recorder';

/**
 * Puppeteer Engine Runner for Versa
 * 
 * Replays Chrome DevTools Recorder JSON files with video capture
 * Usage: node puppeteer-runner.js <path_to_flow.json>
 */

// Simple delay helper for pacing
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function decryptSetting(encrypted) {
  const parts = String(encrypted).split(':');
  if (parts.length !== 3) {
    return encrypted;
  }
  const [ivHex, tagHex, cipherHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const ciphertext = Buffer.from(cipherHex, 'hex');
  const keySeed = process.env.ENCRYPTION_KEY || 'perceptor-secret-key-32-chars!!';
  const key = crypto.scryptSync(keySeed, 'salt', 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString('utf8');
}

function defaultDbPath() {
  return path.join(process.cwd(), 'perceptor.db');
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

function substituteInString(text, dbPath, cache) {
  if (!text || typeof text !== 'string') return text;
  return text.replace(/\{([A-Z0-9_]+)\}/g, (_, key) => {
    if (!cache.has(key)) {
      cache.set(key, loadSetting(dbPath, key));
    }
    return cache.get(key);
  });
}

function substituteInObject(value, dbPath, cache) {
  if (typeof value === 'string') {
    return substituteInString(value, dbPath, cache);
  }
  if (Array.isArray(value)) {
    return value.map(item => substituteInObject(item, dbPath, cache));
  }
  if (value && typeof value === 'object') {
    const result = {};
    Object.entries(value).forEach(([key, val]) => {
      result[key] = substituteInObject(val, dbPath, cache);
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
    return path.resolve(process.cwd(), inputPath);
  }
  return path.resolve(process.cwd(), 'ui_flows', inputPath);
};

jsonPath = resolveFlowPath(jsonPath);

if (!fs.existsSync(jsonPath)) {
  console.error(`❌ File not found: ${jsonPath}`);
  process.exit(1);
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
  recording = substituteInObject(recording, dbPath, new Map());

  const steps = Array.isArray(recording.steps) ? recording.steps : [];
  const title = recording.title || '(no title)';
  
  console.log(`🔁 Loaded flow: "${title}"`);
  console.log(`📊 Total steps: ${steps.length}`);

  if (steps.length === 0) {
    console.warn('⚠️  Warning: Flow has no steps to execute');
  }

  // Get run ID from environment (set by Versa scheduler)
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
  const browserContext = browser.defaultBrowserContext();

  // Set reasonable timeouts
  const defaultTimeoutMs = 15000;
  await page.setDefaultTimeout(defaultTimeoutMs);
  await page.setDefaultNavigationTimeout(defaultTimeoutMs);

  const isHttpUrl = (url) => typeof url === 'string' && /^https?:\/\//i.test(url);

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

  const waitForSelectors = async (selectors, timeoutMs) => {
    const selectorList = [];
    for (const entry of selectors || []) {
      if (Array.isArray(entry)) {
        selectorList.push(...entry);
      } else if (typeof entry === 'string') {
        selectorList.push(entry);
      }
    }
    if (selectorList.length === 0) {
      throw new Error('waitForElement has no selectors');
    }
    let lastError = null;
    for (const selector of selectorList) {
      try {
        await page.waitForSelector(selector, { timeout: timeoutMs });
        return selector;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('waitForElement failed for all selectors');
  };

  const waitForMatchValue = async (match, value, timeoutMs) => {
    const normalizedMatch = typeof match === 'string' ? match.toLowerCase() : 'text';
    const normalizedValue = String(value ?? '').trim();
    if (!normalizedValue) {
      throw new Error('waitForElement requires a value');
    }
    await page.waitForFunction(({ currentMatch, currentValue }) => {
      const getElementValues = (element) => [
        element.innerText || '',
        element.textContent || '',
        element.getAttribute?.('placeholder') || '',
        element.getAttribute?.('aria-label') || '',
        typeof element.value === 'string' ? element.value : '',
      ];

      const normalizeText = (text) => String(text || '').replace(/\s+/g, ' ').trim();

      const findMatchingElement = (root, matcher) => {
        if (!root) return null;
        const queue = [];
        if (root instanceof Document || root instanceof ShadowRoot) {
          if (root.documentElement) queue.push(root.documentElement);
          else queue.push(...Array.from(root.children || []));
        } else if (root instanceof Element) {
          queue.push(root);
        }

        while (queue.length) {
          const current = queue.shift();
          if (!(current instanceof Element)) continue;
          if (matcher(current)) {
            return current;
          }
          if (current.shadowRoot) {
            queue.push(...Array.from(current.shadowRoot.children));
          }
          queue.push(...Array.from(current.children));
        }
        return null;
      };

      if (currentMatch === 'id') {
        return !!findMatchingElement(document, (element) => element.id === currentValue);
      }
      if (currentMatch === 'class') {
        return !!findMatchingElement(document, (element) => element.classList.contains(currentValue));
      }
      return !!findMatchingElement(document, (element) =>
        getElementValues(element).some((entry) => normalizeText(entry).includes(currentValue))
      );
    }, { timeout: timeoutMs, polling: 200 }, { currentMatch: normalizedMatch, currentValue: normalizedValue });
    console.log(`    ✅ waitForElement matched ${normalizedMatch} "${normalizedValue}"`);
  };

  const assertElement = async (match, value) => {
    const normalizedMatch = typeof match === 'string' ? match.toLowerCase() : 'text';
    const normalizedValue = String(value ?? '').trim();
    const timeoutMs = 10000;
    const pollIntervalMs = 200;
    if (!normalizedValue) {
      throw new Error('assertElement requires a value');
    }

    const description = `${normalizedMatch} "${normalizedValue}"`;
    const start = Date.now();
    let result = { ok: false, description };

    while (Date.now() - start < timeoutMs) {
      result = await page.evaluate(({ currentMatch, currentValue }) => {
        const getElementValues = (element) => [
          element.innerText || '',
          element.textContent || '',
          element.getAttribute?.('placeholder') || '',
          element.getAttribute?.('aria-label') || '',
          typeof element.value === 'string' ? element.value : '',
        ];

        const normalizeText = (text) => String(text || '').replace(/\s+/g, ' ').trim();

        const findMatchingElement = (root, matcher) => {
          if (!root) return null;
          const queue = [];
          if (root instanceof Document || root instanceof ShadowRoot) {
            if (root.documentElement) queue.push(root.documentElement);
            else queue.push(...Array.from(root.children || []));
          } else if (root instanceof Element) {
            queue.push(root);
          }

          while (queue.length) {
            const current = queue.shift();
            if (!(current instanceof Element)) continue;
            if (matcher(current)) {
              return current;
            }
            if (current.shadowRoot) {
              queue.push(...Array.from(current.shadowRoot.children));
            }
            queue.push(...Array.from(current.children));
          }
          return null;
        };

        if (currentMatch === 'id') {
          return {
            ok: !!findMatchingElement(document, (element) => element.id === currentValue),
            description: `id "${currentValue}"`,
          };
        }
        if (currentMatch === 'class') {
          return {
            ok: !!findMatchingElement(document, (element) => element.classList.contains(currentValue)),
            description: `class "${currentValue}"`,
          };
        }
        return {
          ok: !!findMatchingElement(document, (element) =>
            getElementValues(element).some((entry) => normalizeText(entry).includes(currentValue))
          ),
          description: `text "${currentValue}"`,
        };
      }, { currentMatch: normalizedMatch, currentValue: normalizedValue });

      if (result.ok) {
        break;
      }

      await delay(pollIntervalMs);
    }

    if (!result.ok) {
      throw new Error(`Validation failed for ${result.description} after ${timeoutMs}ms`);
    }

    console.log(`    ✅ Validation passed for ${result.description}`);
  };

  const scrollToElement = async (match, value, block) => {
    const normalizedMatch = typeof match === 'string' ? match.toLowerCase() : 'text';
    const normalizedValue = String(value ?? '').trim();
    const normalizedBlock = ['start', 'center', 'end'].includes(block) ? block : 'center';
    if (!normalizedValue) {
      throw new Error('scrollToElement requires a value');
    }

    const result = await page.evaluate(({ currentMatch, currentValue, currentBlock }) => {
      const getElementValues = (element) => [
        element.innerText || '',
        element.textContent || '',
        element.getAttribute?.('placeholder') || '',
        element.getAttribute?.('aria-label') || '',
        typeof element.value === 'string' ? element.value : '',
      ];

      const normalizeText = (text) => String(text || '').replace(/\s+/g, ' ').trim();

      const findMatchingElement = (root, matcher) => {
        if (!root) return null;
        const queue = [];
        if (root instanceof Document || root instanceof ShadowRoot) {
          if (root.documentElement) queue.push(root.documentElement);
          else queue.push(...Array.from(root.children || []));
        } else if (root instanceof Element) {
          queue.push(root);
        }

        while (queue.length) {
          const current = queue.shift();
          if (!(current instanceof Element)) continue;
          if (matcher(current)) {
            return current;
          }
          if (current.shadowRoot) {
            queue.push(...Array.from(current.shadowRoot.children));
          }
          queue.push(...Array.from(current.children));
        }
        return null;
      };

      let element = null;
      if (currentMatch === 'id') {
        element = findMatchingElement(document, (candidate) => candidate.id === currentValue);
      } else if (currentMatch === 'class') {
        element = findMatchingElement(document, (candidate) => candidate.classList.contains(currentValue));
      } else {
        element = findMatchingElement(document, (candidate) =>
          getElementValues(candidate).some((entry) => normalizeText(entry).includes(currentValue))
        );
      }

      if (!element) {
        return { ok: false };
      }

      element.scrollIntoView({ behavior: 'auto', block: currentBlock, inline: 'nearest' });
      return { ok: true };
    }, { currentMatch: normalizedMatch, currentValue: normalizedValue, currentBlock: normalizedBlock });

    if (!result.ok) {
      throw new Error(`Could not scroll to ${normalizedMatch} "${normalizedValue}"`);
    }

    console.log(`    ✅ Scrolled to ${normalizedMatch} "${normalizedValue}" (${normalizedBlock})`);
  };

  const scrollPage = async (deltaY) => {
    const normalizedDelta = Number.isFinite(deltaY) ? Math.round(deltaY) : 0;
    if (!normalizedDelta) {
      throw new Error('scrollPage requires a non-zero deltaY');
    }
    await page.evaluate((scrollDeltaY) => {
      window.scrollBy(0, scrollDeltaY);
    }, normalizedDelta);
    console.log(`    ✅ Scrolled ${normalizedDelta < 0 ? 'up' : 'down'} ${Math.abs(normalizedDelta)}px`);
  };

  const clickElement = async (match, value) => {
    const normalizedMatch = typeof match === 'string' ? match.toLowerCase() : 'text';
    const normalizedValue = String(value ?? '').trim();
    if (!normalizedValue) {
      throw new Error('clickElement requires a value');
    }

    const target = await page.evaluate(({ currentMatch, currentValue }) => {
      const getElementValues = (element) => [
        element.innerText || '',
        element.textContent || '',
        element.getAttribute?.('placeholder') || '',
        element.getAttribute?.('aria-label') || '',
        typeof element.value === 'string' ? element.value : '',
      ];

      const normalizeText = (text) => String(text || '').replace(/\s+/g, ' ').trim();

      const isClickableElement = (element) => {
        if (!element || !(element instanceof Element)) return false;
        const tag = element.tagName.toLowerCase();
        const role = (element.getAttribute('role') || '').toLowerCase();
        const tabIndex = element.tabIndex;
        const style = window.getComputedStyle(element);

        if (style.pointerEvents === 'none' || style.visibility === 'hidden' || style.display === 'none') {
          return false;
        }

        if (['a', 'button', 'label', 'summary', 'option'].includes(tag)) return true;
        if (['input', 'select', 'textarea'].includes(tag) && !element.disabled) return true;
        if (element.hasAttribute('onclick')) return true;
        if (role && ['button', 'link', 'tab', 'menuitem', 'checkbox', 'radio', 'switch'].includes(role)) return true;
        if (typeof tabIndex === 'number' && tabIndex >= 0) return true;
        if (style.cursor === 'pointer') return true;
        return false;
      };

      const resolveClickTarget = (element) => {
        let current = element;
        let fallback = element;
        while (current && current !== document.body && current !== document.documentElement) {
          const rect = current.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            fallback = current;
          }
          if (isClickableElement(current)) {
            return current;
          }
          current = current.parentElement;
        }
        return fallback;
      };

      const findMatchingElement = (root, matcher) => {
        if (!root) return null;
        const queue = [];
        if (root instanceof Document || root instanceof ShadowRoot) {
          if (root.documentElement) queue.push(root.documentElement);
          else queue.push(...Array.from(root.children || []));
        } else if (root instanceof Element) {
          queue.push(root);
        }

        while (queue.length) {
          const current = queue.shift();
          if (!(current instanceof Element)) continue;
          if (matcher(current)) {
            return current;
          }
          if (current.shadowRoot) {
            queue.push(...Array.from(current.shadowRoot.children));
          }
          queue.push(...Array.from(current.children));
        }
        return null;
      };

      let element = null;
      if (currentMatch === 'id') {
        element = findMatchingElement(document, (candidate) => candidate.id === currentValue);
      } else if (currentMatch === 'class') {
        element = findMatchingElement(document, (candidate) => candidate.classList.contains(currentValue));
      } else {
        element = findMatchingElement(document, (candidate) =>
          getElementValues(candidate).some((entry) => normalizeText(entry).includes(currentValue))
        );
      }

      if (!element) {
        return { ok: false };
      }

      const resolved = resolveClickTarget(element);
      const rect = resolved.getBoundingClientRect();
      if (!rect.width || !rect.height) {
        return { ok: false };
      }

      return {
        ok: true,
        x: Math.round(rect.left + (rect.width / 2)),
        y: Math.round(rect.top + (rect.height / 2)),
      };
    }, { currentMatch: normalizedMatch, currentValue: normalizedValue });

    if (!target.ok) {
      throw new Error(`Could not click ${normalizedMatch} "${normalizedValue}"`);
    }

    await page.mouse.click(target.x, target.y);
    console.log(`    ✅ Clicked ${normalizedMatch} "${normalizedValue}"`);
  };

  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      void setGeolocationForUrl(frame.url());
    }
  });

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
      if (step.type === 'navigate' && step.url) {
        await setGeolocationForUrl(step.url);
      }
      // Execute step using PuppeteerRunnerExtension
      if (step.type === 'assertElement') {
        await assertElement(step.match, step.value);
        successCount++;
      } else if (step.type === 'clickElement') {
        await clickElement(step.match, step.value);
        successCount++;
      } else if (step.type === 'scrollToElement') {
        await scrollToElement(step.match, step.value, step.block);
        successCount++;
      } else if (step.type === 'scrollPage') {
        await scrollPage(step.deltaY);
        successCount++;
      } else if (step.type === 'waitForElement' && stepTimeoutOverride) {
        if (Array.isArray(step.selectors) && step.selectors.length > 0) {
          const selector = await waitForSelectors(step.selectors, stepTimeoutOverride);
          console.log(`    ✅ waitForElement matched selector="${selector}"`);
        } else {
          await waitForMatchValue(step.match, step.value, stepTimeoutOverride);
        }
        successCount++;
      } else if (typeof extension.runStep === 'function') {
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
          case 'assertElement':
            await assertElement(step.match, step.value);
            successCount++;
            break;
          case 'clickElement':
            await clickElement(step.match, step.value);
            successCount++;
            break;
          case 'waitForElement':
            await waitForMatchValue(step.match, step.value, step.timeoutMs || defaultTimeoutMs);
            successCount++;
            break;
          case 'scrollToElement':
            await scrollToElement(step.match, step.value, step.block);
            successCount++;
            break;
          case 'scrollPage':
            await scrollPage(step.deltaY);
            successCount++;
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
