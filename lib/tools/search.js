// SPDX-License-Identifier: MPL-2.0
import { tr, webError } from "../ai/web-client.js";
export const queryLimit = 300;
export const ranges = ["all", "day", "week", "month", "year"];
export const safeModes = ["moderate", "strict", "off"];
export const languages = ["auto", "ru", "en", "de", "fr", "es", "it", "zh", "ja"];
export const regions = [
  "auto",
  "wt-wt",
  "ru-ru",
  "us-en",
  "uk-en",
  "ca-en",
  "de-de",
  "fr-fr",
  "es-es",
  "it-it",
  "cn-zh",
  "jp-jp",
  "au-en",
  "in-en",
];
const safe = { strict: "1", moderate: "-1", off: "-2" };
const dates = { day: "d", week: "w", month: "m", year: "y" };

export function domainList(input) {
  const values = Array.isArray(input)
    ? input
    : String(input || "")
        .split(/[,\s]+/)
        .filter(Boolean);
  const domains = [...new Set(values.map((value) => value.toLowerCase().trim()))];
  if (
    domains.length > 5 ||
    domains.some(
      (d) =>
        d.length > 100 ||
        !/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(d) ||
        d.split(".").some((part) => !part || part.length > 63 || part.startsWith("-") || part.endsWith("-")),
    )
  )
    throw webError(
      "invalid_domains",
      tr("Use up to five domains, e.g. moex.com, cbr.ru", "Укажите до 5 доменов, например moex.com, cbr.ru"),
    );
  return domains;
}

export function searchParams(query, options = {}, cursor) {
  const domains = domainList(options.domains);
  const sites = domains.map((d) => "site:" + d).join(" OR ");
  const q = query + (sites ? " " + (domains.length > 1 ? "(" + sites + ")" : sites) : "");
  const p = new URLSearchParams({ q });
  if (options.region && options.region !== "auto") p.set("kl", options.region);
  if (options.safeSearch) p.set("kp", safe[options.safeSearch]);
  if (dates[options.timeRange]) p.set("df", dates[options.timeRange]);
  if (cursor) {
    p.set("s", String(cursor.s));
    p.set("dc", String(cursor.s + 1));
    if (cursor.vqd) p.set("vqd", cursor.vqd);
  }
  return p;
}
export const searchTarget = (query) =>
  "https://html.duckduckgo.com/html/?" +
  (query instanceof URLSearchParams ? query : new URLSearchParams({ q: query }));

const blocked = () =>
  tr("DuckDuckGo limited this search. Try again later.", "DuckDuckGo ограничил поиск. Попробуйте позже.");

export async function readPage(
  response,
  byteLimit = 1024 * 1024,
  sizeError = "DuckDuckGo response too large",
) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = "",
    size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return html + decoder.decode();
    size += value.byteLength;
    if (size > byteLimit) {
      await reader.cancel();
      throw new Error(sizeError);
    }
    html += decoder.decode(value, { stream: true });
  }
}

export function resultURL(raw) {
  if (!raw) return;
  try {
    let url = new URL(raw, "https://html.duckduckgo.com/");
    if (/(^|\.)duckduckgo\.com$/.test(url.hostname)) {
      if (url.pathname !== "/l/" || !url.searchParams.has("uddg")) return;
      url = new URL(url.searchParams.get("uddg"));
    }
    if (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.href.length <= 2048
    )
      return url.href;
  } catch {
    // Skip malformed links.
  }
}

export function parseResults(html, limit = 10) {
  // Template contents are inert. Never attach upstream markup or load its resources.
  const template = document.createElement("template");
  template.innerHTML = html;
  const page = template.content;
  if (page.querySelector("#challenge-form, .anomaly-modal")) throw webError("challenge", blocked());
  const clean = (node, max) => (node?.textContent || "").replace(/\s+/g, " ").trim().slice(0, max);
  const results = [];
  for (const row of page.querySelectorAll(".result:not(.result--ad)")) {
    if (row.querySelector(".badge--ad, .result__badge--ad")) continue;
    const link = row.querySelector("a.result__a");
    const url = resultURL(link?.getAttribute("href"));
    const title = clean(link, 180);
    if (!title || !url || results.some((item) => item.url === url)) continue;
    results.push({ title, url, snippet: clean(row.querySelector(".result__snippet"), 450) });
    if (results.length >= 50) break;
  }
  if (!results.length && !page.querySelector(".no-results, .result--no-result, .no-results__message"))
    throw new Error(tr("Unable to read DuckDuckGo results.", "Не удалось прочитать выдачу DuckDuckGo."));
  return results.slice(0, limit);
}
