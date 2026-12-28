// SPDX-License-Identifier: MPL-2.0
export function normalizeText(text) {
  const clean = text.split(/\r?\n/).map(line => line.replace(/\s+/gu, " ").trim()).filter(Boolean).join("\n");
  if (!clean) throw Error("watchEmpty");
  if (clean.length > 200000) throw Error("watchLarge");
  return clean;
}

// Keep untrusted markup in a detached template. Do not mount it, follow links
// or execute scripts, including when parsing in Firefox's background page.
export function monitorText(html, selector) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  if (root.querySelector("#challenge-form, #cf-challenge-running, .anomaly-modal"))
    throw Error("watchChallenge");
  root.querySelectorAll("title,script,style,noscript,iframe,object,embed,svg,canvas,template,input,textarea,select,[hidden],[aria-hidden=true]")
    .forEach(node => node.remove());
  let matches;
  try {
    matches = selector ? [...root.querySelectorAll(selector)] : [root];
  } catch {
    throw Error("watchSelector");
  }
  if (!matches.length) throw Error("watchMissing");
  const selected = new Set(matches);
  const blocks = matches.filter(node => {
    for (let p = node.parentElement; p; p = p.parentElement) if (selected.has(p)) return false;
    return true;
  });
  for (const node of root.querySelectorAll("p,div,section,article,li,br,h1,h2,h3,h4,h5,h6,blockquote,pre,tr,td,th,header,footer")) {
    if (node.matches("td, th")) node.after(" ");
    else { node.before("\n"); node.after("\n"); }
  }
  return normalizeText(blocks.map(node => node.textContent).join("\n"));
}

// Store bounded excerpts around the first and last differing characters.
// Common prefixes and suffixes can be much larger than the changed region.
export function difference(before, after) {
  if (before === after || before.replace(/\s+/gu, " ") === after.replace(/\s+/gu, " ")) return null;
  let start = 0, end = 0;
  const limit = Math.min(before.length, after.length);
  while (start < limit && before[start] === after[start]) start++;
  while (end < limit - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  const excerpt = text => {
    const changed = text.slice(start, text.length - end);
    return changed.length > 2400 ? changed.slice(0, 1200) + "\n…\n" + changed.slice(-1200) : changed;
  };
  return {
    prefix: before.slice(Math.max(0, start - 80), start),
    before: excerpt(before), after: excerpt(after),
    suffix: after.slice(after.length - end, after.length - end + 80),
    shortened: Math.max(before.length, after.length) - start - end > 2400,
  };
}
