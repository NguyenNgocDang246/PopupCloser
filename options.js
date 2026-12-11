const LIST_FIELDS = ["targetSites", "whitelist"];
const NUM_FIELDS = ["minDelay", "maxWait"];
const $ = (id) => document.getElementById(id);

function fill(data) {
  for (const f of LIST_FIELDS) $(f).value = data[f].join("\n");
  const delays = clampDelays(data);
  for (const f of NUM_FIELDS) $(f).value = String(delays[f]);
}

function parse(text) {
  return [...new Set(text.split("\n").map(normalizeDomain).filter(Boolean))];
}

function flash(msg) {
  $("status").textContent = msg;
  setTimeout(() => ($("status").textContent = ""), 2000);
}

$("save").addEventListener("click", async () => {
  const data = {
    ...Object.fromEntries(LIST_FIELDS.map((f) => [f, parse($(f).value)])),
    ...clampDelays({ minDelay: $("minDelay").value, maxWait: $("maxWait").value }),
  };
  await chrome.storage.local.set(data);
  fill(data);
  flash("Saved");
});

$("reset").addEventListener("click", async () => {
  await chrome.storage.local.set(DEFAULTS);
  fill(DEFAULTS);
  flash("Defaults restored");
});

chrome.storage.local.get(DEFAULTS).then(fill);
