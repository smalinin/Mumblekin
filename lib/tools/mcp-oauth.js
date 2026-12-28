// SPDX-License-Identifier: MPL-2.0
import { tr } from "../ai/web-client.js";
import { originsFor } from "../browser/network.js";
import { endpoint } from "./mcp-http.js";

const secure = (raw) => {
  if (typeof raw !== "string" || !raw) throw Error("OAuth · URL required");
  const url = new URL(raw);
  if (
    url.username ||
    url.password ||
    url.hash ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
  )
    throw Error(tr("OAuth requires HTTPS or localhost", "Для OAuth нужен HTTPS или localhost"));
  return url;
};
const encode = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const nonce = () => encode(crypto.getRandomValues(new Uint8Array(32)));
export const redirectURL = () => chrome.identity.getRedirectURL();
export const expired = () => Error(tr("Sign in again in MCP settings", "Войдите заново в настройках MCP"));

async function request(url, signal, body, optional = false) {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    body,
    headers: {
      Accept: "application/json",
      ...(typeof body === "string" ? { "Content-Type": "application/json" } : {}),
    },
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (optional && [404, 405].includes(response.status)) return null;
  if (!response.ok) throw Error("OAuth · HTTP " + response.status + " · " + new URL(url).pathname);
  if (Number(response.headers.get("content-length")) > 1024 * 1024) throw Error("OAuth · metadata too large");
  try {
    return await response.json();
  } catch {
    throw Error("OAuth · invalid JSON");
  }
}
async function allow(...urls) {
  const origins = [...new Set(urls.flatMap((u) => originsFor(u).origins))];
  if (!(await chrome.permissions.request({ origins })))
    throw Error(tr("Site access declined", "Доступ к сайту отклонён"));
}
export async function findIssuer(address, signal) {
  const resource = endpoint(address),
    url = secure(resource);
  await allow(resource);
  const root = url.origin + "/.well-known/oauth-protected-resource";
  const paths = new Set([root + (url.pathname === "/" ? "" : url.pathname), root]);
  // Some servers advertise a nonstandard metadata location only in their challenge.
  for (const path of [...paths, null]) {
    let location = path;
    if (!path) {
      const res = await fetch(resource, {
        headers: { Accept: "text/event-stream" },
        signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      await res.body?.cancel();
      if (res.status !== 401) break;
      location = /\bresource_metadata\s*=\s*"([^"]+)"/i.exec(res.headers.get("WWW-Authenticate") || "")?.[1];
      if (!location || paths.has(location) || secure(location).origin !== url.origin) break;
    }
    const metadata = await request(location, signal, null, true);
    if (!metadata) continue;
    const target = secure(metadata.resource);
    if (
      target.origin !== url.origin ||
      target.search ||
      !(resource === target.href || resource.startsWith(target.href.replace(/\/$/, "") + "/"))
    )
      throw Error("OAuth · resource mismatch");
    if (!Array.isArray(metadata.authorization_servers) || !metadata.authorization_servers.length) break;
    const issuer = metadata.authorization_servers[0];
    secure(issuer);
    return issuer;
  }
  throw Error(
    tr("Enter the authorization server issuer manually", "Укажите адрес сервера авторизации вручную"),
  );
}

async function metadataFor(issuer, signal) {
  const url = secure(issuer);
  if (url.search) throw Error("OAuth · invalid issuer");
  const path = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
  const locations = new Set([
    url.origin + "/.well-known/oauth-authorization-server" + path,
    url.origin + "/.well-known/openid-configuration" + path,
    url.origin + path + "/.well-known/openid-configuration",
  ]);
  for (const location of locations) {
    const m = await request(location, signal, null, true);
    if (!m) continue;
    if (m.issuer !== issuer) throw Error("OAuth · issuer mismatch");
    if (
      !Array.isArray(m.code_challenge_methods_supported) ||
      !m.code_challenge_methods_supported.includes("S256")
    )
      throw Error("OAuth · PKCE S256 required");
    if (m.token_endpoint_auth_methods_supported && !m.token_endpoint_auth_methods_supported.includes("none"))
      throw Error(tr("Server does not allow public clients", "Сервер не поддерживает публичные клиенты"));
    for (const target of [m.authorization_endpoint, m.token_endpoint]) {
      if (secure(target).origin !== url.origin)
        throw Error(
          tr(
            "OAuth endpoints must share the issuer origin",
            "Адреса OAuth должны быть на том же сайте, что и issuer",
          ),
        );
    }
    return m;
  }
  throw Error(
    tr("OAuth metadata not found. Check issuer URL.", "Метаданные OAuth не найдены. Проверьте адрес issuer."),
  );
}

export function codeFromCallback(value, redirect, state, issuer, requireIssuer) {
  const result = new URL(value),
    params = result.searchParams;
  if (
    result.origin + result.pathname !== redirect ||
    result.hash ||
    result.username ||
    result.password ||
    params.getAll("state").length !== 1 ||
    params.get("state") !== state ||
    params.getAll("iss").length > 1 ||
    ((requireIssuer || params.has("iss")) && params.get("iss") !== issuer)
  )
    throw Error("OAuth · invalid callback");
  if (params.has("error") || params.getAll("code").length !== 1 || !params.get("code"))
    throw Error(tr("OAuth authorization declined", "В авторизации отказано"));
  return params.get("code");
}
async function exchange(config, grant, signal) {
  const data = await request(
    config.tokenEndpoint,
    signal,
    new URLSearchParams({ client_id: config.clientId, resource: config.resource, ...grant }),
  );
  if (
    typeof data.access_token !== "string" ||
    !data.access_token ||
    data.token_type?.toLowerCase() !== "bearer"
  )
    throw Error("OAuth · Bearer token required");
  const lifetime = Number(data.expires_in);
  return {
    access: data.access_token,
    refresh: data.refresh_token || grant.refresh_token || "",
    expires: Number.isFinite(lifetime)
      ? Date.now() + Math.max(0, lifetime * 1000 - Math.min(30000, lifetime * 100))
      : null,
  };
}
export async function login(address, settings, signal) {
  const resource = endpoint(address),
    { issuer, scope } = settings;
  secure(resource);
  secure(issuer);
  await allow(resource, issuer);
  const m = await metadataFor(issuer, signal);
  const redirect = redirectURL();
  let clientId = settings.clientId;
  if (!clientId) {
    if (!settings.register) throw Error("OAuth · Client ID required");
    if (!m.registration_endpoint || secure(m.registration_endpoint).origin !== secure(issuer).origin)
      throw Error(
        tr(
          "Registration unavailable. Enter a public Client ID.",
          "Регистрация недоступна. Укажите публичный Client ID.",
        ),
      );
    const registered = await request(
      m.registration_endpoint,
      signal,
      JSON.stringify({
        client_name: "Dude Mumblekin",
        redirect_uris: [redirect],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
    );
    if (typeof registered.client_id !== "string" || !registered.client_id || registered.client_secret)
      throw Error("OAuth · public client registration failed");
    clientId = registered.client_id;
  }
  const config = { issuer, clientId, scope, resource, tokenEndpoint: m.token_endpoint };
  const state = nonce(),
    verifier = nonce();
  const challenge = encode(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
  const url = new URL(m.authorization_endpoint);
  for (const [key, value] of Object.entries({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirect,
    resource,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope,
  }))
    if (value) url.searchParams.set(key, value);
  signal.throwIfAborted();
  let callback;
  try {
    callback = await chrome.identity.launchWebAuthFlow({ url: url.href, interactive: true });
  } catch {
    throw Error(tr("Login cancelled or redirect URL rejected", "Вход отменён или адрес возврата отклонён"));
  }
  signal.throwIfAborted();
  const code = codeFromCallback(
    callback,
    redirect,
    state,
    issuer,
    m.authorization_response_iss_parameter_supported,
  );
  const tokens = await exchange(
    config,
    { grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier },
    signal,
  );
  return { config, tokens };
}
export async function accessToken(server, slot, signal) {
  return navigator.locks.request(slot, { signal }, async () => {
    const tokens = (await chrome.storage.session.get(slot))[slot];
    if (!tokens?.access || server.oauth.resource !== server.url) throw expired();
    if (tokens.expires === null || tokens.expires > Date.now()) return tokens.access;
    if (!tokens.refresh) throw expired();
    let fresh;
    try {
      fresh = await exchange(
        server.oauth,
        { grant_type: "refresh_token", refresh_token: tokens.refresh },
        signal,
      );
    } catch (error) {
      signal.throwIfAborted();
      throw expired();
    }
    signal.throwIfAborted();
    if (!(await chrome.storage.session.get(slot))[slot]) throw expired();
    await chrome.storage.session.set({ [slot]: fresh });
    return fresh.access;
  });
}
