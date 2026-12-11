importScripts("config.js");

const CANDIDATE_TTL = 10000; // ms – only watch a popup for its first 10s

const key = (tabId) => "c" + tabId;

// Host of http(s) URLs only; about:blank, chrome://... return ""
const host = (u) => {
  try {
    const url = new URL(u);
    return /^https?:$/.test(url.protocol) ? url.hostname : "";
  } catch {
    return "";
  }
};

const matchDomain = (url, list) => {
  const h = host(url);
  return !!h && list.some((d) => h === d || h.endsWith("." + d));
};

// Read on every use → no stale cache when the worker sleeps or the user edits settings
async function getConfig() {
  const { targetSites, whitelist, ...delays } = await chrome.storage.local.get(DEFAULTS);
  return { targetSites, allowed: [...targetSites, ...whitelist], ...clampDelays(delays) };
}

// Empty host = no real URL yet, wait for the redirect
const shouldClose = (url, cfg) => !!host(url) && !matchDomain(url, cfg.allowed);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const closing = new Set(); // tabs already scheduled for closing (avoid double handling)

// Resolves when the tab has finished loading a real http(s) page, is closed, or after `timeout` ms
function waitForLoad(tabId, timeout) {
  return new Promise((resolve) => {
    const loaded = (t) => t.status === "complete" && !t.pendingUrl && !!host(t.url);
    const done = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpd);
      chrome.tabs.onRemoved.removeListener(onRem);
      resolve();
    };
    const onUpd = (id, info, t) => id === tabId && info.status === "complete" && loaded(t) && done();
    const onRem = (id) => id === tabId && done();
    const timer = setTimeout(done, timeout);
    chrome.tabs.onUpdated.addListener(onUpd);
    chrome.tabs.onRemoved.addListener(onRem);
    // It may already be loaded before the listeners were attached
    chrome.tabs.get(tabId).then((t) => loaded(t) && done(), done);
  });
}

// Close only after the popup page has loaded, so the site doesn't see it killed instantly
// (a typical adblock sign). Total wait = load time, but at least minDelay and at most maxWait.
async function closePopup(tabId, srcTabId, cfg) {
  if (closing.has(tabId)) return;
  closing.add(tabId);
  chrome.storage.session.remove(key(tabId));
  const start = Date.now();
  await waitForLoad(tabId, cfg.maxWait);
  await sleep(cfg.minDelay - (Date.now() - start)); // negative → no extra wait
  closing.delete(tabId);
  await chrome.tabs.remove(tabId).catch(() => {});
  chrome.tabs.update(srcTabId, { active: true }).catch(() => {});
}

// Fill in defaults for missing keys without overwriting user data
chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get(null);
  const missing = Object.fromEntries(
    Object.entries(DEFAULTS).filter(([k]) => !(k in current))
  );
  if (Object.keys(missing).length) await chrome.storage.local.set(missing);});

// 0. Fires earliest: switch straight back to the source tab so the popup never stays in front.
// Closing still happens later (once the popup has loaded, within minDelay..maxWait) in the handlers below.
chrome.tabs.onCreated.addListener(async (tab) => {
  if (!tab.active || tab.openerTabId == null) return; // background tabs (e.g. Ctrl+click) don't steal focus
  const url = tab.pendingUrl || tab.url;
  // A popup starts empty or as about:blank; chrome://newtab etc. is a tab the user opened
  if (url && !url.startsWith("about:blank") && !host(url)) return;
  const [cfg, src] = await Promise.all([
    getConfig(),
    chrome.tabs.get(tab.openerTabId).catch(() => null),
  ]);
  if (!src || !matchDomain(src.url || src.pendingUrl, cfg.targetSites)) return;

  // Destination already known and allowed → let it open normally
  if (host(url) && !shouldClose(url, cfg)) return;

  chrome.tabs.update(src.id, { active: true }).catch(() => {});
  if (tab.windowId !== src.windowId) {
    // window.open(..., "popup") creates a new window → bring the source window back to front
    chrome.windows.update(src.windowId, { focused: true }).catch(() => {});
  }
});

// 1. New tab opened by another page
chrome.webNavigation.onCreatedNavigationTarget.addListener(async ({ sourceTabId, tabId, url }) => {
  const [cfg, src] = await Promise.all([
    getConfig(),
    chrome.tabs.get(sourceTabId).catch(() => null),
  ]);
  // Only handle popups opened by a target site
  if (!src || !matchDomain(src.url || src.pendingUrl, cfg.targetSites)) return;

  // Save first so onUpdated (later redirects) can check it too
  await chrome.storage.session.set({ [key(tabId)]: { src: sourceTabId, t: Date.now() } });

  // The URL may have changed while awaiting storage → also check the tab's current URL
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return chrome.storage.session.remove(key(tabId));
  const urls = [url, tab.pendingUrl, tab.url].filter(Boolean);
  if (urls.some((u) => shouldClose(u, cfg))) closePopup(tabId, sourceTabId, cfg);
});

// 2. The real URL often arrives after a redirect → check again
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!info.url) return;
  const k = key(tabId);
  const c = (await chrome.storage.session.get(k))[k];
  if (!c) return;
  if (Date.now() - c.t > CANDIDATE_TTL) return chrome.storage.session.remove(k);
  const cfg = await getConfig();
  if (shouldClose(info.url, cfg)) closePopup(tabId, c.src, cfg);
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(key(tabId)));