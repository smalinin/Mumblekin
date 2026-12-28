// SPDX-License-Identifier: MPL-2.0
import { tr, webError, pause } from "../ai/web-client.js";
import { resultURL } from "./search.js";

export const tabProviders = {
  ddgTab: "DuckDuckGo",
  googleTab: "Google",
  yandexTab: "Яндекс",
  bingTab: "Bing",
  braveTab: "Brave Search",
};

export function tabTarget(params, engine, language) {
  const text = params.get("q");
  const lang = language && language !== "auto" ? language : "";
  const period = params.get("df"),
    safe = params.get("kp");
  const region = params.get("kl")?.split("-")[0];
  const country = region === "uk" ? "gb" : region;
  if (engine === "yandexTab") {
    const query = new URLSearchParams({ text });
    if (lang) query.set("lang", lang);
    if (period) query.set("within", { d: 1, w: 7, m: 30, y: 365 }[period]);
    if (safe === "1") query.set("family", "yes");
    return "https://ya.ru/search/?" + query;
  }
  const query = new URLSearchParams({ q: text });
  if (engine === "bingTab") {
    if (lang) query.set("setlang", lang);
    if (country && country !== "wt") query.set("cc", country);
    if (safe) query.set("adlt", safe === "1" ? "strict" : safe === "-2" ? "off" : "moderate");
    if (period) query.set("filters", 'ex1:"' + { d: "ez1", w: "ez2", m: "ez3", y: "ez5" }[period] + '"');
    return "https://www.bing.com/search?" + query;
  }
  if (engine === "braveTab") {
    if (lang) query.set("search_lang", lang);
    if (country && country !== "wt") query.set("country", country);
    if (period) query.set("tf", "p" + period);
    if (safe) query.set("safesearch", safe === "1" ? "strict" : safe === "-2" ? "off" : "moderate");
    return "https://search.brave.com/search?" + query;
  }
  if (engine !== "googleTab") return "https://duckduckgo.com/?" + params;
  if (period) query.set("tbs", "qdr:" + period);
  if (safe === "1") query.set("safe", "active");
  if (safe === "-2") query.set("safe", "off");
  if (lang) query.set("hl", lang);
  if (country && country !== "wt") query.set("gl", country);
  return "https://www.google.com/search?" + query;
}

// Serialized into the isolated world. Read only organic cards for the approved query.
function scanSearch(origin, path, query, engine) {
  const url = new URL(location.href);
  if (
    url.origin !== origin ||
    url.pathname !== path ||
    url.searchParams.get(engine === "yandexTab" ? "text" : "q") !== query
  )
    return { changed: true };
  if (
    document.querySelector(
      "#challenge-form,.anomaly-modal,#captcha-form,iframe[src*='recaptcha'],#consent-bump," +
        "#b_captcha,.b_captcha,#b_challenge,#challenge-running,.CheckboxCaptcha,.AdvancedCaptcha,#captcha,iframe[src*='challenges.cloudflare.com']",
    ) ||
    /^(verification|captcha|rate limit(?: exceeded)?|just a moment|вы не робот)[.!?… ]*$/i.test(document.title)
  )
    return { challenge: true };
  const [selector, parent, summary] = {
    googleTab: ["#search a[href] h3", ".MjjYud,.g,[data-snhf]", ".VwiC3b,.IsZvec,[data-sncf]"],
    ddgTab: [
      'a[data-testid="result-title-a"],.result__a',
      "article,.result",
      '[data-result="snippet"],[data-testid="result-snippet"],.result__snippet',
    ],
    yandexTab: [
      ".serp-item a.OrganicTitle-Link,.serp-item a.OrganicTitle,.Organic a.Title,.serp-item h2 a[href],.Organic a[href] h2",
      ".Organic,.serp-item",
      ".OrganicTextContentSpan,.OrganicTextContent,.TextContainer,.Organic-ContentWrapper",
    ],
    bingTab: ["#b_results .b_algo h2 a[href]", ".b_algo", ".b_caption p,.b_snippet,.b_lineclamp2"],
    braveTab: [
      '.snippet a.heading, .snippet a[data-testid="result-title-a"], .snippet a:has(.title), .snippet .title a[href]',
      ".snippet",
      ".snippet-description,.content,.description",
    ],
  }[engine];
  const clean = (node, max) => (node?.innerText || "").replace(/\s+/g, " ").trim().slice(0, max);
  const rows = [];
  for (const title of document.querySelectorAll(selector)) {
    if (
      !title.getClientRects().length ||
      title.closest(
        "[hidden],[aria-hidden=true],.result--ad,#tads,#bottomads,.b_ad,.b_adTop,.Adv,.serp-item_type_adv,.snippet.ad,[data-type=ad]",
      )
    )
      continue;
    const link = title.closest("a[href]"),
      card = title.closest(parent);
    if (
      !link ||
      card?.querySelector('.badge--ad,[data-testid="ad-label"],.Organic-Label_type_adv,.AdvLabel,.ad-label')
    )
      continue;
    let href;
    try {
      href = new URL(link.href);
      if (engine === "googleTab" && href.origin === origin && href.pathname === "/url")
        href = new URL(href.searchParams.get("q") || href.searchParams.get("url"));
      if (engine === "bingTab" && href.origin === origin && href.pathname === "/ck/a") {
        const u = href.searchParams.get("u");
        if (!u?.startsWith("a1")) continue;
        const bytes = atob(u.slice(2).replace(/-/g, "+").replace(/_/g, "/"));
        href = new URL(new TextDecoder().decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0))));
      }
    } catch {
      continue;
    }
    if (href.origin === origin && engine !== "ddgTab") continue;
    if (href.href.length <= 2048)
      rows.push({
        title: clean(title.querySelector(".title,h2") || title, 180),
        url: href.href,
        snippet: clean(card?.querySelector(summary), 450),
      });
    if (rows.length >= 30) break;
  }
  return {
    rows,
    empty: !!document.querySelector(
      '.no-results,.result--no-result,[data-testid="no-results"],#topstuff .card-section p,.b_no,.EmptySearch,.serp-list_empty',
    ),
  };
}

export async function searchTab(url, signal, progress, tab, engine) {
  const target = new URL(url);
  const provider = tabProviders[engine];
  const param = engine === "yandexTab" ? "text" : "q";
  const query = target.searchParams.get(param);
  const [original] = await chrome.tabs.query({ currentWindow: true, active: true });
  signal.throwIfAborted();
  const created = await chrome.tabs.create({ url, active: false, windowId: original.windowId });
  const id = created.id;
  const start = Date.now();
  let prompted = false,
    deadline = start + 20000;
  const matches = (current) =>
    current.origin === target.origin &&
    (current.pathname === target.pathname || (engine === "yandexTab" && current.pathname === "/search")) &&
    current.searchParams.get(param) === query;
  const challengePath = (current) =>
    current.origin === target.origin &&
    ((engine === "googleTab" && current.pathname.startsWith("/sorry/")) ||
      (engine === "yandexTab" && /^\/showcaptcha(?:fast)?\/?$/.test(current.pathname)) ||
      (engine === "braveTab" && current.pathname.startsWith("/captcha")));
  const changed = () =>
    webError("changed", tr("Search tab closed or changed.", "Вкладка поиска закрыта или изменена."));
  try {
    progress(provider + " · " + tr("Searching in tab…", "Поиск во вкладке…"));
    while (Date.now() < deadline) {
      await pause(prompted ? 900 : 450, signal);
      const state = await chrome.tabs.get(id).catch(() => null);
      if (!state || state.windowId !== original.windowId) throw changed();
      if (state.status === "loading" || state.pendingUrl) continue;
      if (!state.url) throw changed();
      const current = new URL(state.url);
      let result;
      if (challengePath(current)) result = { challenge: true };
      else {
        if (!matches(current)) throw changed();
        const [frame] = await chrome.scripting
          .executeScript({
            target: { tabId: id },
            func: scanSearch,
            args: [target.origin, current.pathname, query, engine],
          })
          .catch(() => []);
        result = frame?.result;
        if (!result) continue;
        if (result.changed) throw changed();
      }
      signal.throwIfAborted();
      if (
        !prompted &&
        (result.challenge || (!result.empty && !result.rows?.length && Date.now() - start > 6000))
      ) {
        prompted = true;
        deadline = Date.now() + 180000;
        progress(
          provider +
            " · " +
            (result.challenge
              ? tr(
                  "Complete verification in the search tab. Waiting up to 3 min.",
                  "Пройдите проверку во вкладке поиска. Жду до 3 минут.",
                )
              : tr(
                  "Check the search tab. Waiting for results for up to 3 min.",
                  "Проверьте вкладку поиска. Жду результаты до 3 минут.",
                )),
        );
        const previous = await chrome.tabs.get(original.id).catch(() => null);
        if (previous?.active) {
          tab?.searchSwitch?.(id);
          await chrome.tabs.update(id, { active: true });
        }
      }
      if (result.empty && !result.rows.length) return [];
      const hits = [];
      for (const row of result.rows || []) {
        const url = resultURL(row.url);
        if (url && row.title && !hits.some((h) => h.url === url)) hits.push({ ...row, url });
        if (hits.length >= 10) break;
      }
      if (hits.length) return hits;
    }
    throw webError(
      "timeout",
      tr("Search timed out. Check the search tab.", "Время ожидания истекло. Проверьте вкладку поиска."),
    );
  } finally {
    const state = await chrome.tabs.get(id).catch(() => null);
    if (
      state?.url &&
      !state.pendingUrl &&
      state.windowId === original.windowId &&
      (matches(new URL(state.url)) || challengePath(new URL(state.url)))
    ) {
      if (state.active && prompted) await chrome.tabs.update(original.id, { active: true }).catch(() => {});
      if (signal.aborted || Date.now() < deadline) await chrome.tabs.remove(id).catch(() => {});
    }
    if (prompted) tab?.searchSwitch?.(null);
  }
}
