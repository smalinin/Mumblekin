// SPDX-License-Identifier: MPL-2.0
import { helpNames, helpTool } from "./help.js";
import { mcpSchemas, isMcp, checkArguments, runMcp } from "./mcp.js";
import { roleAllows, roleId, rolePrompt } from "../ai/roles.js";
import { isNavigation } from "../browser/navigation.js";
import { searchTab, tabTarget, tabProviders } from "./search-tab.js";
import { automation, pageTools, pageEnabled, isPageTool } from "../browser/automation.js";
import { validateValue, customSchema, draftSchema, validateDraft, checkSyntax, jsHowto } from "./custom.js";
import { runPython, pythonTool } from "./python.js";
import { runJavascript, trustedHosts } from "./sandbox.js";
import { tr, createWebClient } from "../ai/web-client.js";
import { originsFor } from "../browser/network.js";
import { pageURL, pageLimit, pageType, extract } from "./page.js";
import { domainList, regions, ranges, parseResults, searchParams, searchTarget, readPage } from "./search.js";

const int = (minimum, maximum) => ({ type: "integer", minimum, maximum });
const slice = { offset: int(0, pageLimit), limit: int(1, 12000) };
function schema(name, description, properties, required = []) {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: { type: "object", properties, required, additionalProperties: false },
    },
  };
}
export const tools = [
  schema(
    "read_current_tab",
    "Read the visible text of the active browser tab with approval. Use for articles and news. offset and limit count characters (limit 1–12000). Follow nextOffset to continue.",
    slice,
  ),
  schema(
    "web_search",
    "Search the configured search engine for public sources. Never include confidential page or chat data in a query.",
    {
      query: { type: "string", minLength: 1, maxLength: 300 },
      region: { type: "string", enum: regions },
      timeRange: { type: "string", enum: ranges },
      limit: int(1, 10),
    },
    ["query"],
  ),
  schema(
    "web_fetch",
    "Read a public HTTPS URL from the current user request or search results. Follow nextOffset to continue.",
    { url: { type: "string", minLength: 1, maxLength: 2048 }, ...slice },
    ["url"],
  ),
  schema(
    "run_javascript",
    "Run plain JavaScript in a disposable sandbox after user approval. Use return, await and console.log. No DOM, extension APIs, credentials or automatic access to the page. Output max 8192 characters. Network disabled unless explicitly enabled by the user. Never send private information.",
    { code: { type: "string", minLength: 1, maxLength: 16000 }, timeout_ms: int(100, 30000) },
    ["code"],
  ),
  schema(
    "read_js_howto",
    "Read the bundled JS tool API guide, sandbox restrictions, settings, and a complete example before writing JavaScript tools.",
    {},
  ),
  schema(
    "draft_js_tool",
    "Prepare a reusable JavaScript tool for review after reading read_js_howto. Only on user request. Does not execute, save, replace or enable code.",
    draftSchema,
    Object.keys(draftSchema),
  ),
  ...helpNames.map((name) => {
    const { description, properties, required } = helpTool(name);
    return schema(name, description, properties, required);
  }),
];
export function activeTools(cfg) {
  const enabled = tools.filter(
    (t) => cfg.enabled.includes(t.function.name) && roleAllows(cfg, t.function.name),
  );
  enabled.push(...pageTools.filter((t) => pageEnabled(cfg, t.function.name)));
  if (enabled.some((t) => t.function.name === "run_javascript")) {
    for (const tool of cfg.customTools || []) if (tool.enabled) enabled.push(customSchema(tool));
  }
  if (cfg.pythonEnabled && roleAllows(cfg, "run_python")) enabled.push(pythonTool);
  return [...enabled, ...mcpSchemas(cfg)];
}
export function toolSignature(cfg) {
  return [
    cfg.routerMode ?? "hybrid",
    cfg.routerRemember !== false,
    roleId(cfg.role),
    rolePrompt(cfg),
    cfg.enabled.join(),
    cfg.pythonEnabled,
    cfg.pythonTimeout,
    ...(cfg.mcpServers || [])
      .filter((s) => s.enabled)
      .map(
        (s) =>
          s.revision +
          ":" +
          s.tools
            .filter((t) => t.enabled)
            .map((t) => t.alias)
            .join(),
      ),
    ...(cfg.pageTools || []),
    ...(cfg.customTools || []).filter((t) => t.enabled).map((t) => t.id + "-" + t.revision),
  ].join("|");
}
// Only repair optional web result sizes. Other arguments still require exact schema types.
function normalizeWebLimit(name, args, schema) {
  if ((name !== "web_search" && name !== "web_fetch") || !args || typeof args !== "object") return;
  const key = "limit";
  if (!Object.hasOwn(args, key)) return;
  const value = args[key];
  if (value === null) {
    delete args[key]; // Let the user's saved default apply.
    return;
  }
  const n = typeof value === "string" && /^[+-]?\d+$/.test(value.trim()) ? Number(value) : value;
  const rule = schema.properties[key];
  if (rule?.type === "integer" && Number.isSafeInteger(n))
    args[key] = Math.min(rule.maximum, Math.max(rule.minimum, n));
}

export function validate(enabled, name, raw) {
  const spec = enabled.find((t) => t.function.name === name)?.function.parameters;
  if (!spec) throw Error("Unavailable tool");
  const args = JSON.parse(raw || "{}");
  normalizeWebLimit(name, args, spec);
  if (isMcp(name)) checkArguments(spec, args);
  else validateValue(spec, args, name);
  return args;
}
export function fragment({ title, url, text, capped = false }, { offset = 0, limit = 12000 }) {
  if (!text || offset >= text.length)
    throw Error(tr("No readable text at this offset", "Нет доступного текста по указанному смещению"));
  const end = offset + limit;
  return {
    title,
    url,
    text: text.slice(offset, end),
    offset,
    nextOffset: end < text.length ? end : null,
    truncated: capped || end < text.length,
  };
}
export function toolRunner({
  tab,
  approve,
  prompt,
  base,
  signal,
  cfg = {},
  session,
  status,
  web = createWebClient(() => cfg),
}) {
  const options = web.settings();
  const headers = options.language === "auto" ? {} : { "Accept-Language": options.language };
  const hostAllowed = (url) => new URL(url).hostname !== new URL(base).hostname;
  async function page(url, signal, sandbox = false, tables = false) {
    if (!hostAllowed(url)) throw Error("Model host blocked");
    const { data, cached } = await web.load({
      provider: "Web Fetch",
      origin: new URL(url).origin,
      key: url + " " + options.language + (tables ? " tables" : ""),
      url,
      signal,
      headers,
      singleUse: sandbox,
      statusMessage: (code) => "Web Fetch · HTTP " + code,
      async parse(response) {
        const type = pageType(response.headers.get("content-type") || "");
        if (!type)
          throw Error(
            tr("Unsupported format. Use HTML or text.", "Нужен HTML или текст. Формат не поддерживается."),
          );
        const raw = await readPage(response, pageLimit, "2 MiB limit");
        return { url, ...(type === "html" ? extract(raw, tables) : { text: raw }) };
      },
    });
    return { ...data, cached };
  }
  const allowed = new Set(
    (prompt.match(/https:\/\/[^\s<>"`]+/gi) || [])
      .flatMap((u) => [pageURL(u), pageURL(u.replace(/[.,;!?)\]]+$/, ""))])
      .filter(Boolean),
  );
  const browser = automation({ tab, cfg, approve, signal, session });
  let usedTab = false;
  return {
    verify: async () => {
      await browser.verify();
      if (usedTab) await tab.verify();
    },
    async run(name, args, { tables = false } = {}) {
      signal.throwIfAborted();
      if (name === "run_python") {
        if (!cfg.pythonEnabled || !roleAllows(cfg, name)) throw Error("Python disabled");
        await approve(name, args.code);
        return runPython(args.code, cfg, signal, status);
      }
      if (isMcp(name)) return runMcp(cfg, name, args, approve, signal);
      if (isPageTool(name)) {
        const result = await browser.run(name, args);
        if (isNavigation(name) && name !== "list_tabs") usedTab = false;
        return result;
      }
      if (helpTool(name)) return helpTool(name).run(args);
      if (name === "read_js_howto") return jsHowto(cfg);
      if (name === "draft_js_tool") {
        validateDraft(args, [...tools, ...pageTools]);
        await checkSyntax(args.code, signal);
        return {
          draft: args.name,
          status: "Syntax checked. Draft available in chat for review. Not run, saved or enabled.",
        };
      }
      if (name === "read_current_tab") {
        const part = fragment(await tab.read(), args);
        await approve(name, part.title + "\n" + part.url + "\n\n" + part.text);
        await tab.verify();
        usedTab = true;
        return part;
      }
      const custom = cfg.customTools?.find((t) => t.name === name && t.enabled);
      if (name === "run_javascript" || custom) {
        if (custom) {
          if (!cfg.enabled.includes("run_javascript")) throw Error("JavaScript disabled");
          validateValue(customSchema(custom).function.parameters, args, name);
        }
        const script = custom ? { code: custom.code, timeout_ms: custom.timeout_ms } : args;
        const enabled =
          (!custom || (custom.network && !custom.pageAccess)) &&
          cfg.jsNetwork === true &&
          cfg.enabled.includes("web_fetch");
        const hosts = enabled ? trustedHosts(cfg.jsDomains) : [];
        const desc = enabled
          ? tr("Network enabled", "Сеть включена") +
            " · " +
            (hosts.join(", ") || tr("Ask before network access", "Запрашивать доступ к сети"))
          : tr("Network off", "Сеть отключена");
        const values = custom ? "args = " + JSON.stringify(args, null, 2) + "\n\n" : "";
        await approve(name, desc + " · " + (script.timeout_ms ?? 10000) + " ms\n\n" + values + script.code);
        const network = enabled
          ? {
              active: () => cfg.jsNetwork && cfg.enabled.includes("web_fetch"),
              trusted: async (url) =>
                hostAllowed(url) &&
                hosts.includes(new URL(url).hostname) &&
                (await chrome.permissions.contains(originsFor(url))),
              ask: async (url, lifetime) => {
                if (!hostAllowed(url)) return false;
                await approve(
                  "JavaScript · HTTPS GET",
                  url,
                  url,
                  AbortSignal.any([signal, lifetime]),
                  undefined,
                  { caller: name, revision: custom?.revision },
                );
                return true;
              },
              read: async (url, lifetime) => (await page(url, lifetime, true)).text,
            }
          : null;
        let scoped,
          denied = false;
        const pageCall = custom?.pageAccess
          ? async (method, values, lifetime) => {
              if (denied) throw Error("Access denied");
              if (!isPageTool(method) || method === "capture_page" || isNavigation(method))
                throw Error("Unavailable page method");
              const params = validate(pageTools, method, JSON.stringify(values));
              const scope = AbortSignal.any([signal, lifetime]);
              usedTab = true;
              scoped ??= automation({
                tab,
                cfg,
                signal: scope,
                approve: (n, d, url, _signal, image, access) =>
                  approve(n, d, url, scope, image, access && { ...access, caller: custom.revision }),
              });
              try {
                return await scoped.run(method, params);
              } catch (e) {
                if (e.name === "NotAllowedError") denied = true;
                throw e;
              }
            }
          : null;
        const result = await runJavascript(script, signal, network, {
          params: custom ? args : undefined,
          pageCall,
        });
        if (denied) throw new DOMException("Access denied", "NotAllowedError");
        return result;
      }
      if (name === "web_search") {
        const params = searchParams(args.query, {
          ...options,
          ...args,
          domains: domainList(options.webDomains),
        });
        const useTab = Object.hasOwn(tabProviders, options.searchProvider);
        const engine = useTab ? options.searchProvider : "ddgTab";
        async function viaTab(fallback) {
          const url = tabTarget(params, engine, options.language);
          const provider = tabProviders[engine];
          const message =
            (fallback ? tr("DuckDuckGo requested verification. ", "DuckDuckGo запросил проверку. ") : "") +
            tr(
              "Open a temporary search tab? It uses browser cookies and may appear in history. Complete any verification yourself.",
              "Открыть временную вкладку поиска? Она использует cookies браузера и может остаться в истории. При необходимости пройдите проверку вручную.",
            );
          await approve(name, message + "\n\n" + params.get("q"), url);
          return web.load({
            provider,
            origin: new URL(url).origin,
            key: "tab " + url,
            url,
            signal,
            loadTab: (progress) => searchTab(url, signal, progress, tab, engine),
          });
        }
        async function search() {
          if (useTab || (options.searchProvider === "auto" && web.preferSearchTab)) return viaTab(false);
          const url = searchTarget(params);
          await approve(name, params.get("q"), url);
          try {
            return await web.load({
              provider: "DuckDuckGo",
              key: url + " " + options.language + (tables ? " tables" : ""),
              url,
              headers,
              signal,
              statusMessage: (code) =>
                code === 202
                  ? tr("DuckDuckGo requires verification", "DuckDuckGo требует проверку")
                  : "DuckDuckGo · HTTP " + code,
              parse: async (response) => parseResults(await readPage(response), 10),
            });
          } catch (e) {
            if (options.searchProvider !== "auto" || e.web?.error !== "challenge") throw e;
            return viaTab(true);
          }
        }
        const { data, cached } = await search();
        const results = data.slice(0, args.limit ?? options.webLimit);
        for (const hit of results) if (pageURL(hit.url)) allowed.add(pageURL(hit.url));
        return { results, cached };
      }
      const url = pageURL(args.url);
      if (
        name !== "web_fetch" ||
        !url ||
        !allowed.has(url) ||
        new URL(url).hostname === new URL(base).hostname
      )
        throw Error(
          tr(
            "Use a public HTTPS link from the question or search results",
            "Нужна публичная HTTPS-ссылка из вопроса или выдачи поиска",
          ),
        );
      await approve(name, url, url);
      const data = await page(url, signal, false, tables);
      if (tables) return { tables: data.tables || [] };
      return { ...fragment(data, args), cached: data.cached };
    },
  };
}
