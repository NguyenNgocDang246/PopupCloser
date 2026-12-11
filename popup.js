const $ = (id) => document.getElementById(id);

$("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let domain = "";
  try {
    const url = new URL(tab?.url || "");
    if (/^https?:$/.test(url.protocol)) domain = normalizeDomain(url.hostname);
  } catch {}

  const add = $("add");
  if (!domain) {
    $("site").textContent = "This page can't be added.";
    add.disabled = true;
    return;
  }
  $("site").textContent = domain;

  const { targetSites } = await chrome.storage.local.get(DEFAULTS);
  // Already covered if it equals or is a subdomain of an existing target
  if (targetSites.some((d) => domain === d || domain.endsWith("." + d))) {
    add.textContent = "Already a target site";
    add.disabled = true;
    return;
  }

  add.addEventListener("click", async () => {
    const { targetSites } = await chrome.storage.local.get(DEFAULTS);
    await chrome.storage.local.set({ targetSites: [...targetSites, domain] });
    add.textContent = "Already a target site";
    add.disabled = true;
    $("status").textContent = "Added " + domain;
  });
})();
