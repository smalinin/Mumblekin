// SPDX-License-Identifier: MPL-2.0
export const tr = (en, ru) => (globalThis.document?.documentElement?.lang === "ru" ? ru : en);
export const webDefaults = Object.freeze({
  searchProvider: "auto",
  webLimit: 5,
  safeSearch: "moderate",
  region: "auto",
  language: "auto",
  timeRange: "all",
  webDomains: "",
  webInterval: 2,
  webRetries: 2,
  webCache: true,
  searchTTL: 5,
  fetchTTL: 15,
});

export function webError(code, message, details = {}) {
  const err = new Error(message);
  err.web = { error: code, message, retryable: false, ...details };
  return err;
}

const codes = {
  202: "challenge",
  400: "invalid_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  409: "redirect",
  413: "too_large",
  415: "unsupported_type",
  429: "rate_limited",
  502: "bad_gateway",
  503: "unavailable",
  504: "timeout",
  526: "tls_error",
};

export function pause(ms, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

// The panel shares one request schedule and a bounded in-memory cache across
// the assistant and sandbox. Authorization happens before lookup.
export function createWebClient(getSettings = () => ({}), progress = () => {}) {
  const search = new Map(),
    pages = new Map();
  const cooldown = new Map();
  let preferSearchTab = false;
  let nextStart = 0,
    generation = 0;
  function clear() {
    pages.clear();
    search.clear();
    preferSearchTab = false;
    generation++;
  }
  async function load({
    provider,
    origin = provider,
    key,
    url,
    headers,
    signal,
    refresh,
    parse,
    statusMessage,
    timeout = 18000,
    singleUse = false,
    loadTab,
  }) {
    signal?.throwIfAborted();
    const settings = { ...webDefaults, ...getSettings() };
    const isSearch = provider === "DuckDuckGo" || !!loadTab;
    const cache = isSearch ? search : pages;
    const ttl =
      !singleUse && settings.webCache ? (isSearch ? settings.searchTTL : settings.fetchTTL) * 60000 : 0;
    const version = generation;
    const hit = cache.get(key);
    if (ttl && !refresh && hit && Date.now() - hit.timestamp < ttl) return { ...hit, cached: true };
    function store(data) {
      const entry = { data, timestamp: Date.now() };
      if (ttl && version === generation) {
        cache.set(key, entry);
        while (cache.size > (isSearch ? 24 : 6)) cache.delete(cache.keys().next().value);
      }
      return { ...entry, cached: false };
    }
    cache.delete(key);
    const interval = Math.min(10, Math.max(0, settings.webInterval)) * 1000;
    const retries = singleUse ? 0 : Math.min(3, Math.max(0, settings.webRetries));
    for (let i = 0; ; i++) {
      while (nextStart > Date.now()) await pause(nextStart - Date.now(), signal);
      signal?.throwIfAborted();
      const remaining = Math.ceil(((cooldown.get(origin) || 0) - Date.now()) / 1000);
      if (remaining > 0)
        throw webError("rate_limited", tr("Wait before retrying.", "Подождите перед повторным запросом."), {
          provider,
          retryable: true,
          retryAfter: remaining,
        });
      nextStart = Date.now() + interval;
      if (loadTab) {
        const data = await loadTab(progress);
        signal?.throwIfAborted();
        return store(data);
      }
      const ctrl = new AbortController();
      const abort = () => ctrl.abort();
      const timer = setTimeout(abort, timeout);
      signal?.addEventListener("abort", abort, { once: true });
      let delay;
      try {
        const response = await fetch(url, {
          headers,
          signal: ctrl.signal,
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          referrerPolicy: "no-referrer",
        });
        if (response.status !== 200) {
          const status = response.status;
          await response.body?.cancel();
          const raw = response.headers.get("retry-after");
          const seconds =
            raw && (/^\d+$/.test(raw) ? Number(raw) : Math.ceil((Date.parse(raw) - Date.now()) / 1000));
          const retryAfter = seconds > 0 && Number.isFinite(seconds) ? seconds : undefined;
          throw webError(codes[status] || "http_error", statusMessage(status), {
            status,
            retryAfter,
            retryable: [502, 503, 504, 429].includes(status),
          });
        }
        const data = await parse(response);
        signal?.throwIfAborted();
        return store(data);
      } catch (err) {
        signal?.throwIfAborted();
        const error = ctrl.signal.aborted
          ? webError("timeout", statusMessage(504), { retryable: true })
          : err.web
            ? err
            : err instanceof TypeError
              ? webError(
                  "network",
                  tr("Network error. Check connection.", "Ошибка сети. Проверьте подключение."),
                  { retryable: true },
                )
              : webError("invalid_response", err.message);
        const info = error.web;
        if (provider === "DuckDuckGo" && info.error === "challenge" && version === generation)
          preferSearchTab = true;
        Object.assign(info, { provider, attempts: i + 1 });
        // A provider-imposed pause is never shortened to fit a retry budget.
        if (info.retryAfter) cooldown.set(origin, Date.now() + info.retryAfter * 1000);
        if (!info.retryable || info.status === 429 || i >= retries || info.retryAfter > 15) throw error;
        delay = Math.max(1000 * 2 ** i, (info.retryAfter || 0) * 1000);
        progress(tr("Retry ", "Повтор ") + (i + 1) + " / " + retries + " · " + provider, signal);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
      }
      await pause(delay, signal);
    }
  }
  return {
    load,
    clear,
    get preferSearchTab() {
      return preferSearchTab;
    },
    settings: () => ({ ...webDefaults, ...getSettings() }),
  };
}
