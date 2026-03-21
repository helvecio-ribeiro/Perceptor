const express = require('express');
const puppeteer = require('../scripts/node_modules/puppeteer');
const { requireAuth, requireAdmin } = require('./access-control');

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

async function waitForRecordedSelector(page, selectors, timeoutMs = PREVIEW_STEP_TIMEOUT_MS) {
  const selectorList = Array.isArray(selectors)
    ? selectors.map((entry) => Array.isArray(entry) ? entry[0] : entry).filter(Boolean)
    : [];

  if (selectorList.length === 0) {
    throw new Error('Recorded step has no selectors.');
  }

  let lastError = null;
  const perSelectorTimeout = Math.max(500, Math.floor(timeoutMs / selectorList.length));

  for (const selector of selectorList) {
    try {
      await page.waitForSelector(selector, { visible: true, timeout: perSelectorTimeout });
      return selector;
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error('Unable to resolve recorded selectors.');
}

async function applyRecordedChange(page, selectors, value, timeoutMs = PREVIEW_STEP_TIMEOUT_MS) {
  const selector = await waitForRecordedSelector(page, selectors, timeoutMs);
  const handle = await page.waitForSelector(selector, { visible: true, timeout: timeoutMs });
  if (!handle) {
    throw new Error('Preview could not resolve a recorded change target.');
  }

  const canAcceptValue = await handle.evaluate((element) => (
    !!element &&
    ('value' in element || element.isContentEditable)
  ));
  if (!canAcceptValue) {
    throw new Error('Preview resolved a non-editable change target.');
  }

  await handle.click({ clickCount: 3 });
  await page.keyboard.press('Backspace');
  if (value != null && String(value) !== '') {
    await page.keyboard.type(String(value), { delay: 20 });
  }
  await page.evaluate(() => {
    const element = document.activeElement;
    if (!element) return;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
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
      await session.page.mouse.click(target.x, target.y);
      await settlePage(session.page);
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

async function validatePageElement(page, match, value) {
  return page.evaluate(({ validationMatch, validationValue }) => {
    const normalizedValue = String(validationValue || '').trim();
    if (!normalizedValue) {
      return { ok: false, message: 'Validation value is required.' };
    }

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

    if (validationMatch === 'id') {
      const found = findMatchingElement(document, (element) => element.id === normalizedValue);
      return found
        ? { ok: true, message: `Found id "${normalizedValue}".` }
        : { ok: false, message: `Could not find id "${normalizedValue}".` };
    }

    if (validationMatch === 'class') {
      const found = findMatchingElement(document, (element) => element.classList.contains(normalizedValue));
      return found
        ? { ok: true, message: `Found class "${normalizedValue}".` }
        : { ok: false, message: `Could not find class "${normalizedValue}".` };
    }

    const found = findMatchingElement(document, (element) =>
      getElementValues(element).some((entry) => normalizeText(entry).includes(normalizedValue))
    );
    return found
      ? { ok: true, message: `Found text "${normalizedValue}".` }
      : { ok: false, message: `Could not find text "${normalizedValue}".` };
  }, { validationMatch: match, validationValue: value });
}

async function waitForPageElement(page, match, value, timeoutMs) {
  const normalizedTimeout = Math.max(0, Number(timeoutMs) || 10000);
  return page.waitForFunction(({ waitMatch, waitValue }) => {
    const normalizedValue = String(waitValue || '').trim();
    if (!normalizedValue) {
      return false;
    }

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

    if (waitMatch === 'id') {
      return !!findMatchingElement(document, (element) => element.id === normalizedValue);
    }

    if (waitMatch === 'class') {
      return !!findMatchingElement(document, (element) => element.classList.contains(normalizedValue));
    }

    return !!findMatchingElement(document, (element) =>
      getElementValues(element).some((entry) => normalizeText(entry).includes(normalizedValue))
    );
  }, { timeout: normalizedTimeout, polling: 200 }, { waitMatch: match, waitValue: value });
}

async function scrollToPageElement(page, match, value, block) {
  return page.evaluate(({ scrollMatch, scrollValue, scrollBlock }) => {
    const normalizedValue = String(scrollValue || '').trim();
    if (!normalizedValue) {
      return { ok: false, message: 'Scroll target is required.' };
    }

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
    if (scrollMatch === 'id') {
      element = findMatchingElement(document, (candidate) => candidate.id === normalizedValue);
    } else if (scrollMatch === 'class') {
      element = findMatchingElement(document, (candidate) => candidate.classList.contains(normalizedValue));
    } else {
      element = findMatchingElement(document, (candidate) =>
        getElementValues(candidate).some((entry) => normalizeText(entry).includes(normalizedValue))
      );
    }

    if (!element) {
      return { ok: false, message: `Could not find ${scrollMatch} "${normalizedValue}".` };
    }

    element.scrollIntoView({ behavior: 'auto', block: scrollBlock || 'center', inline: 'nearest' });
    return { ok: true };
  }, { scrollMatch: match, scrollValue: value, scrollBlock: block });
}

async function clickPageElement(page, match, value) {
  return page.evaluate(({ clickMatch, clickValue }) => {
    const normalizedValue = String(clickValue || '').trim();
    if (!normalizedValue) {
      return { ok: false, message: 'Click target is required.' };
    }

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
    if (clickMatch === 'id') {
      element = findMatchingElement(document, (candidate) => candidate.id === normalizedValue);
    } else if (clickMatch === 'class') {
      element = findMatchingElement(document, (candidate) => candidate.classList.contains(normalizedValue));
    } else {
      element = findMatchingElement(document, (candidate) =>
        getElementValues(candidate).some((entry) => normalizeText(entry).includes(normalizedValue))
      );
    }

    if (!element) {
      return { ok: false, message: `Could not find ${clickMatch} "${normalizedValue}".` };
    }

    const target = resolveClickTarget(element);
    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return { ok: false, message: `Resolved click target for ${clickMatch} "${normalizedValue}" is not visible.` };
    }

    return {
      ok: true,
      x: Math.round(rect.left + (rect.width / 2)),
      y: Math.round(rect.top + (rect.height / 2)),
      resolvedTag: target.tagName.toLowerCase(),
    };
  }, { clickMatch: match, clickValue: value });
}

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
      steps: JSON.parse(JSON.stringify(steps)),
      activeSelectors: null,
      preview: createPreviewState(steps),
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

    if (text) {
      await session.page.keyboard.type(text, { delay: 20 });
    }
    await settlePage(session.page);

    const activeInfo = await getActiveElementInfo(session.page);
    if (activeInfo && activeInfo.selectors && activeInfo.selectors.length > 0) {
      session.activeSelectors = activeInfo.selectors;
      if (session.isRecording) {
        session.steps.push({
          type: 'change',
          value: activeInfo.value,
          selectors: activeInfo.selectors,
          target: 'main',
        });
      }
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

    await session.page.mouse.click(target.x, target.y);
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
