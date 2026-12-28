// SPDX-License-Identifier: MPL-2.0
import { tr } from "../ai/web-client.js";
export const originsFor = (url) => ({
  origins: [new URL(url).protocol + "//" + new URL(url).hostname + "/*"],
});
export function modelURL(raw) {
  const url = new URL(raw.trim());
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.hostname.includes("*")
  )
    throw Error(tr("Invalid API address", "Некорректный адрес API"));
  return url.href.replace(/\/+$/, "");
}
export async function request(url, options) {
  const response = await fetch(url, {
    ...options,
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw Error("HTTP " + response.status + " · " + new URL(url).host);
  return response;
}
