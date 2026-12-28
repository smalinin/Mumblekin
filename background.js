// SPDX-License-Identifier: MPL-2.0
// The toolbar click grants activeTab even if the panel is already visible.
const api = globalThis.browser ?? chrome;
api.action.onClicked.addListener((tab) => {
  const opening = api.sidebarAction
    ? api.sidebarAction.open()
    : api.sidePanel.open({ windowId: tab.windowId });
  opening
    .then(() => api.runtime.sendMessage({ type: "refreshTab", windowId: tab.windowId }).catch(() => {}))
    .catch(console.error);
});
