// SPDX-License-Identifier: MPL-2.0
export const pageLimit = 2 * 1024 * 1024;
export const urlLimit = 2048;

export function pageURL(raw) {
  if (
    typeof raw !== "string" ||
    raw.length > urlLimit ||
    !/^https:\/\/[^/?#@\\\s]+(?:[/?#]|$)/i.test(raw) ||
    /[\s\\\x00-\x1f]/.test(raw)
  )
    return;
  try {
    const url = new URL(raw);
    const host = url.hostname;
    if (
      url.port ||
      url.username ||
      url.password ||
      !/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/i.test(host) ||
      host
        .split(".")
        .some((part) => !part || part.length > 63 || part.startsWith("-") || part.endsWith("-")) ||
      /\.(localhost|local|internal|home|lan|onion|arpa|invalid|test)$/i.test(host)
    )
      return;
    url.hash = "";
    if (url.href.length <= urlLimit) return url.href;
  } catch {
    // Invalid URL
  }
}

export function pageType(value = "") {
  const type = value.split(";")[0].trim().toLowerCase();
  if (["text/html", "application/xhtml+xml"].includes(type)) return "html";
  if (
    ["text/plain", "text/markdown", "text/csv", "application/json", "text/xml", "application/xml"].includes(
      type,
    ) ||
    type.endsWith("+json")
  )
    return "text";
}

// Preserve the original cell strings, including decimal separators and units.
// Bound expanded spans as well as text so even a small input cannot grow without limit.
function readTables(root) {
  const tables = [];
  let budget = 250000;
  for (const table of root.querySelectorAll("table")) {
    if (tables.length === 20 || budget <= 0) break;
    if (table.querySelector("table") || !table.rows.length) continue;
    const rows = [];
    let headers = 0,
      width = 0,
      truncated = false;
    const pending = [];
    for (const row of table.rows) {
      if (rows.length >= 500 || budget <= 0) {
        truncated = true;
        break;
      }
      const cells = [];
      for (let i = 0; i < pending.length; i++) {
        const span = pending[i];
        if (span && span.left > 0) {
          cells[i] = span.text;
          budget -= span.text.length + 1;
          span.left--;
        }
      }
      let col = 0;
      for (const cell of row.cells) {
        while (cells[col] !== undefined) col++;
        if (col >= 40 || budget <= 0) {
          truncated = true;
          break;
        }
        const full = cell.textContent.replace(/\s+/g, " ").trim();
        const value = full.slice(0, 400);
        if (full.length > 400 || col + cell.colSpan > 40) truncated = true;
        const stop = Math.min(40, col + cell.colSpan);
        for (; col < stop; col++) {
          cells[col] = value;
          budget -= value.length + 1;
          if (cell.rowSpan !== 1)
            pending[col] = {
              text: value,
              left:
                cell.rowSpan === 0
                  ? row.parentElement.rows.length - row.sectionRowIndex - 1
                  : cell.rowSpan - 1,
            };
        }
      }
      if (!cells.length) continue;
      if (
        rows.length === headers &&
        (row.closest("thead") || (row.cells.length && Array.from(row.cells).every((c) => c.tagName === "TH")))
      )
        headers++;
      width = Math.max(width, cells.length);
      rows.push(cells);
    }
    if (!rows.length) continue;
    if (headers === rows.length) headers = 0;
    const columns = Array.from(
      { length: width },
      (_, i) =>
        [
          ...new Set(
            rows
              .slice(0, headers)
              .map((r) => r[i])
              .filter(Boolean),
          ),
        ].join(" / ") || String(i + 1),
    );
    const data = rows.slice(headers).map((row) => columns.map((_, i) => row[i] ?? ""));
    tables.push({
      index: tables.length + 1,
      caption: table.caption?.textContent.trim().slice(0, 160) || "",
      columns,
      rows: data,
      truncated,
    });
  }
  return tables;
}

export function extract(html, tables = false) {
  // A detached template does not run scripts, load images or upgrade custom elements.
  const template = document.createElement("template");
  template.innerHTML = html;
  const doc = template.content;
  const title = (doc.querySelector("title") || doc.querySelector("h1"))?.textContent.trim().slice(0, 240);
  doc
    .querySelectorAll(
      "title,script,style,noscript,iframe,object,embed,svg,canvas,template,nav,footer,aside,form,input,textarea,select,[contenteditable],[hidden],[aria-hidden=true]",
    )
    .forEach((node) => node.remove());

  const parsedTables = tables ? readTables(doc) : undefined;
  const main =
    doc.querySelector("main, [role=main]") ||
    (doc.querySelectorAll("article").length === 1 && doc.querySelector("article")) ||
    doc;
  for (const node of main.querySelectorAll(
    "p,div,section,article,li,br,h1,h2,h3,h4,h5,h6,blockquote,pre,tr,td,th",
  )) {
    if (node.matches("td, th")) node.after(" ");
    else {
      node.before("\n");
      node.after("\n");
    }
  }
  return {
    title,
    tables: parsedTables,

    text: main.textContent
      .replace(/[^\S\n]+/g, " ")
      .replace(/ *\n[ \n]*/g, "\n")
      .trim(),
  };
}
