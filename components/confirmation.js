// SPDX-License-Identifier: MPL-2.0
import { $, el } from "./ui.js";
import { tr } from "../lib/ai/web-client.js";

// Returns true for confirmation, a trimmed title for edits, or null on cancellation.
export function ask({ title, details = [], action, cancel = tr("Cancel", "Отмена"), initial, danger = false }) {
  const dialog = $("confirmation");
  if (dialog.open) return Promise.resolve(null);
  const input = $("confirmationInput");
  const accept = $("confirmationAccept");
  const back = $("confirmationCancel");
  const editing = initial !== undefined;

  $("confirmationTitle").textContent = title;
  $("confirmationDetails").replaceChildren(...details.map((text) => el("p", text)));
  accept.textContent = action;
  accept.classList.toggle("destructive", danger);
  back.textContent = cancel;
  input.hidden = !editing;
  input.value = initial ?? "";
  input.oninput = () => (accept.disabled = editing && !input.value.trim());
  input.oninput();
  // Resolve before the next opening. The native close event may arrive one frame later.
  return new Promise((resolve) => {
    function finish(result) {
      dialog.oncancel = back.onclick = accept.form.onsubmit = null;
      input.value = "";
      dialog.close();
      resolve(result);
    }
    back.onclick = () => finish(null);
    dialog.oncancel = (event) => {
      event.preventDefault();
      finish(null);
    };
    accept.form.onsubmit = (event) => {
      event.preventDefault();
      if (!accept.disabled) finish(editing ? input.value.trim() : true);
    };
    dialog.showModal();
    if (editing) {
      input.focus();
      input.select();
    } else back.focus();
  });
}
