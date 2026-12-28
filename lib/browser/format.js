// SPDX-License-Identifier: MPL-2.0
import "../../vendor/markdown-it.min.js";
export function formatPost(content, format) {
  const md = globalThis.markdownit({ html: false, breaks: true });
  const source = document.createElement("template");
  const raw =
    format === "markdown"
      ? md.render(content)
      : format === "html"
        ? content
        : md.utils.escapeHtml(content).replace(/\n/g, "<br>");
  source.innerHTML = raw;
  const bb = {
    strong: "b",
    b: "b",
    i: "i",
    em: "i",
    u: "u",
    s: "s",
    del: "s",
    blockquote: "quote",
    pre: "code",
    ul: "list",
    ol: "list=1",
    h1: "b",
    h2: "b",
    h3: "b",
  };
  function convert(node) {
    if (node.nodeType === 3)
      return {
        html: md.utils.escapeHtml(node.data),
        text: node.data,
        bb: node.data.replaceAll("[", "&#91;"),
      };
    const tag = node.localName;
    if (tag === "br") return { html: "<br>", text: "\n", bb: "\n" };
    if (["script", "style", "iframe", "svg", "object", "template"].includes(tag))
      return { html: "", bb: "", text: "" };
    const parts = Array.from(node.childNodes, convert);
    let html = parts.map((p) => p.html).join(""),
      text = parts.map((p) => p.text).join(""),
      body = parts.map((p) => p.bb).join("");
    const url = node.getAttribute?.("href");
    if (tag === "a" && /^https?:\/\/[^\s[\]]+$/i.test(url)) {
      html = '<a href="' + md.utils.escapeHtml(url) + '">' + html + "</a>";
      body = "[url=" + url + "]" + body + "[/url]";
    } else if (
      /^(p|div|b|strong|em|i|u|s|del|ul|ol|li|code|pre|blockquote|h[1-6]|table|tr|th|td|thead|tbody)$/.test(
        tag,
      )
    ) {
      html = "<" + tag + ">" + html + "</" + tag + ">";
      const mark = bb[tag];
      if (mark) body = "[" + mark + "]" + body + "[/" + mark.split("=")[0] + "]";
      if (tag === "li") body = "[*]" + body;
      if (/^(p|div|li|tr|h[1-6])$/.test(tag)) {
        text += "\n";
        body += "\n";
      }
    }
    return { html, text, bb: body };
  }
  return convert(source.content);
}
