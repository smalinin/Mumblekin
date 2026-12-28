// SPDX-License-Identifier: MPL-2.0
import { $, el } from "./ui.js";
import { guide } from "../lib/tools/help.js";
import { helpLink, renderMarkdown } from "../lib/ai/markdown.js";

export function attachHowTo() {
  const dialog = $("guide"), body = $("guideBody"), contents = $("guideContents");
  const language = $("guideLanguage"), search = $("guideSearch");
  let index, current = 0, revision = 0;
  const label = (en, ru) => language.value === "ru" ? ru : en;

  function entry(section, snippet) {
    const button = el("button", null, "guideEntry");
    button.append(el("strong", section.title));
    if (snippet) button.append(el("span", snippet));
    button.onclick = () => {
      show(index.sections.indexOf(section));
      body.focus();
    };
    body.append(button);
  }

  function show(position) {
    current = index.sections[position] ? position : 0;
    contents.selectedIndex = current;
    search.value = "";
    body.replaceChildren();
    body.scrollTop = 0;
    const section = index.sections[current];
    if (current) {
      const article = el("article");
      renderMarkdown(article, section.text);
      body.append(article);
    }
    for (const child of index.sections)
      if (child.parent === section) entry(child, child.description);
  }

  async function open(lang, position = 0) {
    const id = ++revision;
    language.value = lang;
    dialog.lang = lang;
    $("guideTitle").textContent = label("User guide", "Руководство");
    search.placeholder = label("Search the guide", "Поиск по руководству");
    search.setAttribute("aria-label", search.placeholder);
    contents.setAttribute("aria-label", label("Contents", "Оглавление"));
    contents.replaceChildren();
    search.value = "";
    search.disabled = true;
    body.textContent = "…";
    if (!dialog.open) dialog.showModal();
    try {
      const result = await guide(lang);
      if (revision !== id) return;
      index = result;
      index.sections.forEach((s, i) => {
        contents.add(new Option(i ? "— ".repeat(Math.max(0, s.level - 2)) + s.title : contents.ariaLabel, i));
      });
      search.disabled = false;
      show(position);
      search.focus();
    } catch (error) {
      if (revision === id) body.textContent = label("Guide unavailable", "Справка недоступна") + " · " + error.message;
    }
  }

  search.oninput = () => {
    const query = search.value.trim();
    if (!query) return show(current);
    contents.selectedIndex = -1;
    body.replaceChildren();
    body.scrollTop = 0;
    for (const hit of index.search(query, index.sections.length)) {
      const section = index.lookup(hit.id);
      entry(section, hit.snippet.startsWith("#") ? section.description : hit.snippet);
    }
    if (!body.childElementCount) body.textContent = label("No matches", "Ничего не найдено");
  };
  search.onkeydown = (event) => {
    if (event.key === "Enter") body.querySelector(".guideEntry")?.click();
  };
  $("howto").onclick = () => open(document.documentElement.lang === "ru" ? "ru" : "en");
  $("guideClose").onclick = () => dialog.close();
  contents.onchange = () => show(contents.selectedIndex);
  language.onchange = () => open(language.value, current);
  document.addEventListener("click", (event) => {
    const match = event.target.closest("a")?.getAttribute("href")?.match(helpLink);
    if (!match) return;
    event.preventDefault();
    open(match[1], Number(match[2]));
  });
}
