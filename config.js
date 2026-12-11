const DEFAULTS = {
  targetSites: [],
  whitelist: [],
  minDelay: 300, // ms – never close a popup sooner than this, even if it loaded faster
  maxWait: 5000, // ms – stop waiting for the popup to finish loading and close it anyway
};

const MAX_DELAY_LIMIT = 20000; // ms – keep well under the MV3 service worker's 30s idle timeout

// Integers in 0..MAX_DELAY_LIMIT, min <= max (swapped if entered the wrong way round)
function clampDelays({ minDelay, maxWait }) {
  const c = (v, d) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(Math.max(n, 0), MAX_DELAY_LIMIT) : d;
  };
  const a = c(minDelay, DEFAULTS.minDelay);
  const b = c(maxWait, DEFAULTS.maxWait);
  return a <= b ? { minDelay: a, maxWait: b } : { minDelay: b, maxWait: a };
}

function normalizeDomain(s) {
  return s
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#:]/)[0];
}
