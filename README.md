# Dude Mumblekin for Chrome and Firefox

**English** · [Русский](README.ru.md)

Dude Mumblekin is an AI assistant that runs in your browser’s side panel. Ask questions about a page, search the web, fill forms or create your own JavaScript tools. Run a model in the browser with wllama and WebGPU, or connect to a server that supports the OpenAI Chat Completions API.

The extension uses plain JavaScript. You can load it directly from this repository without Quant Terminal, Vue, a build step or a proxy.

**User guide** · [English](HowTo.md) · [Русский](HowTo.ru.md)

Open **?** in the side panel for the searchable offline guide. It covers roles, memory, skills, page monitoring, scheduled tasks, artifacts, MCP, WebGPU, browser automation and the Python and JavaScript sandboxes.

## Quick start in Chrome

1. Open `chrome://extensions` in Chrome 120 or later and enable **Developer mode**.
2. Click **Load unpacked** and select the directory containing `manifest.json`, either the repository root or the extracted archive.
3. Pin Dude Mumblekin to the toolbar. Open a web page and click the extension icon.
4. Open **Settings** using the gear icon. Select a provider. For local inference in the browser, see **Browser WebGPU**. For a model server, check the base URL. The defaults are `http://127.0.0.1:8080/v1` and `hy4.1-flash`. For another server, enter the URL including `/v1` or its equivalent API root. Use HTTPS for remote servers.
5. Enter an API key if required, after choosing the address. For a LAN server, select Local LLM and enter a base URL such as `http://192.168.1.130:8080/v1`. If a key is required, allow sending it over HTTP to this address only on a trusted network. HTTP sends the key and chat without encryption. Click **Load models** and grant access to the server. If it lacks `GET /models`, enter the model ID manually. Click **Save**.
6. Send a question with the paper plane button or **Ctrl+Enter**. By default, Enter inserts a line break. If you choose Enter in the send shortcut settings, use Shift+Enter for a line break. The red square stops the request. After updating the files, click **Reload** on the extensions page and reopen the panel.

OpenAI, OpenRouter and DeepSeek have preset endpoints. Supply a valid key and a supported model. ChatGPT OAuth is disabled. If the server rejects streaming requests, turn off streaming. For plain chat with a model that lacks function calling, disable all tools.

At the top of Settings, choose the system, light or dark theme and a font size from 10 to 20 px. **Default** restores 13 px. The UI, chat and code use the bundled Inter font with Latin and Cyrillic support. See `fonts/` for the files and license. Appearance changes apply and persist immediately.

## Packaging for Chrome and Firefox

Run either command from the repository root with Python 3.8 or later. The scripts use only the standard library.

```sh
./pack-chrome.sh
./pack-firefox.sh
```

Both scripts write to `dist/` and read the version from `manifest.json`. Running the same script again replaces the archive for that version. Each package includes local assets and the wllama runtime. It excludes model weights, user settings, API keys, chat history, tests and build scripts.

- **Chrome** — extract `dude-mumblekin-<version>-chrome.zip` into a separate directory and load it via `chrome://extensions`.
- **Firefox 154+** — open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select `dude-mumblekin-<version>-firefox.xpi`. The package is unsigned. Reload it after restarting Firefox. Permanent installation in standard Firefox requires Mozilla signing.

The experimental Firefox build uses a [sidebar](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/sidebar_action) and a [background script](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background). The XPI supports the JavaScript and Python sandboxes and custom JS tools. Packaging leaves the source manifest unchanged.

## Author and license

**Author — Sergey Malinin.** The code and documentation are available under the [Mozilla Public License 2.0](LICENSE) (`MPL-2.0`). Sergey Malinin first developed the assistant for the browser edition of Quant Terminal and later adapted it into a standalone extension. The original Quant Terminal had no AI assistant.

Extract the Chrome ZIP or Firefox XPI to inspect the JavaScript, HTML and CSS sources. See [NOTICE](NOTICE) for credits, third-party components and exceptions. The MPL grant excludes the character artwork and separately downloaded model weights.

## Development

- `node tests/core.test.js` runs unit tests on Node.js 22 or later.
- `node tests/scheduler.mjs` tests alarms, reminders, API tasks, cancellation and saved chats with a local model fixture in an isolated Chromium profile.
- `node tests/artifacts.mjs` checks interactive previews, isolation, SVG and chat history in Chromium.
- `node tests/python.mjs` exercises real Pyodide, isolation, charts, approval, cancellation and agent calls in Chromium.
- `node tests/personal.mjs` tests memory, tab references and skills with Chromium and a local mock model.
- `node tests/browser.mjs` runs integration tests from the repository root. Make Playwright and Chromium available to Node. The test uses an isolated profile, a temporary extension copy with test host permissions, a local mock LLM and simulated site responses. It opens the panel as a tab. For manual testing, open the real sidebar with the Chrome toolbar button, review permissions and switch tabs while a preview is open.

The engine and WASM files ship in `vendor/wllama/`. To repackage after updating the terminal’s runtime build, run `node scripts/package-wllama.mjs` from the repository root. The script creates local worker files from a trusted wllama build. The Manifest V3 extension page policy permits WASM compilation and keeps dynamic JavaScript execution disabled. The browser test initializes WASM with the GPU disabled and exercises the tool loop with simulated model responses.

Node.js is needed only for development. Dependency licenses are in `vendor/`, `fonts/` and `icons/`.
