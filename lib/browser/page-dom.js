// SPDX-License-Identifier: MPL-2.0
// Serialized into Chrome's isolated world. References only resolve in this document.
export function pageDOM(op, a) {
  const store = (globalThis.__dudeElements ??= { ids: new WeakMap(), next: 0 });
  const id = (node) => {
    if (!store.ids.has(node)) store.ids.set(node, a.prefix + "e" + ++store.next);
    return store.ids.get(node);
  };
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim().slice(0, 160);
  const sensitive = (n) =>
    n.matches("input[type=password],input[type=file],input[type=hidden]") ||
    /password|passwd|secret|token|otp|one.time|cc-|cvv|cvc|парол|код подтверждения/i.test(
      [
        n.autocomplete,
        n.name,
        n.id,
        n.placeholder,
        n.getAttribute("aria-label"),
        n.labels?.[0]?.innerText,
      ].join(" "),
    );
  const visible = (n) =>
    !n.closest("[hidden],[inert],[aria-hidden=true]") &&
    n.getClientRects().length &&
    n.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const selector =
    "input,textarea,select,button,a[href],form,[contenteditable]:not([contenteditable=false]),[role=button],[role=textbox],.monaco-editor,.CodeMirror,.cm-editor,.ql-editor,.ProseMirror";
  const candidates = [];
  function walk(root) {
    for (const node of root.querySelectorAll("*")) {
      if (node.shadowRoot) walk(node.shadowRoot);
      if (
        node.matches(selector) &&
        !sensitive(node) &&
        visible(node) &&
        !node.parentElement?.closest(".monaco-editor,.CodeMirror,.cm-editor")
      )
        candidates.push(node);
    }
  }
  const editor = (n) =>
    n.matches(".monaco-editor")
      ? "monaco"
      : n.matches(".CodeMirror,.cm-editor")
        ? "codemirror"
        : n.matches(".ql-editor")
          ? "quill"
          : n.matches(".ProseMirror")
            ? "prosemirror"
            : n.matches(".ck-editor__editable")
              ? "ckeditor"
              : n.matches(".mce-content-body")
                ? "tinymce"
                : n.isContentEditable
                  ? "html"
                  : n.matches("textarea")
                    ? /bbcode/i.test(n.className + n.name)
                      ? "bbcode"
                      : "text"
                    : undefined;
  function info(n) {
    const form = n.form || n.closest("form");
    const label = clean(
      n.getAttribute("aria-label") ||
        n.labels?.[0]?.innerText ||
        n.placeholder ||
        n.title ||
        (n.matches("button,a,[role=button]") ? n.innerText : "") ||
        n.name ||
        n.id,
    );
    const dest = n.matches("a")
      ? n.href
      : n.matches("form")
        ? n.action
        : n.formAction && n.hasAttribute("formaction")
          ? n.formAction
          : form?.action;
    let destination;
    try {
      if (dest) {
        const u = new URL(dest);
        destination = u.origin + u.pathname;
      }
    } catch {}
    return {
      id: id(n),
      destination,
      label,
      type: n.matches("input") ? n.type : n.localName,
      role: n.getAttribute("role") || undefined,
      form: form ? id(form) : undefined,
      editor: editor(n),
      disabled: n.matches(":disabled,[aria-disabled=true]"),
      required: !!n.required,
      checked: n.matches("[type=checkbox],[type=radio]") ? n.checked : undefined,
      options: n.matches("select")
        ? Array.from(n.options)
            .slice(0, 60)
            .map((o) => clean(o.label))
        : undefined,
    };
  }
  walk(document);
  if (
    ["inspect_page", "inspect_frame", "get_forms", "wait_for_element", "get_editor"].includes(op) &&
    !a.id
  ) {
    const items = candidates
      .filter((n) => op !== "get_forms" || n.matches("form") || n.form || n.closest("form"))
      .map(info)
      .filter(
        (x) =>
          (op !== "get_editor" || x.editor) &&
          (!a.label || x.label.toLowerCase().includes(a.label.toLowerCase())) &&
          (!a.role || [x.role, x.type].includes(a.role)),
      );
    const start = a.offset || 0;
    const end = start + Math.min(a.limit ?? 80, 80);
    return {
      elements: items.slice(start, end),
      total: items.length,
      offset: start,
      nextOffset: end < items.length ? end : null,
    };
  }
  const n = candidates.find((node) => id(node) === a.id);
  if (!n) return { error: "Element unavailable or protected. Inspect again." };
  const details = info(n);
  if (op === "get_element" || op === "get_editor") return details;
  if (JSON.stringify(details, Object.keys(details).sort()) !== a.expected || details.disabled)
    return { error: "Target changed or disabled. Inspect again." };
  if (op === "scroll_to") {
    n.scrollIntoView({ block: "center" });
    return { scrolled: true };
  }
  if (op === "click_element") {
    if (
      !n.matches("button,a[href],[role=button],input[type=button],input[type=submit]") ||
      (n.matches("a") && !/^https?:/.test(n.href))
    )
      return { error: "Use a visible button or HTTP link" };
    n.click();
    return { clicked: true };
  }
  if (op === "submit_form") {
    if (!n.matches("form")) return { error: "Expected form ID" };
    if (!HTMLFormElement.prototype.checkValidity.call(n)) return { error: "Form validation failed" };
    HTMLFormElement.prototype.requestSubmit.call(n);
    return { submitted: "requested" };
  }
  if (op === "set_editor_content" && !details.editor) return { error: "Expected editor" };
  if (n.readOnly) return { error: "Read-only field" };
  if (op === "set_checkbox") {
    if (!n.matches("input[type=checkbox],input[type=radio]") || (n.type === "radio" && !a.checked))
      return { error: "Expected checkbox or radio" };
    if (n.checked !== a.checked) n.click();
    return { checked: n.checked };
  }
  if (
    op === "set_editor_content" &&
    details.editor &&
    details.editor !== "text" &&
    details.editor !== "bbcode"
  ) {
    n.setAttribute("data-dude-editor", a.marker);
    return { adapter: true };
  }
  let value = a.value;
  if (op === "select_option") {
    if (!n.matches("select")) return { error: "Expected select" };
    const option = Array.from(n.options).find((o) => !o.disabled && (o.label === value || o.value === value));
    if (!option) return { error: "Option missing" };
    value = option.value;
  } else if (
    !n.matches(
      "textarea,input:is([type=text],[type=search],[type=email],[type=url],[type=tel],[type=number],[type=date],[type=time],:not([type]))",
    )
  )
    return { error: "Expected text field" };
  const proto = n.matches("input")
    ? HTMLInputElement.prototype
    : n.matches("select")
      ? HTMLSelectElement.prototype
      : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(n, value);
  for (const type of ["input", "change"]) n.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
  return n.value === value ? { updated: true } : { error: "Site rejected value" };
}

// Only the fixed adapter runs in MAIN. Never evaluate model-supplied scripts here.
export function pageEditor(marker, html, text, source) {
  function find(root) {
    const el = root.querySelector('[data-dude-editor="' + marker + '"]');
    if (el) return el;
    for (const node of root.querySelectorAll("*"))
      if (node.shadowRoot) {
        const child = find(node.shadowRoot);
        if (child) return child;
      }
  }
  const n = find(document);
  if (!n) return { error: "Editor changed" };
  n.removeAttribute("data-dude-editor");
  const tiny = window.tinymce?.get?.(n.id) || window.tinymce?.activeEditor;
  const ck =
    n.ckeditorInstance ||
    Object.values(window.CKEDITOR?.instances || {}).find((e) => e.editable?.()?.$ === n);
  const quill = n.__quill || n.parentElement?.__quill || window.Quill?.find?.(n.parentElement);
  const monaco = window.monaco?.editor?.getEditors?.().find((e) => e.getDomNode() === n);
  const cm = n.cmView?.view || n.querySelector(".cm-content")?.cmView?.view;
  if (monaco) monaco.setValue(source);
  else if (n.CodeMirror) n.CodeMirror.setValue(source);
  else if (cm) cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: source } });
  else if (n.editor?.commands?.setContent) n.editor.commands.setContent(html);
  else if (tiny?.getBody?.() === n) tiny.setContent(html);
  else if (ck?.setData) ck.setData(html);
  else if (quill?.root === n) quill.clipboard.dangerouslyPasteHTML(html, "user");
  else if (n.isContentEditable) {
    n.focus();
    const range = document.createRange();
    range.selectNodeContents(n);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const data = new DataTransfer();
    data.setData("text/html", html);
    data.setData("text/plain", text);
    const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data });
    if (n.dispatchEvent(paste) && !document.execCommand("insertHTML", false, html))
      return { error: "Editor rejected insertion" };
  } else return { error: "Editor API unavailable" };
  return { updated: true, verifyPreview: true };
}
