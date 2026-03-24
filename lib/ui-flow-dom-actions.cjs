async function waitForRecordedSelector(page, selectors, timeoutMs = 10000) {
  const selectorList = [];
  for (const entry of selectors || []) {
    if (Array.isArray(entry)) {
      selectorList.push(...entry);
    } else if (typeof entry === 'string') {
      selectorList.push(entry);
    }
  }
  if (selectorList.length === 0) {
    throw new Error('No recorded selectors were provided.');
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
  throw lastError || new Error('No recorded selector matched.');
}

async function applyRecordedChange(page, selectors, value, timeoutMs = 10000) {
  const selector = await waitForRecordedSelector(page, selectors, timeoutMs);
  const handle = await page.waitForSelector(selector, { visible: true, timeout: timeoutMs });
  if (!handle) {
    throw new Error('Could not resolve a recorded change target.');
  }
  const canAcceptValue = await handle.evaluate((element) => (
    !!element &&
    ('value' in element || element.isContentEditable)
  ));
  if (!canAcceptValue) {
    throw new Error('Resolved a non-editable change target.');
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
  return selector;
}

async function pressStepKey(page, key, modifiers = []) {
  const activeModifiers = Array.isArray(modifiers) ? modifiers.filter(Boolean) : [];
  for (const modifier of activeModifiers) {
    await page.keyboard.down(modifier);
  }
  try {
    await page.keyboard.press(key);
  } finally {
    for (let index = activeModifiers.length - 1; index >= 0; index -= 1) {
      await page.keyboard.up(activeModifiers[index]);
    }
  }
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

    const isVisibleElement = (element) => {
      if (!element || !(element instanceof Element)) return false;
      const style = window.getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
        return false;
      }
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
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
        if (matcher(current) && isVisibleElement(current)) {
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

    const isVisibleElement = (element) => {
      if (!element || !(element instanceof Element)) return false;
      const style = window.getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
        return false;
      }
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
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
        if (matcher(current) && isVisibleElement(current)) {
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

async function resolveClickTargetMetadata(page, match, value) {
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

    const isVisibleElement = (element) => {
      if (!element || !(element instanceof Element)) return false;
      const style = window.getComputedStyle(element);
      if (style.pointerEvents === 'none' || style.visibility === 'hidden' || style.display === 'none') {
        return false;
      }
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const getMatchQuality = (element) => {
      if (!element) return 0;
      const normalizedElementValues = getElementValues(element).map((entry) => normalizeText(entry));
      if (normalizedElementValues.some((entry) => entry === normalizedValue)) {
        return 3;
      }
      if (normalizedElementValues.some((entry) => entry.startsWith(normalizedValue))) {
        return 2;
      }
      if (normalizedElementValues.some((entry) => entry.includes(normalizedValue))) {
        return 1;
      }
      return 0;
    };

    const isClickableElement = (element) => {
      if (!element || !(element instanceof Element)) return false;
      const tag = element.tagName.toLowerCase();
      const role = (element.getAttribute('role') || '').toLowerCase();
      const tabIndex = element.tabIndex;
      const style = window.getComputedStyle(element);

      if (!isVisibleElement(element)) {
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
        if (isVisibleElement(current)) {
          fallback = current;
        }
        if (isClickableElement(current)) {
          return current;
        }
        current = current.parentElement;
      }
      return fallback;
    };

    const getTargetPriority = (element) => {
      if (!element) return -1;
      const tag = element.tagName.toLowerCase();
      const role = (element.getAttribute('role') || '').toLowerCase();
      if (tag === 'button') return 6;
      if (tag === 'a') return 5;
      if (['input', 'select', 'textarea', 'label', 'summary'].includes(tag)) return 4;
      if (role && ['button', 'link', 'tab', 'menuitem', 'checkbox', 'radio', 'switch'].includes(role)) return 3;
      if (element.hasAttribute('onclick')) return 2;
      return 1;
    };

    const compareTargetCandidates = (left, right) => {
      if (!left) return 1;
      if (!right) return -1;
      if (left.matchQuality !== right.matchQuality) {
        return right.matchQuality - left.matchQuality;
      }
      if (left.targetPriority !== right.targetPriority) {
        return right.targetPriority - left.targetPriority;
      }
      if (left.distance !== right.distance) {
        return left.distance - right.distance;
      }
      if (left.area !== right.area) {
        return left.area - right.area;
      }
      return 0;
    };

    const findMatchingElement = (root, matcher) => {
      if (!root) return null;
      const queue = [];
      const matches = [];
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
          matches.push(current);
        }
        if (current.shadowRoot) {
          queue.push(...Array.from(current.shadowRoot.children));
        }
        queue.push(...Array.from(current.children));
      }

      const targetCandidates = matches
        .map((element) => {
          const target = resolveClickTarget(element);
          if (!target || !isVisibleElement(target)) {
            return null;
          }
          const matchRect = element.getBoundingClientRect();
          const targetRect = target.getBoundingClientRect();
          const elementCenterX = matchRect.left + (matchRect.width / 2);
          const elementCenterY = matchRect.top + (matchRect.height / 2);
          const targetCenterX = targetRect.left + (targetRect.width / 2);
          const targetCenterY = targetRect.top + (targetRect.height / 2);
          return {
            element,
            target,
            matchQuality: Math.max(getMatchQuality(element), getMatchQuality(target)),
            targetPriority: getTargetPriority(target),
            distance: Math.hypot(targetCenterX - elementCenterX, targetCenterY - elementCenterY),
            area: targetRect.width * targetRect.height,
          };
        })
        .filter(Boolean)
        .sort(compareTargetCandidates);

      if (targetCandidates.length > 0) {
        return targetCandidates[0].target;
      }

      const visibleDirectMatch = matches.find((element) => isVisibleElement(element));
      return visibleDirectMatch || matches[0] || null;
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
    if (!isVisibleElement(target) || !rect.width || !rect.height) {
      return { ok: false, message: `Resolved click target for ${clickMatch} "${normalizedValue}" is not visible.` };
    }

    target.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'center' });
    const finalRect = target.getBoundingClientRect();

    return {
      ok: true,
      x: Math.round(finalRect.left + (finalRect.width / 2)),
      y: Math.round(finalRect.top + (finalRect.height / 2)),
      resolvedTag: target.tagName.toLowerCase(),
    };
  }, { clickMatch: match, clickValue: value });
}

async function getResolvedClickHandle(page, match, value) {
  return page.evaluateHandle(({ clickMatch, clickValue }) => {
    const normalizedValue = String(clickValue || '').trim();
    if (!normalizedValue) {
      return null;
    }

    const getElementValues = (element) => [
      element.innerText || '',
      element.textContent || '',
      element.getAttribute?.('placeholder') || '',
      element.getAttribute?.('aria-label') || '',
      typeof element.value === 'string' ? element.value : '',
    ];

    const normalizeText = (text) => String(text || '').replace(/\s+/g, ' ').trim();

    const isVisibleElement = (element) => {
      if (!element || !(element instanceof Element)) return false;
      const style = window.getComputedStyle(element);
      if (style.pointerEvents === 'none' || style.visibility === 'hidden' || style.display === 'none') {
        return false;
      }
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const isClickableElement = (element) => {
      if (!element || !(element instanceof Element)) return false;
      const tag = element.tagName.toLowerCase();
      const role = (element.getAttribute('role') || '').toLowerCase();
      const tabIndex = element.tabIndex;
      const style = window.getComputedStyle(element);

      if (!isVisibleElement(element)) {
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
        if (isVisibleElement(current)) {
          fallback = current;
        }
        if (isClickableElement(current)) {
          return current;
        }
        current = current.parentElement;
      }
      return fallback;
    };

    const getMatchQuality = (element) => {
      if (!element) return 0;
      const normalizedElementValues = getElementValues(element).map((entry) => normalizeText(entry));
      if (normalizedElementValues.some((entry) => entry === normalizedValue)) {
        return 3;
      }
      if (normalizedElementValues.some((entry) => entry.startsWith(normalizedValue))) {
        return 2;
      }
      if (normalizedElementValues.some((entry) => entry.includes(normalizedValue))) {
        return 1;
      }
      return 0;
    };

    const getTargetPriority = (element) => {
      if (!element) return -1;
      const tag = element.tagName.toLowerCase();
      const role = (element.getAttribute('role') || '').toLowerCase();
      if (tag === 'button') return 6;
      if (tag === 'a') return 5;
      if (['input', 'select', 'textarea', 'label', 'summary'].includes(tag)) return 4;
      if (role && ['button', 'link', 'tab', 'menuitem', 'checkbox', 'radio', 'switch'].includes(role)) return 3;
      if (element.hasAttribute('onclick')) return 2;
      return 1;
    };

    const compareTargetCandidates = (left, right) => {
      if (!left) return 1;
      if (!right) return -1;
      if (left.matchQuality !== right.matchQuality) {
        return right.matchQuality - left.matchQuality;
      }
      if (left.targetPriority !== right.targetPriority) {
        return right.targetPriority - left.targetPriority;
      }
      if (left.distance !== right.distance) {
        return left.distance - right.distance;
      }
      if (left.area !== right.area) {
        return left.area - right.area;
      }
      return 0;
    };

    const findMatchingElement = (root, matcher) => {
      if (!root) return null;
      const queue = [];
      const matches = [];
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
          matches.push(current);
        }
        if (current.shadowRoot) {
          queue.push(...Array.from(current.shadowRoot.children));
        }
        queue.push(...Array.from(current.children));
      }

      const targetCandidates = matches
        .map((element) => {
          const target = resolveClickTarget(element);
          if (!target || !isVisibleElement(target)) {
            return null;
          }
          const matchRect = element.getBoundingClientRect();
          const targetRect = target.getBoundingClientRect();
          const elementCenterX = matchRect.left + (matchRect.width / 2);
          const elementCenterY = matchRect.top + (matchRect.height / 2);
          const targetCenterX = targetRect.left + (targetRect.width / 2);
          const targetCenterY = targetRect.top + (targetRect.height / 2);
          return {
            target,
            matchQuality: Math.max(getMatchQuality(element), getMatchQuality(target)),
            targetPriority: getTargetPriority(target),
            distance: Math.hypot(targetCenterX - elementCenterX, targetCenterY - elementCenterY),
            area: targetRect.width * targetRect.height,
          };
        })
        .filter(Boolean)
        .sort(compareTargetCandidates);

      if (targetCandidates.length > 0) {
        return targetCandidates[0].target;
      }

      const visibleDirectMatch = matches.find((element) => isVisibleElement(element));
      return visibleDirectMatch ? resolveClickTarget(visibleDirectMatch) : (matches[0] ? resolveClickTarget(matches[0]) : null);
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

    if (!element || !isVisibleElement(element)) {
      return null;
    }

    element.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'center' });
    if (typeof element.focus === 'function') {
      element.focus({ preventScroll: true });
    }
    return element;
  }, { clickMatch: match, clickValue: value });
}

async function clickPageElement(page, match, value) {
  const target = await resolveClickTargetMetadata(page, match, value);
  if (!target.ok) {
    return target;
  }

  const resolvedHandle = await getResolvedClickHandle(page, match, value);
  const resolvedElement = resolvedHandle.asElement();
  let clickMethod = 'mouse';
  try {
    if (resolvedElement) {
      try {
        await resolvedElement.click({ delay: 40 });
        clickMethod = 'handle';
      } catch (_) {
        try {
          const clicked = await resolvedElement.evaluate((element) => {
            if (typeof element.focus === 'function') {
              element.focus({ preventScroll: true });
            }
            if (typeof element.click === 'function') {
              element.click();
              return true;
            }
            return false;
          });
          if (clicked) {
            clickMethod = 'dom';
          } else {
            await page.mouse.click(target.x, target.y, { delay: 40 });
          }
        } catch (_) {
          await page.mouse.click(target.x, target.y, { delay: 40 });
        }
      }
    } else {
      await page.mouse.click(target.x, target.y, { delay: 40 });
    }
  } finally {
    await resolvedHandle.dispose();
  }

  return {
    ...target,
    ok: true,
    clickMethod,
  };
}

module.exports = {
  applyRecordedChange,
  clickPageElement,
  pressStepKey,
  scrollToPageElement,
  validatePageElement,
  waitForPageElement,
  waitForRecordedSelector,
};
