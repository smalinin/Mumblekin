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
  back.onclick = () => dialog.close("cancel");
  input.hidden = !editing;
  input.value = initial ?? "";
  input.oninput = () => (accept.disabled = editing && !input.value.trim());
  input.oninput();
  // Escape otherwise retains the previous action across openings.
  dialog.returnValue = "";
  dialog.showModal();
  if (editing) {
    input.focus();
    input.select();
  } else back.focus();

  return new Promise((resolve) => {
    dialog.onclose = () => {
      dialog.onclose = null;
      const result = editing ? input.value.trim() : true;
      input.value = "";
      resolve(dialog.returnValue === "accept" && result ? result : null);
    };
  });
}
