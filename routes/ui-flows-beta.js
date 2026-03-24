const express = require('express');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const sqlite3 = require('better-sqlite3');
const puppeteer = require('../scripts/node_modules/puppeteer');
const { requireAuth, requireAdmin } = require('./access-control');
const db = require('../db');
const {
  TEMPLATE_DIR,
  ensureTemplateStorage,
  buildTempTemplatePath,
  createImageTemplate,
  getImageTemplateById,
  searchImageTemplates,
  buildPermanentTemplateRelativePath,
  updateImageTemplateDescription,
  deactivateImageTemplate,
} = require('../lib/ui-image-template-store');
const { DEFAULT_THRESHOLD, runMatcher, writeDebugOverlay } = require('../lib/ui-image-matcher');
const {
  applyRecordedChange,
  clickPageElement,
  pressStepKey,
  scrollToPageElement,
  validatePageElement,
  waitForPageElement,
  waitForRecordedSelector,
} = require('../lib/ui-flow-dom-actions.cjs');

const router = express.Router();

router.use(requireAuth);
router.use(requireAdmin);

const recorderSessions = new Map();
const DEFAULT_GEOLOCATION = {
  latitude: 19.3617,
  longitude: -99.2729,
  accuracy: 50,
};
const DEFAULT_VIEWPORT = {
  width: 1440,
  height: 900,
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
  isLandscape: true,
};
const PREVIEW_STEP_TIMEOUT_MS = 10000;
const TYPED_KEY_TOKEN_MAP = new Map([
  ['TAB', { key: 'Tab', modifiers: [] }],
  ['SHIFT_TAB', { key: 'Tab', modifiers: ['Shift'] }],
  ['ENTER', { key: 'Enter', modifiers: [] }],
  ['ESCAPE', { key: 'Escape', modifiers: [] }],
  ['BACKSPACE', { key: 'Backspace', modifiers: [] }],
  ['DELETE', { key: 'Delete', modifiers: [] }],
  ['ARROW_UP', { key: 'ArrowUp', modifiers: [] }],
  ['ARROW_DOWN', { key: 'ArrowDown', modifiers: [] }],
  ['ARROW_LEFT', { key: 'ArrowLeft', modifiers: [] }],
  ['ARROW_RIGHT', { key: 'ArrowRight', modifiers: [] }],
]);

ensureTemplateStorage();

function decryptSetting(encrypted) {
  const parts = String(encrypted || '').split(':');
  if (parts.length !== 3) {
    return String(encrypted || '');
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

function substituteMacrosInString(text, dbPath, cache) {
  if (!text || typeof text !== 'string') return text;
  return text.replace(/\{([A-Z0-9_]+)\}/g, (_, key) => {
    if (!cache.has(key)) {
      cache.set(key, loadSetting(dbPath, key));
    }
    return cache.get(key);
  });
}

function substituteMacrosInObject(value, dbPath, cache = new Map()) {
  if (typeof value === 'string') {
    return substituteMacrosInString(value, dbPath, cache);
  }
  if (Array.isArray(value)) {
    return value.map((item) => substituteMacrosInObject(item, dbPath, cache));
  }
  if (value && typeof value === 'object') {
    const result = {};
    Object.entries(value).forEach(([key, val]) => {
      result[key] = substituteMacrosInObject(val, dbPath, cache);
    });
    return result;
  }
  return value;
}

function containsMacroToken(text) {
  return typeof text === 'string' && /\{[A-Z0-9_]+\}/.test(text);
}

function buildRecordedTypedValue(actualValue, rawText, resolvedText, clearFirst) {
  const actual = String(actualValue ?? '');
  const raw = String(rawText ?? '');
  const resolved = String(resolvedText ?? '');

  if (!containsMacroToken(raw)) {
    return actual;
  }
  if (clearFirst || actual === resolved) {
    return raw;
  }
  if (resolved && actual.endsWith(resolved)) {
    return `${actual.slice(0, actual.length - resolved.length)}${raw}`;
  }
  return actual;
}

function parseTypedActionSegments(rawText) {
  const text = String(rawText ?? '');
  const segments = [];
  const tokenPattern = /\{\{([A-Z_]+)\}\}/g;
  let cursor = 0;
  let match;

  while ((match = tokenPattern.exec(text)) !== null) {
    if (match.index > cursor) {
      segments.push({ type: 'text', rawText: text.slice(cursor, match.index) });
    }
    const tokenName = String(match[1] || '').trim().toUpperCase();
    const tokenConfig = TYPED_KEY_TOKEN_MAP.get(tokenName);
    if (tokenConfig) {
      segments.push({ type: 'key', key: tokenConfig.key, modifiers: tokenConfig.modifiers || [] });
    } else {
      segments.push({ type: 'text', rawText: match[0] });
    }
    cursor = match.index + match[0].length;
  }

  if (cursor < text.length) {
    segments.push({ type: 'text', rawText: text.slice(cursor) });
  }

  return segments;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function serializeError(error) {
  if (!error) {
    return { message: 'Unknown error' };
  }
  return {
    name: error.name || 'Error',
    message: error.message || String(error),
    stack: error.stack || '',
  };
}

function normalizeUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return '';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    return `https://localhost:3000${trimmed}`;
  }
  return `https://${trimmed}`;
}

function isHttpUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

async function setGeolocationForUrl(browserContext, page, url) {
  if (!browserContext || !page || !isHttpUrl(url)) {
    return;
  }

  try {
    const origin = new URL(url).origin;
    console.log(`UI Flows Beta: granting geolocation permission for ${origin}`);
    await browserContext.overridePermissions(origin, ['geolocation']);
    await page.setGeolocation(DEFAULT_GEOLOCATION);
    console.log(
      `UI Flows Beta: geolocation enabled for ${origin} (${DEFAULT_GEOLOCATION.latitude}, ${DEFAULT_GEOLOCATION.longitude})`
    );
  } catch (error) {
    console.warn(`UI Flows Beta: failed to set geolocation permissions for ${url}: ${error.message}`);
  }
}

async function settlePage(page) {
  try {
    await Promise.race([
      page.waitForNavigation({ waitUntil: 'load', timeout: 1800 }),
      page.waitForNetworkIdle({ idleTime: 350, timeout: 1800 }),
    ]);
  } catch (_) {
    // Best effort only.
  }
  await delay(250);
}

async function closeRecorderSession(userId) {
  const session = recorderSessions.get(userId);
  if (!session) return;
  recorderSessions.delete(userId);
  try {
    if (session.page && !session.page.isClosed()) {
      await session.page.close();
    }
  } catch (_) {
    // Ignore close errors.
  }
  try {
    if (session.browser) {
      await session.browser.close();
    }
  } catch (_) {
    // Ignore close errors.
  }
}

function getTemplatePublicUrl(id) {
  return `/api/ui-flows-beta/image-templates/${id}/image`;
}

function getTempTemplatePublicUrl(tempId) {
  return `/api/ui-flows-beta/image-templates/temp/${encodeURIComponent(tempId)}/image`;
}

function sanitizeCaptureBox(payload) {
  const x = Math.max(0, Math.round(Number(payload?.x) || 0));
  const y = Math.max(0, Math.round(Number(payload?.y) || 0));
  const width = Math.max(1, Math.round(Number(payload?.width) || 0));
  const height = Math.max(1, Math.round(Number(payload?.height) || 0));
  return { x, y, width, height };
}

function getSessionTempTemplate(session, tempId) {
  if (!session || !session.tempTemplates || !tempId) {
    return null;
  }
  return session.tempTemplates.get(String(tempId)) || null;
}

async function clickImageTemplate(page, step, debugLabel) {
  const template = getImageTemplateById(step?.templateId);
  if (!template) {
    throw new Error(`Image template ${step?.templateId || ''} was not found.`);
  }
  const screenshotPath = path.join(
    __dirname,
    '..',
    'logs',
    'tmp',
    `ui-flow-match-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`
  );
  await page.screenshot({ path: screenshotPath, type: 'png', fullPage: false });
  try {
    const matchResult = await runMatcher(path.resolve(screenshotPath), path.resolve(template.imagePath), step?.threshold || DEFAULT_THRESHOLD);
    if (!matchResult.found) {
      throw new Error(
        `Image template "${template.description}" was not found with sufficient confidence (${Number(matchResult.confidence || 0).toFixed(3)} < ${Number(matchResult.threshold || step?.threshold || DEFAULT_THRESHOLD).toFixed(3)}).`
      );
    }
    await writeDebugOverlay(path.resolve(screenshotPath), matchResult, debugLabel);
    const clickX = Math.round(matchResult.x + (Number(template.clickOffsetX) || Math.round(matchResult.width / 2)));
    const clickY = Math.round(matchResult.y + (Number(template.clickOffsetY) || Math.round(matchResult.height / 2)));
    await page.mouse.click(clickX, clickY);
    await settlePage(page);
    return {
      ok: true,
      description: template.description,
      confidence: matchResult.confidence,
      x: clickX,
      y: clickY,
    };
  } finally {
    fs.rmSync(screenshotPath, { force: true });
  }
}

function buildSelectorsForElement(element) {
  if (!element) return [];

  const selectors = [];
  const add = (selector) => {
    if (!selector || selectors.includes(selector)) return;
    selectors.push(selector);
  };

  const tag = (element.tagName || '').toLowerCase();
  const ariaLabel = (element.getAttribute('aria-label') || '').trim();
  const id = element.id || '';
  const name = (element.getAttribute('name') || '').trim();
  const placeholder = (element.getAttribute('placeholder') || '').trim();
  const role = (element.getAttribute('role') || '').trim();
  const text = (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim();

  let labelText = '';
  if (id) {
    const label = element.ownerDocument.querySelector(`label[for="${id.replace(/"/g, '\\"')}"]`);
    if (label) {
      labelText = (label.innerText || label.textContent || '').replace(/\s+/g, ' ').trim();
    }
  }
  if (!labelText) {
    const parentLabel = element.closest('label');
    if (parentLabel) {
      labelText = (parentLabel.innerText || parentLabel.textContent || '').replace(/\s+/g, ' ').trim();
    }
  }

  if (ariaLabel) add(`aria/${ariaLabel}`);
  if (labelText) add(`aria/${labelText}`);
  if (id) add(`#${id}`);
  if (name) add(`${tag || '*'}[name="${name.replace(/"/g, '\\"')}"]`);
  if (placeholder) add(`${tag || '*'}[placeholder="${placeholder.replace(/"/g, '\\"')}"]`);
  if ((tag === 'button' || tag === 'a' || role === 'button') && text) add(`text/${text}`);
  if (tag) add(tag);

  return selectors.slice(0, 5).map((selector) => [selector]);
}

async function getElementInfoAtPoint(page, x, y) {
  return page.evaluate(({ clickX, clickY }) => {
    const element = document.elementFromPoint(clickX, clickY);
    if (!element) return null;

    const rect = element.getBoundingClientRect();
    const offsetX = Math.max(1, clickX - rect.left);
    const offsetY = Math.max(1, clickY - rect.top);

    const selectors = (() => {
      const list = [];
      const add = (selector) => {
        if (!selector || list.includes(selector)) return;
        list.push(selector);
      };

      const tag = (element.tagName || '').toLowerCase();
      const ariaLabel = (element.getAttribute('aria-label') || '').trim();
      const id = element.id || '';
      const name = (element.getAttribute('name') || '').trim();
      const placeholder = (element.getAttribute('placeholder') || '').trim();
      const role = (element.getAttribute('role') || '').trim();
      const text = (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim();

      let labelText = '';
      if (id) {
        const label = document.querySelector(`label[for="${id.replace(/"/g, '\\"')}"]`);
        if (label) {
          labelText = (label.innerText || label.textContent || '').replace(/\s+/g, ' ').trim();
        }
      }
      if (!labelText) {
        const parentLabel = element.closest('label');
        if (parentLabel) {
          labelText = (parentLabel.innerText || parentLabel.textContent || '').replace(/\s+/g, ' ').trim();
        }
      }

      if (ariaLabel) add(`aria/${ariaLabel}`);
      if (labelText) add(`aria/${labelText}`);
      if (id) add(`#${id}`);
      if (name) add(`${tag || '*'}[name="${name.replace(/"/g, '\\"')}"]`);
      if (placeholder) add(`${tag || '*'}[placeholder="${placeholder.replace(/"/g, '\\"')}"]`);
      if ((tag === 'button' || tag === 'a' || role === 'button') && text) add(`text/${text}`);
      if (tag) add(tag);

      return list.slice(0, 5).map((selector) => [selector]);
    })();

    const tag = (element.tagName || '').toLowerCase();
    const type = (element.getAttribute('type') || '').toLowerCase();

    return {
      selectors,
      offsetX,
      offsetY,
      tag,
      type,
    };
  }, { clickX: x, clickY: y });
}

async function getActiveElementInfo(page) {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!element || element === document.body) return null;

    const list = [];
    const add = (selector) => {
      if (!selector || list.includes(selector)) return;
      list.push(selector);
    };

    const tag = (element.tagName || '').toLowerCase();
    const ariaLabel = (element.getAttribute('aria-label') || '').trim();
    const id = element.id || '';
    const name = (element.getAttribute('name') || '').trim();
    const placeholder = (element.getAttribute('placeholder') || '').trim();
    const role = (element.getAttribute('role') || '').trim();
    const text = (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim();
    const value = typeof element.value === 'string' ? element.value : '';

    let labelText = '';
    if (id) {
      const label = document.querySelector(`label[for="${id.replace(/"/g, '\\"')}"]`);
      if (label) {
        labelText = (label.innerText || label.textContent || '').replace(/\s+/g, ' ').trim();
      }
    }
    if (!labelText) {
      const parentLabel = element.closest('label');
      if (parentLabel) {
        labelText = (parentLabel.innerText || parentLabel.textContent || '').replace(/\s+/g, ' ').trim();
      }
    }

    if (ariaLabel) add(`aria/${ariaLabel}`);
    if (labelText) add(`aria/${labelText}`);
    if (id) add(`#${id}`);
    if (name) add(`${tag || '*'}[name="${name.replace(/"/g, '\\"')}"]`);
    if (placeholder) add(`${tag || '*'}[placeholder="${placeholder.replace(/"/g, '\\"')}"]`);
    if ((tag === 'button' || tag === 'a' || role === 'button') && text) add(`text/${text}`);
    if (tag) add(tag);

    return {
      selectors: list.slice(0, 5).map((selector) => [selector]),
      value,
    };
  });
}

async function captureRecorderState(session) {
  let screenshotDataUrl = '';
  try {
    const screenshotBase64 = await session.page.screenshot({
      type: 'jpeg',
      quality: 70,
      encoding: 'base64',
      fullPage: false,
    });
    screenshotDataUrl = `data:image/jpeg;base64,${screenshotBase64}`;
  } catch (error) {
    console.error('UI Flows Beta: screenshot capture failed', serializeError(error));
  }

  return {
    active: true,
    currentUrl: session.page.url(),
    isRecording: session.isRecording,
    mode: session.mode || 'recording',
    steps: session.steps,
    viewport: session.viewport,
    screenshotDataUrl,
    preview: session.preview || null,
  };
}

function getPreviewStatusSummary(preview) {
  if (!preview) {
    return '';
  }
  if (preview.status === 'failed') {
    return preview.error || 'Preview failed.';
  }
  if (preview.status === 'completed') {
    return 'Preview completed.';
  }
  if (preview.currentStepIndex >= 0) {
    return `Running step ${preview.currentStepIndex + 1} of ${preview.totalSteps}.`;
  }
  return 'Preparing preview…';
}

function getPreviewStepSummary(step, index) {
  if (!step) return `${index + 1}. Unknown step`;
  switch (step.type) {
    case 'setViewport':
      return `${index + 1}. Viewport ${step.width}x${step.height}`;
    case 'navigate':
      return `${index + 1}. Navigate to ${step.url}`;
    case 'click': {
      const firstSelector = Array.isArray(step.selectors?.[0]) ? step.selectors[0][0] : step.selectors?.[0];
      return `${index + 1}. Click ${firstSelector || 'element'}`;
    }
    case 'change': {
      const firstSelector = Array.isArray(step.selectors?.[0]) ? step.selectors[0][0] : step.selectors?.[0];
      return `${index + 1}. Change ${firstSelector || 'field'} to ${JSON.stringify(step.value ?? '')}`;
    }
    case 'assertElement':
      return `${index + 1}. Validate ${step.match || 'value'} ${JSON.stringify(step.value ?? '')}`;
    case 'waitForElement':
      return `${index + 1}. Wait for ${step.match || 'value'} ${JSON.stringify(step.value ?? '')}${step.timeoutMs ? ` (${step.timeoutMs}ms)` : ''}`;
    case 'scrollToElement':
      return `${index + 1}. Scroll to ${step.match || 'value'} ${JSON.stringify(step.value ?? '')}${step.block ? ` (${step.block})` : ''}`;
    case 'scrollPage':
      return `${index + 1}. Scroll ${step.deltaY < 0 ? 'up' : 'down'} ${Math.abs(step.deltaY || 0)}px`;
    case 'clickElement':
      return `${index + 1}. Click on ${step.match || 'value'} ${JSON.stringify(step.value ?? '')}`;
    case 'pressKey': {
      const keyLabel = step.modifiers?.includes('Shift') && step.key === 'Tab'
        ? 'Shift+Tab'
        : (step.key || 'key');
      return `${index + 1}. Press ${keyLabel}`;
    }
    case 'clickImage':
      return `${index + 1}. Click image ${JSON.stringify(step.description || `template ${step.templateId}`)}`;
    default:
      return `${index + 1}. ${step.type}`;
  }
}

function createPreviewState(steps) {
  return {
    active: true,
    running: true,
    status: 'starting',
    currentStepIndex: -1,
    currentStepSummary: '',
    totalSteps: Array.isArray(steps) ? steps.length : 0,
    error: '',
  };
}

function isPreviewNavigationRace(error) {
  const message = String(error?.message || error || '');
  return (
    message.includes('Execution context was destroyed') ||
    message.includes('Cannot find context with specified id') ||
    message.includes('Navigating frame was detached')
  );
}

function firstPreviewUrl(steps) {
  const navigateStep = Array.isArray(steps)
    ? steps.find((step) => step && step.type === 'navigate' && isHttpUrl(step.url))
    : null;
  return navigateStep ? navigateStep.url : '';
}

async function runPreviewStep(session, step) {
  switch (step?.type) {
    case 'setViewport': {
      const viewport = {
        width: Number(step.width) || DEFAULT_VIEWPORT.width,
        height: Number(step.height) || DEFAULT_VIEWPORT.height,
        deviceScaleFactor: Number(step.deviceScaleFactor) || 1,
        isMobile: !!step.isMobile,
        hasTouch: !!step.hasTouch,
        isLandscape: step.isLandscape !== false,
      };
      session.viewport = viewport;
      await session.page.setViewport(viewport);
      break;
    }
    case 'navigate': {
      const targetUrl = normalizeUrl(step.url);
      if (!targetUrl) {
        throw new Error('Preview navigate step is missing a valid URL.');
      }
      await setGeolocationForUrl(session.browserContext, session.page, targetUrl);
      await session.page.goto(targetUrl, { waitUntil: 'load', timeout: 30000 });
      await settlePage(session.page);
      break;
    }
    case 'click': {
      const selector = await waitForRecordedSelector(session.page, step.selectors);
      const handle = await session.page.waitForSelector(selector, { visible: true, timeout: PREVIEW_STEP_TIMEOUT_MS });
      if (!handle) {
        throw new Error('Preview could not resolve a recorded click target.');
      }
      const box = await handle.boundingBox();
      if (!box) {
        throw new Error('Preview click target is not visible.');
      }
      const offsetX = Number.isFinite(step.offsetX) ? step.offsetX : Math.round(box.width / 2);
      const offsetY = Number.isFinite(step.offsetY) ? step.offsetY : Math.round(box.height / 2);
      const clickX = Math.round(box.x + Math.min(Math.max(offsetX, 1), Math.max(1, box.width - 1)));
      const clickY = Math.round(box.y + Math.min(Math.max(offsetY, 1), Math.max(1, box.height - 1)));
      await session.page.mouse.click(clickX, clickY);
      await settlePage(session.page);
      break;
    }
    case 'change': {
      await applyRecordedChange(session.page, step.selectors, step.value, PREVIEW_STEP_TIMEOUT_MS);
      await settlePage(session.page);
      break;
    }
    case 'pressKey':
      await pressStepKey(session.page, step.key, step.modifiers);
      await settlePage(session.page);
      break;
    case 'assertElement': {
      const result = await validatePageElement(session.page, step.match, step.value);
      if (!result.ok) {
        throw new Error(result.message || 'Preview validation failed.');
      }
      break;
    }
    case 'waitForElement':
      await waitForPageElement(session.page, step.match, step.value, step.timeoutMs || PREVIEW_STEP_TIMEOUT_MS);
      await settlePage(session.page);
      break;
    case 'scrollToElement': {
      const result = await scrollToPageElement(session.page, step.match, step.value, step.block);
      if (!result.ok) {
        throw new Error(result.message || 'Preview scroll-to failed.');
      }
      await settlePage(session.page);
      break;
    }
    case 'scrollPage':
      await session.page.evaluate((scrollDeltaY) => {
        window.scrollBy(0, scrollDeltaY);
      }, Number(step.deltaY) || 0);
      await settlePage(session.page);
      break;
    case 'clickElement': {
      await waitForPageElement(session.page, step.match, step.value, PREVIEW_STEP_TIMEOUT_MS);
      const target = await clickPageElement(session.page, step.match, step.value);
      if (!target.ok) {
        throw new Error(target.message || 'Preview click-on failed.');
      }
      await settlePage(session.page);
      break;
    }
    case 'clickImage': {
      await clickImageTemplate(session.page, step, 'preview-click-image');
      break;
    }
    default:
      break;
  }
}

async function runPreviewStepWithRetry(session, step) {
  try {
    await runPreviewStep(session, step);
  } catch (error) {
    if (!isPreviewNavigationRace(error)) {
      throw error;
    }
    await settlePage(session.page);
    await delay(400);
    await runPreviewStep(session, step);
  }
}

async function executePreviewSession(userId) {
  const session = recorderSessions.get(userId);
  if (!session || session.mode !== 'preview' || !session.preview) {
    return;
  }

  try {
    session.preview.status = 'running';

    for (let index = 0; index < session.steps.length; index += 1) {
      const activeSession = recorderSessions.get(userId);
      if (!activeSession || activeSession !== session || activeSession.mode !== 'preview') {
        return;
      }

      const step = session.steps[index];
      session.preview.currentStepIndex = index;
      session.preview.currentStepSummary = getPreviewStepSummary(step, index);
      await runPreviewStepWithRetry(session, step);
      await delay(300);
    }

    session.preview.running = false;
    session.preview.status = 'completed';
    session.preview.currentStepSummary = getPreviewStatusSummary(session.preview);
  } catch (error) {
    session.preview.running = false;
    session.preview.status = 'failed';
    session.preview.error = error.message || 'Preview failed.';
    console.error('UI Flows Beta: preview execution failed', serializeError(error));
  }
}

async function appendNavigateStepIfChanged(session, previousUrl) {
  const nextUrl = session.page.url();
  if (!session.isRecording) {
    return nextUrl;
  }
  if (nextUrl && nextUrl !== previousUrl) {
    session.steps.push({
      type: 'navigate',
      url: nextUrl,
      assertedEvents: [{ type: 'navigation', url: nextUrl }],
    });
  }
  return nextUrl;
}

function getInteractiveRecorderSession(userId) {
  const session = recorderSessions.get(userId);
  if (!session) {
    return { error: 'No active recorder session', status: 404 };
  }
  if (session.mode === 'preview') {
    return { error: 'Preview is running. Return to save before editing the flow.', status: 409 };
  }
  return { session };
}

router.get('/image-templates', (req, res) => {
  const search = String(req.query?.search || '').trim();
  const limit = Math.max(1, Math.min(Number(req.query?.limit) || 100, 500));
  try {
    const templates = searchImageTemplates(search, limit).map((template) => ({
      ...template,
      imageUrl: getTemplatePublicUrl(template.id),
    }));
    res.json({ success: true, data: templates });
  } catch (error) {
    console.error('UI Flows Beta: failed to list image templates', serializeError(error));
    res.status(500).json({ error: 'Unable to list image templates.' });
  }
});

router.get('/image-templates/:id', (req, res) => {
  try {
    const template = getImageTemplateById(Number(req.params.id));
    if (!template) {
      return res.status(404).json({ error: 'Image template not found.' });
    }
    res.json({ success: true, data: { ...template, imageUrl: getTemplatePublicUrl(template.id) } });
  } catch (error) {
    console.error('UI Flows Beta: failed to load image template', serializeError(error));
    res.status(500).json({ error: 'Unable to load image template.' });
  }
});

router.get('/image-templates/:id/image', (req, res) => {
  try {
    const template = getImageTemplateById(Number(req.params.id));
    if (!template) {
      return res.status(404).json({ error: 'Image template not found.' });
    }
    res.sendFile(path.resolve(template.imagePath));
  } catch (error) {
    console.error('UI Flows Beta: failed to serve image template asset', serializeError(error));
    res.status(500).json({ error: 'Unable to serve image template asset.' });
  }
});

router.get('/image-templates/temp/:tempId/image', (req, res) => {
  const session = recorderSessions.get(req.session.userId);
  const tempTemplate = getSessionTempTemplate(session, req.params.tempId);
  if (!tempTemplate) {
    return res.status(404).json({ error: 'Temporary image template not found.' });
  }
  res.sendFile(path.resolve(tempTemplate.filePath));
});

router.post('/image-templates/capture', async (req, res) => {
  const lookup = getInteractiveRecorderSession(req.session.userId);
  if (lookup.error) {
    return res.status(lookup.status).json({ error: lookup.error });
  }
  const { session } = lookup;

  const box = sanitizeCaptureBox(req.body);
  if (!box.width || !box.height) {
    return res.status(400).json({ error: 'Capture width and height are required.' });
  }

  try {
    const viewport = session.viewport || DEFAULT_VIEWPORT;
    const maxWidth = Math.max(1, Number(viewport.width) || DEFAULT_VIEWPORT.width);
    const maxHeight = Math.max(1, Number(viewport.height) || DEFAULT_VIEWPORT.height);
    const clipX = Math.min(box.x, maxWidth - 1);
    const clipY = Math.min(box.y, maxHeight - 1);
    const clip = {
      x: clipX,
      y: clipY,
      width: Math.max(1, Math.min(box.width, maxWidth - clipX)),
      height: Math.max(1, Math.min(box.height, maxHeight - clipY)),
    };
    const tempId = crypto.randomUUID();
    const filePath = buildTempTemplatePath(req.session.userId, tempId);
    await session.page.screenshot({ path: filePath, type: 'png', clip });
    const tempTemplate = {
      id: tempId,
      filePath,
      width: clip.width,
      height: clip.height,
      clickOffsetX: Math.max(0, Math.min(Math.round(Number(req.body?.clickOffsetX) || Math.round(clip.width / 2)), clip.width)),
      clickOffsetY: Math.max(0, Math.min(Math.round(Number(req.body?.clickOffsetY) || Math.round(clip.height / 2)), clip.height)),
      sourceUrl: session.page.url(),
      createdDate: Date.now(),
    };
    if (!session.tempTemplates) {
      session.tempTemplates = new Map();
    }
    session.tempTemplates.set(tempId, tempTemplate);
    res.json({
      success: true,
      data: {
        id: tempTemplate.id,
        width: tempTemplate.width,
        height: tempTemplate.height,
        clickOffsetX: tempTemplate.clickOffsetX,
        clickOffsetY: tempTemplate.clickOffsetY,
        sourceUrl: tempTemplate.sourceUrl,
        imageUrl: getTempTemplatePublicUrl(tempTemplate.id),
      },
    });
  } catch (error) {
    console.error('UI Flows Beta: failed to capture image template', serializeError(error));
    res.status(500).json({ error: `Unable to capture image template: ${error.message}` });
  }
});

router.post('/image-templates', async (req, res) => {
  const session = recorderSessions.get(req.session.userId);
  const tempId = String(req.body?.tempId || '').trim();
  const description = String(req.body?.description || '').trim();
  const tempTemplate = getSessionTempTemplate(session, tempId);
  if (!tempTemplate) {
    return res.status(404).json({ error: 'Temporary image template not found.' });
  }
  if (!description) {
    return res.status(400).json({ error: 'Description is required.' });
  }

  try {
    const placeholderPath = buildPermanentTemplateRelativePath(`pending-${tempTemplate.id}`);
    const created = createImageTemplate({
      description,
      imagePath: placeholderPath,
      width: tempTemplate.width,
      height: tempTemplate.height,
      clickOffsetX: Math.max(0, Math.min(Math.round(Number(req.body?.clickOffsetX) || tempTemplate.clickOffsetX), tempTemplate.width)),
      clickOffsetY: Math.max(0, Math.min(Math.round(Number(req.body?.clickOffsetY) || tempTemplate.clickOffsetY), tempTemplate.height)),
      sourceUrl: tempTemplate.sourceUrl,
      userId: req.session.userId,
    });
    const finalRelativePath = buildPermanentTemplateRelativePath(created.id);
    const finalAbsolutePath = path.join(TEMPLATE_DIR, `${created.id}.png`);
    fs.copyFileSync(tempTemplate.filePath, finalAbsolutePath);
    db.prepare(`
      UPDATE ui_image_templates
      SET image_path = ?, modified_date = ?, modified_by = ?
      WHERE id = ?
    `).run(finalRelativePath, Math.floor(Date.now() / 1000), req.session.userId, created.id);
    session.tempTemplates.delete(tempId);
    res.json({
      success: true,
      data: {
        ...getImageTemplateById(created.id),
        imageUrl: getTemplatePublicUrl(created.id),
      },
    });
  } catch (error) {
    console.error('UI Flows Beta: failed to save image template', serializeError(error));
    res.status(500).json({ error: `Unable to save image template: ${error.message}` });
  }
});

router.put('/image-templates/:id', (req, res) => {
  const templateId = Number(req.params.id);
  const description = String(req.body?.description || '').trim();
  if (!templateId) {
    return res.status(400).json({ error: 'A valid image template id is required.' });
  }
  if (!description) {
    return res.status(400).json({ error: 'Description is required.' });
  }

  try {
    const existing = getImageTemplateById(templateId);
    if (!existing) {
      return res.status(404).json({ error: 'Image template not found.' });
    }
    const updated = updateImageTemplateDescription(templateId, description, req.session.userId);
    res.json({
      success: true,
      data: {
        ...updated,
        imageUrl: getTemplatePublicUrl(updated.id),
      },
    });
  } catch (error) {
    console.error('UI Flows Beta: failed to update image template', serializeError(error));
    res.status(500).json({ error: 'Unable to update image template.' });
  }
});

router.delete('/image-templates/:id', (req, res) => {
  const templateId = Number(req.params.id);
  if (!templateId) {
    return res.status(400).json({ error: 'A valid image template id is required.' });
  }

  try {
    const existing = getImageTemplateById(templateId);
    if (!existing) {
      return res.status(404).json({ error: 'Image template not found.' });
    }
    deactivateImageTemplate(templateId, req.session.userId);
    res.json({ success: true });
  } catch (error) {
    console.error('UI Flows Beta: failed to delete image template', serializeError(error));
    res.status(500).json({ error: 'Unable to delete image template.' });
  }
});

router.get('/session', async (req, res) => {
  const session = recorderSessions.get(req.session.userId);
  if (!session) {
    return res.json({ active: false });
  }

  try {
    res.json(await captureRecorderState(session));
  } catch (error) {
    console.error('UI Flows Beta: failed to capture session state', serializeError(error));
    res.status(500).json({ error: 'Failed to capture recorder session' });
  }
});

router.post('/session', async (req, res) => {
  const targetUrl = normalizeUrl(req.body && req.body.url);
  if (!targetUrl) {
    return res.status(400).json({ error: 'A valid URL is required' });
  }

  await closeRecorderSession(req.session.userId);

  try {
    const browser = await puppeteer.launch({
      headless: 'shell',
      defaultViewport: null,
      ignoreHTTPSErrors: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
      ],
    });

    const page = await browser.newPage();
    const browserContext = browser.defaultBrowserContext();
    await page.setViewport(DEFAULT_VIEWPORT);
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) {
        void setGeolocationForUrl(browserContext, page, frame.url());
      }
    });
    await setGeolocationForUrl(browserContext, page, targetUrl);
    await page.goto(targetUrl, { waitUntil: 'load', timeout: 30000 });

    const session = {
      browser,
      browserContext,
      page,
      viewport: { ...DEFAULT_VIEWPORT },
      mode: 'recording',
      isRecording: false,
      steps: [],
      activeSelectors: null,
      preview: null,
      tempTemplates: new Map(),
    };

    recorderSessions.set(req.session.userId, session);
    res.json(await captureRecorderState(session));
  } catch (error) {
    console.error('UI Flows Beta: failed to start session', serializeError(error));
    await closeRecorderSession(req.session.userId);
    res.status(500).json({ error: `Failed to open page: ${error.message}` });
  }
});

router.delete('/session', async (req, res) => {
  await closeRecorderSession(req.session.userId);
  res.json({ success: true });
});

router.post('/preview', async (req, res) => {
  const title = String(req.body?.title || '').trim() || 'ui_flow_beta_preview';
  const steps = Array.isArray(req.body?.steps) ? req.body.steps : [];
  if (steps.length === 0) {
    return res.status(400).json({ error: 'Record at least one step before previewing.' });
  }

  try {
    await closeRecorderSession(req.session.userId);

    const browser = await puppeteer.launch({
      headless: 'shell',
      defaultViewport: null,
      ignoreHTTPSErrors: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
      ],
    });

    const page = await browser.newPage();
    const browserContext = browser.defaultBrowserContext();
    const dbPath = defaultDbPath();
    const substitutedSteps = substituteMacrosInObject(JSON.parse(JSON.stringify(steps)), dbPath, new Map());
    const initialViewportStep = steps.find((step) => step && step.type === 'setViewport');
    const previewViewport = initialViewportStep
      ? {
          width: Number(initialViewportStep.width) || DEFAULT_VIEWPORT.width,
          height: Number(initialViewportStep.height) || DEFAULT_VIEWPORT.height,
          deviceScaleFactor: Number(initialViewportStep.deviceScaleFactor) || 1,
          isMobile: !!initialViewportStep.isMobile,
          hasTouch: !!initialViewportStep.hasTouch,
          isLandscape: initialViewportStep.isLandscape !== false,
        }
      : { ...DEFAULT_VIEWPORT };

    await page.setViewport(previewViewport);
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) {
        void setGeolocationForUrl(browserContext, page, frame.url());
      }
    });

    const initialUrl = firstPreviewUrl(steps);
    if (initialUrl) {
      await setGeolocationForUrl(browserContext, page, initialUrl);
    }

    const session = {
      browser,
      browserContext,
      page,
      viewport: previewViewport,
      mode: 'preview',
      isRecording: false,
      steps: substitutedSteps,
      activeSelectors: null,
      preview: createPreviewState(steps),
      tempTemplates: new Map(),
    };

    recorderSessions.set(req.session.userId, session);
    void executePreviewSession(req.session.userId);

    res.json(await captureRecorderState(session));
  } catch (error) {
    console.error('UI Flows Beta: failed to start preview', serializeError(error));
    await closeRecorderSession(req.session.userId);
    res.status(500).json({ error: `Unable to start preview: ${error.message}` });
  }
});

router.post('/recording/start', async (req, res) => {
  const lookup = getInteractiveRecorderSession(req.session.userId);
  if (lookup.error) {
    return res.status(lookup.status).json({ error: lookup.error });
  }
  const { session } = lookup;

  session.steps = [
    {
      type: 'setViewport',
      ...session.viewport,
    },
    {
      type: 'navigate',
      url: session.page.url(),
      assertedEvents: [{ type: 'navigation', url: session.page.url() }],
    },
  ];
  session.isRecording = true;
  session.activeSelectors = null;

  res.json(await captureRecorderState(session));
});

router.post('/recording/stop', async (req, res) => {
  const lookup = getInteractiveRecorderSession(req.session.userId);
  if (lookup.error) {
    return res.status(lookup.status).json({ error: lookup.error });
  }
  const { session } = lookup;

  session.isRecording = false;
  res.json(await captureRecorderState(session));
});

router.post('/actions/click', async (req, res) => {
  const lookup = getInteractiveRecorderSession(req.session.userId);
  if (lookup.error) {
    return res.status(lookup.status).json({ error: lookup.error });
  }
  const { session } = lookup;

  const x = Number(req.body && req.body.x);
  const y = Number(req.body && req.body.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return res.status(400).json({ error: 'Click coordinates are required' });
  }

  try {
    const previousUrl = session.page.url();
    const elementInfo = await getElementInfoAtPoint(session.page, x, y);
    await session.page.mouse.click(x, y);
    await settlePage(session.page);

    if (session.isRecording && elementInfo && Array.isArray(elementInfo.selectors) && elementInfo.selectors.length > 0) {
      session.steps.push({
        type: 'click',
        target: 'main',
        selectors: elementInfo.selectors,
        offsetX: elementInfo.offsetX,
        offsetY: elementInfo.offsetY,
      });
    }

    const activeInfo = await getActiveElementInfo(session.page);
    session.activeSelectors = activeInfo && activeInfo.selectors && activeInfo.selectors.length > 0
      ? activeInfo.selectors
      : elementInfo && elementInfo.selectors;

    await appendNavigateStepIfChanged(session, previousUrl);
    res.json(await captureRecorderState(session));
  } catch (error) {
    console.error('UI Flows Beta: click failed', serializeError(error));
    res.status(500).json({ error: `Click failed: ${error.message}` });
  }
});

router.post('/actions/type', async (req, res) => {
  const lookup = getInteractiveRecorderSession(req.session.userId);
  if (lookup.error) {
    return res.status(lookup.status).json({ error: lookup.error });
  }
  const { session } = lookup;

  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  const clearFirst = !!req.body?.clearFirst;
  if (!text && !clearFirst) {
    return res.status(400).json({ error: 'Text is required' });
  }

  try {
    const previousUrl = session.page.url();
    const macroCache = new Map();
    const segments = parseTypedActionSegments(text);
    const textSegments = segments.filter((segment) => segment.type === 'text' && segment.rawText);
    const hadActiveField = await session.page.evaluate((shouldClear) => {
      const element = document.activeElement;
      if (!element || element === document.body) return false;
      if (typeof element.focus === 'function') element.focus();
      if (shouldClear && 'value' in element) {
        element.value = '';
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return true;
    }, clearFirst);

    if (!hadActiveField) {
      return res.status(400).json({ error: 'Click into a field before typing.' });
    }

    if (clearFirst && textSegments.length === 0 && session.isRecording) {
      const clearedInfo = await getActiveElementInfo(session.page);
      if (clearedInfo && clearedInfo.selectors && clearedInfo.selectors.length > 0) {
        session.steps.push({
          type: 'change',
          value: '',
          selectors: clearedInfo.selectors,
          target: 'main',
        });
      }
    }

    let shouldClearNextTextSegment = clearFirst;
    for (const segment of segments) {
      if (segment.type === 'text') {
        const resolvedSegmentText = substituteMacrosInString(segment.rawText, defaultDbPath(), macroCache);
        if (resolvedSegmentText) {
          await session.page.keyboard.type(resolvedSegmentText, { delay: 20 });
        }
        await settlePage(session.page);

        const activeInfo = await getActiveElementInfo(session.page);
        if (activeInfo && activeInfo.selectors && activeInfo.selectors.length > 0) {
          session.activeSelectors = activeInfo.selectors;
          if (session.isRecording) {
            session.steps.push({
              type: 'change',
              value: buildRecordedTypedValue(
                activeInfo.value,
                segment.rawText,
                resolvedSegmentText,
                shouldClearNextTextSegment
              ),
              selectors: activeInfo.selectors,
              target: 'main',
            });
          }
        }
        shouldClearNextTextSegment = false;
      } else if (segment.type === 'key' && segment.key) {
        await pressStepKey(session.page, segment.key, segment.modifiers);
        await settlePage(session.page);
        if (session.isRecording) {
          session.steps.push({
            type: 'pressKey',
            key: segment.key,
            modifiers: Array.isArray(segment.modifiers) ? segment.modifiers : [],
          });
        }
      }
    }

    const activeInfo = await getActiveElementInfo(session.page);
    if (activeInfo && activeInfo.selectors && activeInfo.selectors.length > 0) {
      session.activeSelectors = activeInfo.selectors;
    }

    await appendNavigateStepIfChanged(session, previousUrl);
    res.json(await captureRecorderState(session));
  } catch (error) {
    console.error('UI Flows Beta: typing failed', serializeError(error));
    res.status(500).json({ error: `Typing failed: ${error.message}` });
  }
});

router.post('/actions/validate', async (req, res) => {
  const lookup = getInteractiveRecorderSession(req.session.userId);
  if (lookup.error) {
    return res.status(lookup.status).json({ error: lookup.error });
  }
  const { session } = lookup;

  const match = ['text', 'id', 'class'].includes(req.body?.match) ? req.body.match : 'text';
  const value = typeof req.body?.value === 'string' ? req.body.value.trim() : '';
  if (!value) {
    return res.status(400).json({ error: 'Validation value is required' });
  }

  try {
    const result = await validatePageElement(session.page, match, value);
    if (!result.ok) {
      return res.status(400).json({ error: result.message || 'Validation failed' });
    }

    if (session.isRecording) {
      session.steps.push({
        type: 'assertElement',
        match,
        value,
      });
    }

    res.json(await captureRecorderState(session));
  } catch (error) {
    console.error('UI Flows Beta: validation failed', serializeError(error));
    res.status(500).json({ error: `Validation failed: ${error.message}` });
  }
});

router.post('/actions/wait-for', async (req, res) => {
  const lookup = getInteractiveRecorderSession(req.session.userId);
  if (lookup.error) {
    return res.status(lookup.status).json({ error: lookup.error });
  }
  const { session } = lookup;

  const match = ['text', 'id', 'class'].includes(req.body?.match) ? req.body.match : 'text';
  const value = typeof req.body?.value === 'string' ? req.body.value.trim() : '';
  const timeoutMs = Math.max(0, Number(req.body?.timeoutMs) || 10000);
  if (!value) {
    return res.status(400).json({ error: 'Wait value is required' });
  }

  try {
    await waitForPageElement(session.page, match, value, timeoutMs);
    await settlePage(session.page);

    if (session.isRecording) {
      session.steps.push({
        type: 'waitForElement',
        match,
        value,
        timeoutMs,
      });
    }

    res.json(await captureRecorderState(session));
  } catch (error) {
    console.error('UI Flows Beta: wait-for failed', serializeError(error));
    res.status(500).json({ error: `Wait failed: ${error.message}` });
  }
});

router.post('/actions/scroll-to', async (req, res) => {
  const lookup = getInteractiveRecorderSession(req.session.userId);
  if (lookup.error) {
    return res.status(lookup.status).json({ error: lookup.error });
  }
  const { session } = lookup;

  const match = ['text', 'id', 'class'].includes(req.body?.match) ? req.body.match : 'text';
  const value = typeof req.body?.value === 'string' ? req.body.value.trim() : '';
  const block = ['start', 'center', 'end'].includes(req.body?.block) ? req.body.block : 'center';
  if (!value) {
    return res.status(400).json({ error: 'Scroll target is required' });
  }

  try {
    const result = await scrollToPageElement(session.page, match, value, block);
    if (!result.ok) {
      return res.status(400).json({ error: result.message || 'Scroll failed' });
    }
    await settlePage(session.page);

    if (session.isRecording) {
      session.steps.push({
        type: 'scrollToElement',
        match,
        value,
        block,
      });
    }

    res.json(await captureRecorderState(session));
  } catch (error) {
    console.error('UI Flows Beta: scroll-to failed', serializeError(error));
    res.status(500).json({ error: `Scroll failed: ${error.message}` });
  }
});

router.post('/actions/scroll', async (req, res) => {
  const lookup = getInteractiveRecorderSession(req.session.userId);
  if (lookup.error) {
    return res.status(lookup.status).json({ error: lookup.error });
  }
  const { session } = lookup;

  const direction = req.body?.direction === 'up' ? 'up' : 'down';
  const pixels = Math.max(1, Number(req.body?.pixels) || 300);
  const deltaY = direction === 'up' ? -pixels : pixels;

  try {
    await session.page.evaluate((scrollDeltaY) => {
      window.scrollBy(0, scrollDeltaY);
    }, deltaY);
    await settlePage(session.page);

    if (session.isRecording) {
      session.steps.push({
        type: 'scrollPage',
        deltaY,
      });
    }

    res.json(await captureRecorderState(session));
  } catch (error) {
    console.error('UI Flows Beta: scroll failed', serializeError(error));
    res.status(500).json({ error: `Scroll failed: ${error.message}` });
  }
});

router.post('/actions/click-on', async (req, res) => {
  const lookup = getInteractiveRecorderSession(req.session.userId);
  if (lookup.error) {
    return res.status(lookup.status).json({ error: lookup.error });
  }
  const { session } = lookup;

  const match = ['text', 'id', 'class'].includes(req.body?.match) ? req.body.match : 'text';
  const value = typeof req.body?.value === 'string' ? req.body.value.trim() : '';
  if (!value) {
    return res.status(400).json({ error: 'Click target is required' });
  }

  try {
    const previousUrl = session.page.url();
    const target = await clickPageElement(session.page, match, value);
    if (!target.ok) {
      return res.status(400).json({ error: target.message || 'Click failed' });
    }
    await settlePage(session.page);

    if (session.isRecording) {
      session.steps.push({
        type: 'clickElement',
        match,
        value,
      });
    }

    const activeInfo = await getActiveElementInfo(session.page);
    session.activeSelectors = activeInfo && activeInfo.selectors && activeInfo.selectors.length > 0
      ? activeInfo.selectors
      : null;

    await appendNavigateStepIfChanged(session, previousUrl);
    res.json(await captureRecorderState(session));
  } catch (error) {
    console.error('UI Flows Beta: click-on failed', serializeError(error));
    res.status(500).json({ error: `Click failed: ${error.message}` });
  }
});

router.post('/actions/click-image', async (req, res) => {
  const lookup = getInteractiveRecorderSession(req.session.userId);
  if (lookup.error) {
    return res.status(lookup.status).json({ error: lookup.error });
  }
  const { session } = lookup;

  const templateId = Number(req.body?.templateId);
  if (!templateId) {
    return res.status(400).json({ error: 'Image template id is required' });
  }

  try {
    const previousUrl = session.page.url();
    const result = await clickImageTemplate(
      session.page,
      { templateId, threshold: req.body?.threshold },
      `recorder-click-image-${req.session.userId}`
    );

    if (!result?.ok) {
      return res.status(400).json({ error: 'Image click failed' });
    }

    if (session.isRecording) {
      session.steps.push({
        type: 'clickImage',
        templateId,
        description: result.description || '',
      });
    }

    const activeInfo = await getActiveElementInfo(session.page);
    session.activeSelectors = activeInfo && activeInfo.selectors && activeInfo.selectors.length > 0
      ? activeInfo.selectors
      : null;

    await appendNavigateStepIfChanged(session, previousUrl);
    res.json(await captureRecorderState(session));
  } catch (error) {
    console.error('UI Flows Beta: click-image failed', serializeError(error));
    res.status(500).json({ error: `Image click failed: ${error.message}` });
  }
});

module.exports = {
  router,
  closeRecorderSession,
  closeAllRecorderSessions: async () => {
    const userIds = Array.from(recorderSessions.keys());
    for (const userId of userIds) {
      await closeRecorderSession(userId);
    }
  },
};
