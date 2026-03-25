function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

module.exports = {
  delay,
  settlePage,
};
