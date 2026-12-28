// SPDX-License-Identifier: MPL-2.0
// Runs in the parent document, where Smart-Lab registers TinyMCE 3.
export function smartlabDraft(html, mode, post = null) {
  if (!["https://smart-lab.ru", "https://www.smart-lab.ru"].includes(location.origin) || window !== top)
    return { error: "Open the Smart-Lab article in the active tab." };
  if (post && !/^\/topic\/add\/?$/.test(location.pathname))
    return { error: "Open https://smart-lab.ru/topic/add/" };
  const id = post ? "topic_text" : "form_comment_text";
  const field = document.getElementById(id);
  const editor = window.tinyMCE?.get?.(id) || window.tinymce?.get?.(id);
  if (
    !(field instanceof HTMLTextAreaElement) ||
    !editor?.getBody?.() ||
    editor.isHidden?.() ||
    (editor.getElement && editor.getElement() !== field)
  )
    return {
      error: post
        ? "Open the classic Smart-Lab post editor and sign in."
        : "Open the new comment editor on Smart-Lab and sign in first.",
    };
  const frame = editor.getBody().ownerDocument.defaultView?.frameElement;
  if (frame && !frame.getClientRects().length)
    return { error: "The comment editor is hidden. Open it first." };
  const changes = [];
  if (post) {
    if (!frame || frame !== document.getElementById("topic_text_ifr"))
      return { error: "Unexpected post editor" };
    const controls = [
      ["#topic_title", post.title, "text"],
      ["#blog_id", post.blog, "select-one"],
      ["#topic_forbid_comment", post.comments, "select-one"],
      ["#topic_tags", post.tags?.join(", "), "text"],
      ['input[name="topic_hide_from_index"]', post.hide_from_main, "checkbox"],
    ];
    for (const [selector, requested, type] of controls) {
      if (requested === undefined) continue;
      const node = document.querySelector(selector);
      if (!node || node.type !== type || node.disabled || node.readOnly || node.form !== field.form)
        return { error: "Unavailable field " + selector };
      let value = requested;
      if (type === "select-one") {
        const matches = Array.from(node.options).filter(
          (o) => !o.disabled && o.label.trim() === requested.trim(),
        );
        if (matches.length !== 1)
          return { error: "Unknown or ambiguous option for " + selector + ". Check the dropdown." };
        value = matches[0].value;
      }
      const key = type === "checkbox" ? "checked" : "value";
      if (node[key] === value) continue;
      if (type === "text" && node.value.trim() && mode !== "replace")
        return { error: "Existing draft preserved: " + selector };
      if (
        type === "text" &&
        (value.includes("\n") ||
          value.includes("\r") ||
          (node.maxLength >= 0 && value.length > node.maxLength))
      )
        return { error: "Invalid length or line break: " + selector };
      changes.push({ node, key, value });
    }
  }
  const fragment = (source) => {
    const t = document.createElement("template");
    t.innerHTML = source;
    return t.content;
  };
  const normalize = (source) => fragment(source).textContent.replace(/[\s\u200b\ufeff]+/gu, "");
  const previous = editor.getContent();
  const exists =
    !!normalize(previous) || !!fragment(previous).querySelector("img,object,video,audio,table,hr,embed");
  if (exists && mode === "empty")
    return { error: "Existing draft preserved. Ask the user before appending or replacing." };
  const next = exists && mode === "append" ? previous + "<br>" + html : html;
  try {
    editor.setContent(next);
    editor.save();
    const expected = normalize(next);
    if (!expected || normalize(editor.getContent()) !== expected || normalize(field.value) !== expected)
      return { error: "Text verification failed. Check the draft manually. Do not retry or publish." };
    for (const { node, key, value } of changes) {
      if (!node.isConnected) return { error: "Form changed. Check draft manually." };
      node[key] = value;
      for (const type of ["input", "change"]) node.dispatchEvent(new Event(type, { bubbles: true }));
    }
    if (
      changes.some(({ node, key, value }) => !node.isConnected || node[key] !== value) ||
      normalize(field.value) !== expected
    )
      return { error: "Form verification failed. Review draft manually." };
    frame?.scrollIntoView({ block: "center" });
    return { draft: true, verified: true, published: false };
  } catch {
    return { error: "Check the Smart-Lab draft manually. Do not retry or publish." };
  }
}
