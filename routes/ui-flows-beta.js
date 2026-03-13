const express = require('express');
const path = require('path');
const puppeteer = require('../scripts/node_modules/puppeteer');
const { requireAuth, requireAdmin } = require('./access-control');

const router = express.Router();

router.use(requireAuth);
router.use(requireAdmin);

const recorderSessions = new Map();
const DEFAULT_VIEWPORT = {
  width: 1440,
  height: 900,
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
  isLandscape: true,
};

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
    steps: session.steps,
    viewport: session.viewport,
    screenshotDataUrl,
  };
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

async function validatePageElement(page, match, value) {
  return page.evaluate(({ validationMatch, validationValue }) => {
    const normalizedValue = String(validationValue || '').trim();
    if (!normalizedValue) {
      return { ok: false, message: 'Validation value is required.' };
    }

    if (validationMatch === 'id') {
      const found = document.getElementById(normalizedValue);
      return found
        ? { ok: true, message: `Found id "${normalizedValue}".` }
        : { ok: false, message: `Could not find id "${normalizedValue}".` };
    }

    if (validationMatch === 'class') {
      const found = document.getElementsByClassName(normalizedValue);
      return found.length > 0
        ? { ok: true, message: `Found class "${normalizedValue}".` }
        : { ok: false, message: `Could not find class "${normalizedValue}".` };
    }

    const bodyText = (document.body?.innerText || '').replace(/\s+/g, ' ');
    return bodyText.includes(normalizedValue)
      ? { ok: true, message: `Found text "${normalizedValue}".` }
      : { ok: false, message: `Could not find text "${normalizedValue}".` };
  }, { validationMatch: match, validationValue: value });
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
    await page.setViewport(DEFAULT_VIEWPORT);
    await page.goto(targetUrl, { waitUntil: 'load', timeout: 30000 });

    const session = {
      browser,
      page,
      viewport: { ...DEFAULT_VIEWPORT },
      isRecording: false,
      steps: [],
      activeSelectors: null,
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

router.post('/recording/start', async (req, res) => {
  const session = recorderSessions.get(req.session.userId);
  if (!session) {
    return res.status(404).json({ error: 'No active recorder session' });
  }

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
  const session = recorderSessions.get(req.session.userId);
  if (!session) {
    return res.status(404).json({ error: 'No active recorder session' });
  }

  session.isRecording = false;
  res.json(await captureRecorderState(session));
});

router.post('/actions/click', async (req, res) => {
  const session = recorderSessions.get(req.session.userId);
  if (!session) {
    return res.status(404).json({ error: 'No active recorder session' });
  }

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
  const session = recorderSessions.get(req.session.userId);
  if (!session) {
    return res.status(404).json({ error: 'No active recorder session' });
  }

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
  const session = recorderSessions.get(req.session.userId);
  if (!session) {
    return res.status(404).json({ error: 'No active recorder session' });
  }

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
