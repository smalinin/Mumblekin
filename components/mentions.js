// SPDX-License-Identifier: MPL-2.0
import { $, el, approve } from "./ui.js";
import { pageAddress, snapshot } from "../lib/browser/tab.js";
import { originsFor } from "../lib/browser/network.js";
import { tr } from "../lib/ai/web-client.js";
import { roleAllows } from "../lib/ai/roles.js";

export function mentionAt(value, caret) {
  const match = /(?:^|\s)@([^\s@]*)$/u.exec(value.slice(0, caret));
  if (!match || value.trimStart().startsWith("/")) return null;
  return { start: caret - match[1].length - 1, end: caret, filter: match[1].toLowerCase() };
}

export function mentions(input, cfg, resize, report) {
  const menu = $("mentionMenu"),
    chips = $("tabChips");
  const permitted = () => cfg.enabled.includes("read_current_tab") && roleAllows(cfg, "read_current_tab");
  const access = { permissions: ["tabs"] };
  let selected = [],
    index = 0,
    version = 0;
  function close() {
    version++;
    menu.hidden = true;
    menu.replaceChildren();
    input.removeAttribute("aria-activedescendant");
  }
  function render() {
    $("mentionButton").title = tr("Mention an open tab", "Упомянуть открытую вкладку");
    $("mentionButton").setAttribute("aria-label", $("mentionButton").title);
    $("mentionButton").disabled = !permitted() || $("send").classList.contains("running");
    chips.replaceChildren();
    for (const item of selected) {
      const chip = el("button", "@" + item.title + " ×");
      chip.title = item.address;
      chip.onclick = () => {
        selected = selected.filter((t) => t !== item);
        render();
        input.focus();
      };
      chips.append(chip);
    }
  }
  function highlight(i) {
    index = (i + menu.children.length) % menu.children.length;
    for (const row of menu.children) row.setAttribute("aria-selected", String(row === menu.children[index]));
    const active = menu.children[index];
    input.setAttribute("aria-activedescendant", active.id);
    active.scrollIntoView({ block: "nearest" });
  }
  async function suggest(fromButton = false) {
    close();
    if (!permitted() || $("send").classList.contains("running")) return;
    const token = mentionAt(input.value, input.selectionStart);
    if (!token && !fromButton) return;
    const request = version;
    const granted = await chrome.permissions.contains(access);
    const tabs = granted ? await chrome.tabs.query({ currentWindow: true }) : [];
    if (version !== request) return;
    function option(label, detail, action) {
      const row = el("div");
      row.id = "mention-" + menu.childElementCount;
      row.setAttribute("role", "option");
      row.append(el("b", label), el("small", detail));
      row.onclick = action;
      menu.append(row);
    }
    if (!granted)
      option(
        tr("Allow tab list", "Разрешить список вкладок"),
        tr("Read tab titles and addresses for selection", "Для выбора нужны заголовки и адреса вкладок"),
        async () => {
          close();
          try {
            if (await chrome.permissions.request(access)) {
              input.focus();
              await suggest(true);
            }
          } catch (e) {
            report(e);
          }
        },
      );
    else if (selected.length >= 4) option(tr("Up to four tabs", "До четырёх вкладок"), "", close);
    else
      for (const tab of tabs) {
        const address = pageAddress(tab);
        if (!address || tab.pendingUrl || selected.some((t) => t.id === tab.id)) continue;
        const title = (tab.title || address).slice(0, 180);
        if (token && !(title + " " + address).toLowerCase().includes(token.filter)) continue;
        option(title, address, () => {
          close();
          if (token) input.setRangeText("", token.start, token.end, "end");
          selected.push({ id: tab.id, windowId: tab.windowId, url: tab.url, address, title });
          render();
          resize();
          input.focus();
        });
      }
    if (!menu.childElementCount) option(tr("No matching tabs", "Нет подходящих вкладок"), "", close);
    menu.hidden = false;
    highlight(0);
  }
  $("mentionButton").onclick = () => {
    input.focus();
    suggest(true).catch(report);
  };
  menu.onmousedown = (e) => e.preventDefault();
  input.addEventListener("input", () => suggest().catch(report));
  input.addEventListener("blur", close);
  input.addEventListener("click", close);
  input.addEventListener(
    "keydown",
    (e) => {
      if (menu.hidden || e.isComposing) return;
      if (!["ArrowDown", "ArrowUp", "Enter", "Escape", "Tab"].includes(e.key)) {
        if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) close();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") close();
      else if (e.key === "Enter" || e.key === "Tab") menu.children[index].click();
      else highlight(index + (e.key === "ArrowDown" ? 1 : -1));
    },
    true,
  );
  async function read(signal) {
    const pages = [];
    for (const item of selected) {
      if (!permitted()) throw Error(tr("Enable read_current_tab", "Включите read_current_tab"));
      const verify = async () => {
        signal.throwIfAborted();
        const tab = await chrome.tabs.get(item.id).catch(() => null);
        if (!tab || tab.windowId !== item.windowId || tab.url !== item.url || tab.pendingUrl)
          throw Error(
            tr(
              "Tab changed or closed. Select it again.",
              "Вкладка изменилась или закрыта. Выберите её заново.",
            ),
          );
      };
      await verify();
      if (!(await chrome.permissions.contains(originsFor(item.url))))
        await approve(
          "@ " + tr("Read tab", "Чтение вкладки"),
          item.address,
          item.url,
          cfg.base,
          signal,
          true,
        );
      await verify();
      const [frame] = await chrome.scripting.executeScript({ target: { tabId: item.id }, func: snapshot });
      const result = frame?.result;
      if (!result?.text || result.url !== item.address)
        throw Error(tr("No readable page text", "Нет доступного текста страницы"));
      const page = {
        title: result.title,
        url: result.url,
        text: result.text.slice(0, 12000),
        truncated: result.text.length > 12000,
      };
      await approve(
        "@ " + tr("Share tab", "Передать вкладку"),
        page.title + "\n" + page.url + "\n\n" + page.text,
        undefined,
        cfg.provider === "browser" ? "WebGPU" : cfg.base,
        signal,
      );
      await verify();
      pages.push(page);
    }
    return pages;
  }
  return {
    render,
    close,
    read,
    get count() {
      return selected.length;
    },
    clear() {
      close();
      selected = [];
      render();
    },
  };
}
