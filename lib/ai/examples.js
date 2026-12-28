// SPDX-License-Identifier: MPL-2.0
import { tr } from "./web-client.js";
export function exampleGroups() {
  const prompt = (id, tool, en, ru) => ({ id, tool, text: tr(en, ru) });
  return [
    {
      id: "start",
      glyph: "star",
      title: tr("Quick start", "Быстрый старт"),
      items: [
        prompt(
          "summary",
          "read_current_tab",
          "Summarize this page in five points.",
          "Выдели пять главных мыслей на этой странице.",
        ),
        prompt(
          "news",
          "web_search",
          "Search for the latest browser AI news. Cite sources.",
          "Найди свежие новости о браузерных ИИ. Укажи источники.",
        ),
        prompt(
          "link",
          "web_fetch",
          "Read https://example.com/ and explain its purpose.",
          "Прочитай https://example.com/ и объясни назначение сайта.",
        ),
        prompt(
          "create-js-tool",
          "read_js_howto draft_js_tool",
          "Create a reusable JavaScript tool.\nAsk what it should do and what input and output I need if unclear. First call read_js_howto. Use only its documented API. Prepare a draft with draft_js_tool, a synthetic test case and expected output. Explain permissions. Leave execution, saving and activation to me.\nTask: ",
          "Создай свой JS-инструмент.\nЕсли задача, входные данные или результат непонятны, уточни их у меня. Сначала вызови read_js_howto и используй только описанный API. Создай черновик через draft_js_tool с тестовыми данными. Объясни ожидаемый результат и разрешения. Запуск, сохранение и включение оставь мне.\nЗадача: ",
        ),
      ],
    },
    {
      id: "artifacts",
      glyph: "panels-top-left",
      title: tr("Artifacts", "Артефакты"),
      items: [
        prompt("artifact-app", "", "Build a unit converter.\nCreate an interactive HTML app with a swap button and live results for length, mass and temperature.",
          "Сделай конвертер единиц.\nСоздай HTML-приложение для длины, массы и температуры с кнопкой обмена единиц и мгновенным пересчётом."),
        prompt("artifact-chart", "", "Plot an interactive chart.\nCreate an HTML chart with tooltips and a switch between line and bar views. Monthly totals from January to June are 18, 35, 29, 42, 38, 51.",
          "Построй интерактивный график.\nСоздай HTML-график с подсказками и переключением между линией и столбцами. Значения с января по июнь — 18, 35, 29, 42, 38, 51."),
      ],
    },
    {
      id: "reader",
      glyph: "eye",
      title: tr("Reading", "Разбор страницы"),
      items: [
        prompt(
          "facts",
          "read_current_tab",
          "Separate facts from opinions on this page.\nQuote short supporting passages and flag unsupported claims.",
          "Отдели факты от мнений на странице.\nПриведи короткие подтверждающие цитаты и отметь спорные утверждения.",
        ),
        prompt(
          "terms",
          "read_current_tab",
          "Explain the technical terms on this page in plain language.",
          "Объясни простыми словами термины на этой странице.",
        ),
      ],
    },
    {
      id: "research",
      glyph: "search",
      title: tr("Research", "Поиск и проверка"),
      items: [
        prompt(
          "check",
          "read_current_tab",
          "Check the main claim of this article.\nRead the page, search for independent sources, open them and cite your findings.",
          "Проверь главный тезис статьи.\nПрочитай вкладку, найди независимые источники через поиск, открой их и приведи ссылки.",
        ),
        prompt(
          "docs",
          "web_search",
          "Find official documentation for Chrome Side Panel API.",
          "Найди официальную документацию Chrome Side Panel API.",
        ),
      ],
    },
    {
      id: "automation",
      glyph: "panels-top-left",
      title: tr("Browser Automation", "Автоматизация браузера"),
      items: [
        prompt(
          "smartlab-news",
          "open_tab read_current_tab",
          "Open Smart-Lab and summarize the latest news.\nOpen https://smart-lab.ru/ in a new tab, read the page and summarize the latest news with dates where available. Distinguish news from blog opinions.",
          "Открой Smart-Lab и прочитай последние новости.\nОткрой https://smart-lab.ru/ в новой вкладке. Прочитай страницу и дай сводку последних новостей с датами, если они указаны. Отделяй новости от мнений авторов блогов.",
        ),
        prompt(
          "smartlab-post",
          "smartlab_post",
          "Draft a Smart-Lab blog post.\nAsk for my topic and facts first. Prepare a title and Markdown. Use smartlab_post in empty mode. Leave unspecified settings unchanged. Do not accept rules or publish.",
          "Подготовь пост в блог Smart-Lab.\nУточни у меня тему и факты. Подготовь заголовок и текст в Markdown. Вставь через smartlab_post в режиме empty. Не меняй параметры, которых я не указывал. Не принимай правила и не публикуй.",
        ),
        prompt(
          "smartlab-draft",
          "smartlab_comment read_current_tab",
          "Draft a comment on Smart-Lab.\nRead the active article. Prepare a short, relevant comment in the article language. Use smartlab_comment in empty mode. Preserve any existing draft. Never publish or click buttons.",
          "Подготовь комментарий на Smart-Lab.\nПрочитай статью на активной вкладке. Напиши короткий содержательный комментарий по теме. Вставь через smartlab_comment в режиме empty. Сохрани имеющийся черновик. Не нажимай кнопки и не публикуй.",
        ),
        prompt(
          "page-outline",
          "inspect_page",
          "Inspect the controls on this page.\nList the fields and buttons. Do not edit or submit.",
          "Изучи элементы страницы.\nПеречисли поля и кнопки. Ничего не меняй и не отправляй.",
        ),
        prompt(
          "frame-outline",
          "get_frames inspect_frame",
          "Find a form inside a frame.\nInspect the frame tree, then the relevant frames. Report inaccessible frames. Do not change anything.",
          "Найди форму внутри фрейма.\nПосмотри дерево фреймов, изучи подходящие фреймы, укажи недоступные. Ничего не меняй.",
        ),
        prompt(
          "draft-post",
          "get_editor set_editor_content",
          "Prepare a formatted forum post.\nAsk me for the topic and editor format if unclear. Inspect the editor. Insert the draft with headings and a list. Do not click or publish.",
          "Подготовь пост для конференции.\nУточни у меня тему и формат, если они неясны. Найди редактор. Вставь черновик с заголовками и списком. Не нажимай кнопки и не публикуй.",
        ),
        prompt(
          "page-form",
          "get_forms fill_form",
          "Fill a form without submitting.\nInspect the form and ask for missing details. Only fill the values I supplied. Do not submit.",
          "Заполни форму без отправки.\nИзучи поля и уточни недостающие данные. Внеси только переданные мной значения. Не отправляй форму.",
        ),
        prompt(
          "page-tool",
          "inspect_page read_js_howto draft_js_tool",
          "Create a reusable tool for this form.\nInspect the fields. Read read_js_howto, then draft a tool using api.page with fresh IDs and synthetic examples. Do not submit.",
          "Создай JS-инструмент для этой формы.\nИзучи поля. Вызови read_js_howto и сделай черновик с api.page, поиском актуальных ID и тестовыми данными. Без отправки формы.",
        ),
      ],
    },
    {
      id: "javascript",
      glyph: "panels-top-left",
      title: tr("JavaScript sandbox", "Песочница JavaScript"),
      items: [
        prompt(
          "compound-tool",
          "read_js_howto draft_js_tool",
          "Create a compound interest tool.\nRead read_js_howto. Use draft_js_tool to draft compound_interest for annual compounding with amount, rate in percent and years. Return total and profit. Use 1000, 10 and 2 as test inputs. State the expected output. No network.",
          "Создай инструмент расчёта сложного процента.\nИзучи read_js_howto. Через draft_js_tool подготовь compound_interest с ежегодной капитализацией. Входные параметры — сумма, годовая ставка в процентах и срок в годах. Верни итог и прибыль. Для теста возьми 1000, 10 и 2. Напиши ожидаемый результат. Без сети.",
        ),
        prompt(
          "text-tool",
          "read_js_howto draft_js_tool",
          "Create a text statistics tool.\nUse read_js_howto then draft_js_tool. Accept text in args.text, return word and character counts and the five most frequent words. Support English and Russian. Use synthetic input, no network.",
          "Создай инструмент статистики текста.\nВызови read_js_howto, затем draft_js_tool. Принимай текст через args.text. Верни число слов, символов и пять самых частых слов. Учти русский и английский языки. Используй вымышленный пример без сети.",
        ),
        prompt(
          "stats",
          "run_javascript",
          "Calculate mean and median in JavaScript.\nUse run_javascript for [14, 21, 5, 7, 42]. Explain the difference.",
          "Вычисли среднее и медиану в JavaScript.\nИспользуй run_javascript для [14, 21, 5, 7, 42]. Объясни разницу.",
        ),
        prompt(
          "sort",
          "run_javascript",
          "Count word frequencies in JavaScript.\nUse run_javascript on this text: one two two three three three.",
          "Посчитай частоту слов в JavaScript.\nЗапусти run_javascript для текста «один два два три три три».",
        ),
      ],
    },
  ];
}
