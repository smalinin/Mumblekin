# Dude Mumblekin user guide

## First conversation

1. Open a public article, click the extension icon and choose **Chat** above the input.
2. Ask “Summarize this tab in three points. Which claims need checking?” Review the tab and the requested action before granting access.
3. For a second source, ask “Compare the article with the official documentation. Link to the sources.” Review the search terms before approving a search.
4. To ask about the extension itself, try “How do I use a local model and change WebGPU streaming?” A model with tool support can search this guide. Open a section link in the answer to check it.

### Reading this guide

Click **?** at the top. Pick a section from Contents or type a keyword such as `WebGPU`, `/compress` or `Smart-Lab`. Choose a result to read that section. Switch English and Russian without changing the chat language. Press Esc to close. Reading and searching the bundled guide works offline without a model.

The assistant can use `get_help_contents` for the outline, `search_help` for excerpts and `read_help_section` for the full text. These tools read only the packaged guide. They do not read tabs or change settings. Like other tool results, excerpts go to your selected model. Guide tools are on by default for all roles. You can turn them off individually in settings.

## Installing in Chrome

1. Open `chrome://extensions` in Chrome 120 or later and enable **Developer mode**.
2. Click **Load unpacked** and select the directory containing `manifest.json`, either the repository root or the extracted archive.
3. Pin Dude Mumblekin to the toolbar. Open a web page and click the extension icon.
4. Open **Settings** using the gear icon. Select a provider. For local inference in the browser, see **Browser WebGPU**. For a model server, check the base URL. The defaults are `http://127.0.0.1:8080/v1` and `hy4.1-flash`. For another server, enter the URL including `/v1` or its equivalent API root. Use HTTPS for remote servers.
5. Enter an API key if required, after choosing the address. For a LAN server, select Local LLM and enter a base URL such as `http://192.168.1.130:8080/v1`. If a key is required, allow sending it over HTTP to this address only on a trusted network. HTTP sends the key and chat without encryption. Click **Load models** and grant access to the server. If it lacks `GET /models`, enter the model ID manually. Click **Save**.
6. Send a question with the paper plane button or **Ctrl+Enter**. By default, Enter inserts a line break. If you choose Enter in the send shortcut settings, use Shift+Enter for a line break. The red square stops the request. After updating the files, click **Reload** on the extensions page and reopen the panel.

OpenAI, OpenRouter and DeepSeek have preset endpoints. Supply a valid key and a supported model. ChatGPT OAuth is disabled. If the server rejects streaming requests, turn off streaming. For plain chat with a model that lacks function calling, disable all tools.

At the top of Settings, choose the system, light or dark theme and a font size from 10 to 20 px. **Default** restores 13 px. The UI, chat and code use the bundled Inter font with Latin and Cyrillic support. See `fonts/` for the files and license. Appearance changes apply and persist immediately.

## Installing in Firefox

**Firefox 154+** — open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select `dude-mumblekin-<version>-firefox.xpi`. The package is unsigned. Reload it after restarting Firefox. Permanent installation in standard Firefox requires Mozilla signing.

## Personalization and roles

### Persistent memory

Click the bookmark beside the composer or enter `/memory`. Add, edit, disable or delete a note. To start with text, enter `/remember I prefer short answers with links` or click the bookmark beside a chat message. Select part of a message first to save just that excerpt. Check the draft and click **Save**. The assistant never writes notes automatically.

Enabled notes go to the model on each regular request, including in new chats after a restart. Models sharing a full API base URL share memory. Browser WebGPU models have a separate shared memory. Temporary chats omit saved notes. Deleting a note prevents future inclusion but cannot remove references already in responses, summaries or provider logs.

By default, each note holds up to 1,500 characters. Enabled notes may contain up to 8,000 characters per endpoint in total. Notes and skills are stored unencrypted in `chrome.storage.local`, separately from chat history. Keep secrets out of both.

In **Settings → Persistent memory**, change either limit, hide note titles in chat, manage notes or turn memory off. Notes that no longer fit are skipped. The optional shared notebook is a separate list for all models. Save the setting before editing that list. Existing endpoint notes remain private to their original scope.

In the Agent role, try “Remember I prefer short answers”. The model can call `save_memory` once per request with an exact quote from your message. Check the note and destination, then approve or deny. Page excerpts and tool results cannot supply the quote. Automatic suggestions are off by default. You can also disable agent proposals entirely.

### Mentioning tabs with @

Type `@` at the start of a word or click **@**. On first use, grant the optional `tabs` permission to list tab titles and addresses. Type part of a title or address, then select with the mouse or ↑/↓ and Enter or Tab. Esc dismisses the menu. By default, add up to four web tabs from the current window. Click a chip to remove it. Enable `read_current_tab` to use mentions.

Try selecting two articles, then ask “Compare the sources and highlight discrepancies.” The extension reads the selected tabs without switching to them. It may request site access first. Review each excerpt before sharing it with the model. Denying a preview cancels the request. If a tab closes or changes address, select it again.

Each excerpt contains up to 12,000 characters of visible main-document text. The model receives the title, URL without query or fragment, and approved excerpt for this request. History records the tab titles. The answer may quote source text. Retrying an earlier message asks for confirmation before proceeding without the original tab attachments or skill.

**Settings → Browser automation** controls mentions, tab count, excerpt length and inclusion of the URL field. Page titles and text may still contain addresses. By default every excerpt requires approval. The optional per-site mode offers an extra approval button for the current chat. Switching chats or saving settings clears these grants.

### Skills

Click the layers button or enter `/skill`. Create a named set of instructions or start with the source comparison example. By default, each skill can contain up to 12,000 characters. Save, edit, disable or delete it in this list. A skill can describe a sequence of steps for the assistant. It grants no permissions and runs no code by itself.

Click an enabled skill or enter `/skill Compare sources` to attach it to the next message. Check the chip above the composer. Click it to remove the skill, or send your request with optional tab references. By default the skill is cleared after sending or starting another chat. The router considers its instructions when selecting tools. The role and confirmation rules still apply.

**Settings → Skills** lets you disable skills, adjust the size and number of active skills (three by default), hide their names in chat or keep manual selections for the chat. The three built-ins cover comparison, summaries and code review. Edit, disable or reset them. Optional keyword matching uses the current request, built-in trigger phrases and skill names of at least three characters. Manual selections take priority.

### Assistant roles

Choose a role above the composer. It takes effect on the next request and persists across new chats and restarts. Switching roles preserves messages and resets temporary chat permissions. You cannot switch roles during a request.

| Role | Capabilities |
| --- | --- |
| Chat | Read the active tab, search the web, fetch pages and consult the extension guide. |
| Researcher | Chat tools plus frame reading, element and form inspection, and screenshots for models with image support. |
| Editor | Researcher tools plus field and editor input and Smart-Lab drafts. You submit forms yourself. Sites may autosave edits. |
| Developer | Researcher tools plus the JS and optional Python sandboxes, API documentation and custom tool creation and execution. Page access from JS is read-only. |
| Agent | All enabled tools, including navigation and browser actions. This is the default. |

Each role can use only tools enabled in Settings. Hover over the tool counter to see the list. Commands and built-in examples follow the selected role.

In the roles section of Settings, choose a role, edit its instructions and save. **Reset role prompt** restores that role’s original text. Editing a prompt cannot grant additional tools. To transfer the active role and its settings, include roles, prompts and tools in the export.

### Model request statistics

The footer shows the last call for WebGPU, local servers and cloud APIs. Hover over **cache** for all steps of the latest request, including compression. Each step reports cached and total input tokens, reuse percentage, new input and output tokens, prompt processing time (pp), generation time (tg) and request duration. Totals cover model calls only, excluding tool execution and approval waits.

**pp** (prompt processing) and **tg** (generation) are in tokens per second. Server measurements take priority. **≈** marks estimates. Streaming **tg** uses the interval between the first and last output fragments, falling back to the full request duration when necessary. Estimated **pp** includes network latency, queue time and any hidden reasoning before the first output. Known cache hits are deducted from the input. **cache** uses only API or engine data. A dash means unavailable data, while 0% means no cache hits. During streaming, incoming data refreshes the display about every three seconds. Until API token counts arrive, estimates use the size of streamed text, reasoning and tool arguments.

### Tool Router

Click the mode next to the tool counter or open the tool routing section in Settings. Routing works with local servers, cloud providers and WebGPU. The extension first checks role restrictions, enabled tools and image support. The router then chooses which tool definitions to send to the model.

| Mode | How tools become available |
| --- | --- |
| **Hybrid** (default) | Local rules select groups from the prompt. The model can request more with `load_tools`. |
| **Hybrid Cache** | Experimental. Keeps the base function list fixed, sends extra schemas in chat and invokes them through `call_tool`. |
| **Tool Search** | The model calls `search_tools` with a query. Local search matches names, descriptions and keywords, adding up to four tools per call. |
| **Groups** | The model requests one or more groups with `load_tools`. |
| **Automatic** | Local rules match English and Russian text and exact tool names. If a tool is missing, clarify the prompt or switch to Hybrid. |
| **Minimal** | Only the base tools. |
| **All** | Send every allowed tool immediately. Useful for models that struggle with incremental tool discovery. |

The base tools are `read_current_tab`, `web_search` and `web_fetch`. Disabled tools are excluded. Roles with no additional tools also omit routing helpers. All roles include `get_help_contents`, `search_help` and `read_help_section` by default, even in Minimal mode.

Groups cover navigation (`navigation`), pages and frames (`inspection`), forms (`forms`), editors (`editors`), Smart-Lab (`smartlab`), the sandbox (`javascript`), tool creation (`development`) and user tools (`custom`). Forms and editors include inspection, and development includes the sandbox, subject to permissions.

In Hybrid mode, “Open the website and fill in the form” selects navigation, inspection and forms immediately. Dynamic loading adds definitions on the next model turn. Each routing call counts toward the tool limit. Actions still require approval. Local selection costs no calls and uses no additional model.

To try **Hybrid Cache**, click the mode beside the tool counter, select **Hybrid Cache** and save. In the Agent role, ask “List open tabs”, then “Which of these tabs belong to the same site?” Enable group retention to reuse schemas between requests. Local selection appends schemas to the model’s copy of your prompt. When more tools are needed, `load_tools` returns new schemas. Calls via `call_tool` use the selected tool’s normal argument and permission checks. The counter includes loaded tools and both helpers. Hover over the counter to see separate counts for native functions and schemas in the conversation.

In **Hybrid Cache**, “Keep selected tools in this chat” also retains recent text calls and results in panel memory. Later requests send them back to the same model. This can improve prefix reuse and follow-up answers about a page, but may increase billed input tokens. This extra history stays out of stored chats and exports. It uses up to roughly a quarter of the context, capped at 1 MiB. Older batches are dropped as a unit when space runs low. Use `/tools reset` to clear it. Switching chats, saving settings, compressing history or reloading the panel also clears it.

After compression, missing schemas are restored. Use `/tools reset` to clear the selection. Compare `cache` using the same model and prompts in separate fresh chats. Gains depend on the engine and chat template. If the model struggles with `call_tool` arguments, switch back to Hybrid.

The counter shows the number of tools sent and the catalog total, including the routing helper when present. Hover to see names and active groups. The routing display setting controls whether collapsed loading events appear in chat.

By default, the chat remembers loaded tools. This helps with follow-up tasks but can increase request size. Use `/tools reset` to clear the set while keeping your messages, or disable tool retention for the chat. Each new chat starts fresh. Direct commands bypass routing and still respect the role and tool switches. Routing settings travel with the roles, prompts and tools export.

### Exporting and importing settings

Memory, skills and their settings (including tab mentions) are separate sections. Memory covers **all** endpoints and the shared notebook, in plain text. Select it explicitly to export or import it. Backups include notes only when importing memory. Imported notes, skills and built-in overrides start disabled. Merge keeps local matches by title and scope or built-in ID. Replace clears the selected collection first. Review and enable entries in settings.

Save changes first. At the top of Settings click **Export settings**, select sections and choose **Download JSON**. You can transfer prompts alone, JS tools alone or several sections in one file.

- **Prompt collection** includes custom groups and prompts, edits to built-in examples and disabled examples.
- **Custom JS tools** includes code, descriptions, parameters, test arguments and timeouts.
- Other sections cover appearance, language, model connections, generation settings, WebGPU profiles, Vision, autosave, compaction, loop protection, Web Search, Web Fetch, built-in tools and automation.

Choose **Import settings**, open a JSON file up to 32 MiB, review the preview and select sections. The model endpoint and built-in tool selection start unchecked. **Merge** matches prompts by ID and tools by name, keeping local edits on conflicts. **Replace** overwrites selected collections or the tool list. Both modes replace other selected sections. The extension asks for confirmation and starts downloading a backup of saved settings before applying changes.

Exports exclude chats, attachments, API key fields, Chrome permissions, trusted domains, model files and caches. **The file is unencrypted.** Check URLs, code, examples and prompts for private information before sharing.

New and replaced JS tools arrive disabled with network and page access off. The extension checks syntax without running the code. Review the code before enabling each tool. Importing built-in tool choices disables sandbox networking and clears trusted domains. Importing model settings or built-in tool choices resets stored page-reading grants. On a new device, enter your API key and reselect local model files.

## WebGPU settings

Select Browser WebGPU under **Connection**. The model, source, main file picker and VRAM estimate remain visible. Expand a heading to change its settings.

- **Vision** appears below the model source for supported models. Enable it to see the projector link and, for local models, the file picker.
- **Memory and context** includes context size, maximum output, KV format and estimated cache size. The heading shows the effective KV format even in Auto mode.
- **Reasoning** includes Thinking or effort level, token budget and reasoning reuse. The heading reflects the budget after applying the output limit.
- **Sampling parameters** selects Auto or manual overrides for the current Thinking mode.
- **Advanced settings** includes streaming interval, local file links and model cache management.

### Advanced WebGPU settings

Each model has its own settings, included in exports. Start with Auto. Changing batch sizes, Flash Attention or CPU threads requires reloading the model into memory.

| Parameter | Usage |
|---|---|
| Batch size | Prompt batch size in tokens. Try reducing 512 to 256 if memory runs low. |
| UBatch size | Physical compute batch size. It cannot exceed Batch size. |
| Flash Attention | Enabled by default. Choose FP16 KV cache to disable it. Q8_0 and Q4_0 require it. |
| CPU threads | WASM worker threads. Multiple threads require shared memory. More threads may not improve speed. |
| Seed | Integer from 0 to 2147483647. Keep the seed, input, tools and settings identical to improve repeatability. Results may still differ. Leave blank for runtime defaults. |
| Auto unload | Off by default. Select 1–120 idle minutes. Requests and tool waits suspend the timer. Chat and model files are preserved. |

After automatic unloading, the model loads on the next request.

## Sampling parameters

Choose a Local LLM or Browser WebGPU model, then open **Settings → Connection → Sampling parameters**. **Auto** uses the local server defaults or the WebGPU model profile. An Auto field leaves that value to the runtime.

Select **Custom** and move a slider or enter a number. This checks the parameter automatically. Uncheck it to restore just that default. **Reset to Auto** clears the current profile. Save your changes.

- **Temperature** adjusts randomness. **Top P** limits cumulative probability, **Top K** limits the candidate count, and **Min P** sets a threshold relative to the most likely token.
- Positive **Presence penalty** discourages previously used tokens. **Repetition penalty** above 1 discourages repetition.

Settings exports include these profiles. Each WebGPU model has separate Thinking ON and OFF profiles. Local servers using the same model ID share a profile. If a server rejects a parameter, uncheck it or return to Auto.

## Browser WebGPU with wllama

All WebGPU models offer 160K, 192K, 224K and 256K. Reduce the context if your model does not support this length or memory is insufficient.

1. Choose **Settings → Connection → Browser WebGPU · wllama**. This mode needs no model server, API key or CORS setup. Click **Check WebGPU**. A hardware adapter with `shader-f16` support is required. Check `chrome://gpu` for diagnostics.
2. Select a model and source. For **Hugging Face**, allow the download hosts on the first save. The extension downloads weights into its own browser profile storage, separate from the copilot cache. The browser may evict them when storage runs low. For a **local file**, choose the matching GGUF file. The extension checks its exact size and signature. Where supported, **Local file** remembers read-only links to the model, PLE and Vision files by default. After restart the browser may ask for permission again. Use **Forget file links** to remove the links for this model. If the file moved or the browser lacks this feature, select the files again or use the optional cache. **Save model in browser cache** is off by default. Enable it for a local file to reuse it after restart. A copy of the model and selected Vision and PLE files takes additional disk space. Turning the option off keeps the copy. To remove it, select **Local file** and click **Delete cached model**. Saved links can also restore files after cache eviction.
3. Check the VRAM estimate for your context length and KV cache. The extension cannot measure available memory. Try 8K or 16K to reduce usage. Thinking and output limits are saved per model. Leave the output field blank for Auto. All WebGPU models default to 128K context. At 64K context or above, Qwen4 and all models with Thinking enabled default to 32,768 output tokens. Other models with Thinking off default to 16,384. A 32K window uses 16,384 tokens.
4. Click **Save and load**. A progress indicator above the composer shows percentages and file sizes. The extension loads the model into GPU memory and warms it up. Wait for **Model ready**. **Save only** defers loading until the first request. The answer appears when generation finishes. The red square stops the worker and releases it. After a response, click **Unload** or close the panel to release VRAM. Clearing the disk cache is a separate action.

**Reasoning budget** appears when WebGPU Thinking is on. Auto (default) leaves the output limit shared between reasoning and the answer. Choose 4K, 8K, 16K, 32K, 48K or Custom (1–65,535 tokens) per model. With an explicit budget, the app reserves 25% of Max output, up to 1,024 tokens, for closing the reasoning block and answering. The displayed budget reflects this cap. For example, try 8K with 16K Max output. Enforcement depends on the model template. If generation stops at the output limit, reduce the budget or increase Max output.

The **⏏** button beside the context meter unloads an idle WebGPU model from memory. It keeps the chat, file links and disk cache. The next request reloads the model.

**[Inkling 2 Mini IQ2_S](https://huggingface.co/ISTA-DASLab/Inkling-2-Mini-GSQ-RCO-GGUF/tree/main)** (8.98 GB) loads from Hugging Face or the local file `Inkling-2-Mini-GSQ-RCO-IQ2_S.gguf`. For images, enable Vision and use `mmproj-Inkling-2-Mini-BF16.gguf` (0.64 GB). Vision is off by default. The default profile uses High reasoning, a 128K context and Q8_0 KV cache. Both `n_batch` and `n_ubatch` are set to 512. The runtime can reduce the internal microbatch to fit working memory. Saved context settings take precedence.

[MedGemma 2 E4B](https://huggingface.co/unsloth/medgemma-2-E4B-it-GGUF) · [MedGemma 2 26B-A4B](https://huggingface.co/AtomicChat/medgemma-2-26B-A4B-it-GGUF)

E4B is available in UD-Q8_K_XL and UD-Q4_K_XL. All MedGemma 2 variants appear at the end of the WebGPU list without ratings. They default to 128K context. For Gemma 4 and MedGemma 2, Auto sets both Batch size and UBatch size to 1024. E4B requests six CPU threads. For local Vision, select the matching BF16 projector from the same repository as the model.

**[Qwen4-35B-A3B GSQ-RCO IQ2_S](https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF)** comes in two variants. [Q2-MSE](https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF/tree/main/Q2-MSE) uses 19.15 GB of disk space and 5.36 GiB of RAM for PLE. [Q1](https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF/tree/main/Q1_0) uses 16.27 GB of disk space and 2.68 GiB of RAM for PLE.

**Qwen4-35B-A3B UD** comes in [IQ1_S](https://huggingface.co/smalinin/Qwen4-35B-A3B-mobile-GGUF/tree/main/IQ1_S) (13.25 GB) and [IQ2_XXS](https://huggingface.co/smalinin/Qwen4-35B-A3B-mobile-GGUF/tree/main/IQ2_XXS) (15.28 GB). Both default to High reasoning and Full reasoning history. For Vision use [mmproj-BF16.gguf](https://huggingface.co/smalinin/Qwen4-35B-A3B-mobile-GGUF/blob/main/mmproj-BF16.gguf) from the UD repository.

Hugging Face downloads the files automatically. For local loading, select both GGUF shards from the same folder. Choose the file ending in `00001-of-00002.gguf` in the first field and `00002-of-00002.gguf` in the second. For GSQ-RCO Vision also select [mmproj-Qwen4-35B-A3B-BF16.gguf](https://huggingface.co/smalinin/Qwen4-35B-A3B-GSQ-RCO-mobile-GGUF/blob/main/mmproj-Qwen4-35B-A3B-BF16.gguf). Tarkh files are incompatible with these profiles.

Under **Memory and context → VRAM profile** choose the memory available to Qwen4. The default is **Standard · 16 GiB** with a 128K context. This profile suits 64–256K. Saved profiles take precedence. Auto uses the wllama profiles for all four variants.

For 160K, 192K and 224K, Qwen4 uses the 256K allocation profile with the selected context length.

| VRAM | Expert placement with MTP on Auto | Auto KV cache |
|---|---|---|
| Economy · 12 GiB | System RAM with a 7 GiB GPU cache at 64K or less and 6 GiB at 128K and 256K. MTP off | Q8_0 through 128K, Q4_0 at 256K |
| Standard · 16 GiB | All experts on GPU, MTP on | Q8_0 through 128K, Q4_0 at 256K |
| Max · 20 GiB | All experts on GPU, MTP on | Q8_0 through 256K |
| Max · 24 GiB | All experts on GPU, MTP on | Q8_0 through 512K, Q4_0 at 1M |

In **Memory and context**, set **Multi-token prediction (MTP)** to **Auto**, **On** or **Off**. Auto enables MTP from 16 GiB. On also works with cached experts. At 12 GiB and 128K, switching MTP on changes the expert cache from 6144 to 5376 MiB and the automatic batch sizes from 512/512 to 256/256. Save and reload the model to apply the profile. MTP may improve generation speed while slowing prompt processing.

PLE stays in system RAM. Built-in MTP proposes up to two tokens per step. The VRAM estimate uses measurements for the selected MTP profile and accounts for optional Vision. With Q8_0 and Q4_0, MTP adds 10% to the KV cache. Leave room for other applications. Select Auto for KV, Batch and UBatch to follow the profile. Manual overrides can increase memory use. For windows below 64K, the 64K profile uses your actual context length.

Choose the Qwen4 level under **Reasoning** or use `/reasoning high`. Use `high` for everyday tasks (default), `xhigh` for complex tasks and `low` for faster replies. Use `/reasoning off` to disable thinking.

Defaults include 128k context (up to 1M on the 24 GiB profile), 32,768 output tokens, an 8,192-token reasoning budget and Q8_0 KV cache. Full mode keeps reasoning and text tool calls with results in memory for the current chat as context permits. Changing system instructions or the tool list may require recomputation. Unloading the model clears the KV cache.

**Reuse reasoning** is saved per WebGPU model. It requires Thinking and a compatible model template.

- **Off**. The model receives the conversation and tool calls without previous reasoning.
- **Tool calls** (default except for Qwen4, Inkling 2 Mini and MiniCPM5) includes reasoning from the current request when returning tool results to the model. A new question starts a new cycle.
- **Full** (default for Qwen4, Inkling 2 Mini and all MiniCPM5 variants) also reuses reasoning from completed replies by the same model in the open chat. Enable it before the conversation. Older blocks are skipped when context is limited. Reloading the app clears this memory. Showing Thinking in the chat is a separate setting.

| Model | Automatic KV format |
| --- | --- |
| MiniCPM5 Q4_K_M | Q8_0 |
| MedGemma 2 E4B, 26B-A4B | Q8_0 |
| Gemma 4 E2B and E4B | FP16 |
| Qwen4-35B-A3B (IQ2-S  ple=Q2-MSE), Qwen4-35B-A3B (IQ2-S  ple=Q1), UD-IQ1_S, UD-IQ2_XXS | Q8_0 / Q4_0 |
| Inkling 2 Mini IQ2_S, Neutrino 2 | Q8_0 |

**WebGPU streaming** in model settings updates the chat every 3 seconds by default. Choose 1 or 5 seconds or turn streaming off. The last batch appears as soon as generation ends. Each model retains its own interval. To compare speeds, repeat the same prompt in new chats with identical context size and Thinking settings.

WebGPU keeps the system instructions stable when the router adds tools. Keep tool selection memory enabled to reuse the same schema order across follow-up questions. Changes to roles, permissions, tools, images or chat history can still reduce KV cache reuse. The percentage applies to the latest model call.

Streaming updates statistics with each batch of reasoning or reply text. When the call ends, the panel shows final statistics such as `pp 245.0 t/s   tg 18.4 t/s   cache 92%` below the composer.

- **pp** measures new input tokens processed per second. **tg** measures output tokens generated per second.
- Hover over **tg** to see the GPU, execution mode, model, context size and actual KV format. Chrome may report only the vendor and GPU architecture.
- **cache** is the fraction of input tokens reused from the KV cache. Hover for cached and total token counts. With Vision enabled, the engine can also reuse matching prompt prefixes containing images.
- The figures cover the latest model call, including intermediate tool steps. A dash means no data is available.

The preliminary WebGPU rating (★, out of 5) uses eight prompts in Copilot at 64K. Tool use accounts for 25%, calculations 20%, follow-up answers 20%, Russian 10%, generation speed 10%, KV cache reuse 5% and reliable completion 10%. The test used simulated market data on an RTX 4090. It did not assess Vision. Check calculations independently.

Use the E2B Vision module (0.99 GB) from the E2B repository with Gemma 4 E2B (3.11 GB). The assistant supports text, six core tools, optional automation and enabled custom tools. Vision is available for Inkling 2 Mini, Qwen4, MedGemma 2, Gemma 4 E2B, E4B and Neutrino 2. Local generation processes chat content inside the browser. Search and Web Fetch still contact external sites with your approval.

## Maya

Maya may list models successfully but reject POST requests with HTTP 403. Add the extension origin to `cors_origins` in the active Maya profile, keeping your other trusted origins.

```json
{
  "cors_origins": [
    "chrome-extension://omcegpabjabllfjhfjeokaopagafmajm"
  ]
}
```

Restart Maya with this profile. Check the origin in extension settings. The public key in the manifest gives the unpacked extension a stable ID. If the ID changes, update the server list. Chrome host permission does not override the server’s own checks.

## Task scheduler

Click the clock in the chat header or enter `/tasks`. Use **+** to start with the text in the composer, or type `/tasks Give me a short English exercise on irregular verbs` to open a prefilled form. Nothing runs until you save or explicitly start a saved task.

1. Choose **Reminder** for a local message with no model request, or **Ask AI** for a standalone prompt sent to the configured API model.
2. Enter a name, text and local start time. Choose once, every 5–43,200 minutes, daily, Monday to Friday or weekly on the selected weekday.
3. Optionally enable desktop notifications and grant permission. Notifications can expose titles and reminder text on the desktop.
4. Save to enable the task. You can run it now without changing the schedule, stop an active request, pause future runs, edit or delete the task. Saving an edit enables the schedule again.

The panel may be closed. The browser and extension must be running. Alarms can be delayed by sleep or browser restrictions. On wake, missed occurrences are combined into one run. An interrupted request is marked in the log and is not automatically retried. Stopping a request cannot undo provider charges.

A badge signals new results. **Recent runs** keeps the last ten entries per task. Each successful AI response is saved as a separate local chat, even if ordinary chat history is off. Deleting the task does not delete these chats. Tasks and reminders are local to the browser profile and are not exported with settings.

Background AI uses the saved API model and address. A change to either pauses the task at its next run. Review and save the task again to use the new model. Session-only keys may need to be reentered after a restart. No keys are copied into tasks. Requests can incur API fees. Each request uses only the task text and time, without page access, tools, live web search, attachments, chat history or personal memory. Browser WebGPU models are unavailable for scheduled inference. Local reminders work with any model.

## Page change monitoring

Click the clock, then the eye icon to watch the current page. You can also enter `/watch` or `/watch https://example.com/news`. If the extension cannot see the tab address, enter a public HTTPS URL manually.

1. Check the URL and name. Remove private query parameters. The extension asks for permission on the selected host. Monitoring does not require an AI model.
2. Leave the selector empty for the page text, or enter a CSS selector such as `main .price` or `#news li`. All matching blocks are compared in document order. **Preview text** shows what a background request can read.
3. Choose the next check and repeat interval. The eye shortcut defaults to hourly checks. Turn on desktop notifications if desired. Save to capture the initial text immediately. Changing the address or selector starts a new history.
4. Use **Check now** to check without shifting the schedule. **Changes and current text** shows the last ten changes as before/after excerpts, plus the latest text. Checks with no changes are silent. A badge and optional notifications signal a change or a new error. Failed requests and missing selectors preserve the last successful text.
5. Pause, resume, edit or delete the task in the scheduler. Deleting a watch removes its local text and changes. Site permission is shared with other extension features and can be revoked in the browser.

The browser must be running, but the chat panel and the watched tab may be closed. The extension fetches the URL without cookies, redirects or page scripts. It compares normalized text, ignoring whitespace-only edits, scripts and styles. Images, styling, authenticated pages and content rendered only by JavaScript are outside this mode. Use the final URL after redirects. Limits are 2 MiB per response and 200,000 extracted characters. The latest text and change history are local to the browser profile and are not sent to a model or exported with settings.

## Retrying and editing messages

Click the circular arrow on a sent message to retry, or the pencil to edit it in place. Press **Send** or your chosen send shortcut. Esc and **Cancel** discard edits. Original images are attached again. The draft at the bottom stays untouched.

If later messages or tool results exist, confirm their removal first. The revised message replaces the original in the same chat. A retry uses the current model and active tab. Actions already performed on websites remain in effect.

You can also repeat `/search`, `/fetch`, `/tables`, `/tab` and `/js`. Older `/js` entries combined code and output, so only newer entries can be retried. The utility commands `/compress` and `/reasoning` are omitted from chat history.

## Large text pastes

Paste at least 1,000 characters or 15 lines to create a compact card above the composer. Click to expand or collapse it. The × in the top-right corner removes only that paste. You can attach several.

The context meter counts each paste in full. When sent, the text appears at its insertion point. Cards exist only while composing. History and exports contain the full text.

## Artifacts in chat

Open **Artifacts** in a new chat or ask “Build an interactive HTML chart of monthly orders (12, 18, 15, 27) with a moving average toggle.” All roles can display artifacts. No model tool call or Python setup is required.

The assistant can return a Markdown code block labelled `html` or `artifact` for a standalone app, or `svg` for a vector chart. Use inline CSS, plain JavaScript, SVG or Canvas. External libraries, network requests and extension APIs are unavailable in the preview.

- **Code** shows the source with a copy button. Review it before clicking **Preview**. Never enter secrets.
- The **Copy code** icon copies the original source even during preview. Preview uses 52% of the panel height. Expand fills the panel. Full screen opens a fresh copy in a dedicated window from the sidebar. In a regular tab it uses native full screen when available. Switching between preview and code preserves the running app. Use **Restart at current size** for charts that only measure the available space on startup. This resets inputs. **Stop** discards its state.
- Chat history stores the source. Opening a chat does not start the app. Download saves the original HTML or SVG. Opening that file outside the extension removes the preview sandbox.

## Images and screenshots

Paste with Ctrl+V, drag a file onto the panel or click **+**. Attach up to four PNG, JPEG or WebP images, each up to 12 MiB. The extension scales the long edge down to at most 1,600 pixels and replaces transparency with white. Click × to remove an image. Sending images alone asks the assistant to describe them.

The camera captures the visible page area. If needed, click the extension icon on the tab to grant access. Drag to crop or keep the full frame. Check for private information before clicking **Add**.

- For server models, click **Load models** and save. The extension checks input format metadata. If the server omits it, enable Vision manually only if you know the model accepts images. The choice is stored per API address and model name. Explicit server restrictions cannot be overridden.
- For Browser WebGPU, enable Vision on Inkling 2 Mini, Qwen4, MedGemma 2, Gemma 4 E2B, E4B or Neutrino 2. Hugging Face downloads the matching `mmproj` with the model. For local inference from disk, select the model files and projector. The Vision checkbox has a link to the matching module.
- The extension checks image support on attachment and again before sending. Images go to the selected model for the current request, including tool steps. Attach them again for analysis in another message. Regular chats keep copies in IndexedDB. Markdown exports embed the image data. Context estimates allow roughly 1,024 tokens per image.

## Commands and context usage

Type `/` at the beginning of a message. The menu filters as you type. Select with the mouse or ↑ and ↓. Tab completes the command, your send shortcut confirms a selection or runs a command with arguments, and Esc closes the menu.

Click the **Reasoning** selector beside the model name in the active tab row to change the level for subsequent requests. The choices depend on the model. Your draft stays in place.

| Command | Action |
| --- | --- |
| `/memory` | View and manage saved notes for the current endpoint. |
| `/remember text` | Review a new memory note before saving. |
| `/skill` or `/skill name` | Manage skills or select one for the next request. |
| `/compress` | Ask the model to summarize older messages. |
| `/reasoning` | Choose and save a reasoning level. Neutrino 2 and Inkling 2 Mini on WebGPU accept `none`, `minimal`, `low`, `medium` (Neutrino default), `high` (Inkling default), `xhigh` and `max`. Other WebGPU models use `on` and `off`. Servers use the configured levels and `default`. |
| `/tools reset` | Clear the chat’s loaded tools without calling the model. |
| `/tab` | Show text from the active tab. |
| `/search query` | Find links with the selected search engine. |
| `/fetch https://example.com/` | Read page text. |
| `/tables https://example.com/` | Extract tables from HTML. |
| `/python np.mean([2, 4, 6])` | Run Python locally after enabling the sandbox. |
| `/js return 6 * 7` | Run code in the sandbox. |

Direct tool commands require the corresponding tool to be enabled. They use the usual approvals and return results directly to you. The model does not receive those results. For tabs, searches and pages, history keeps the command without preview text. For JavaScript it stores code and output.

Above the composer, the meter shows tokens used, window size and percentage used. After a response it shows model-reported usage for the latest request and answer. `≈` marks estimates while typing, during generation or when statistics are unavailable. For the next question, the estimate counts outgoing history, summary, system instructions, tool definitions and draft. It excludes temporary tool results from the previous request.

## MCP client over HTTP

1. Start an MCP server with a [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) endpoint. The extension connects directly. For local testing the URL might be `http://127.0.0.1:8000/mcp`. Use the actual path and port supplied by the server.
2. Open **Settings → MCP servers → Add server**. Enter a unique ID such as `local` (1–16 lowercase Latin letters and digits, starting with a letter), the URL and an authentication method. Choose **None**, **Bearer Token** (without the `Bearer` prefix) or **OAuth 2.1 · PKCE** (see below). Allow access to the site. Use HTTPS for remote servers. Plain HTTP exposes the token and arguments. Query strings, credentials in the URL and redirects are rejected.
3. Click **Connect and list tools**. Expand an alias to review its description and input schema. Check the tools you trust. Changes take effect immediately. New tools and tools with changed descriptions or schemas start disabled.
4. Choose **Agent** and the default **Hybrid** router. For example, if the server advertises `calc`, ask “Use MCP tool mcp-local-calc to add 21 and 21.” The tool group is `mcp`. Minimal routing excludes MCP. Check the URL, tool name and arguments before approving each call. The external server may modify data. The model sees enabled schemas and receives results. Arguments and results may appear in chat history.
5. Use **Refresh / token** to reload the catalog or supply a fresh token. A blank field reuses the current session token. After restarting the browser, enter the token again for authenticated servers. Disable a server to pause use or remove it to clear its entry and stored token. To change the URL, use another ID or remove the old entry first.

Server URLs and catalogs are local to the extension. Tokens use browser session storage. Neither is included in settings exports. No server starts with the extension. If the server requires an allowed origin, check the extension origin in settings. HTTP 401 usually indicates missing or invalid credentials.

The client supports initialization, paginated `tools/list`, `tools/call`, JSON and SSE responses to POST, and session IDs. Tool results include text and structured JSON. Other content is marked as omitted. Results are limited to 32,000 characters, HTTP responses to 2 MiB, discovery to 30 seconds and a call to 60 seconds. Check the server before retrying a timed-out action. No stdio, legacy HTTP+SSE transport, resources, prompts or server-initiated requests.

### MCP sign-in with OAuth 2.1 and PKCE

1. Select **OAuth 2.1 · PKCE** for the MCP server. This uses the browser's Identity API directly, without a proxy. Use HTTPS for the MCP server and issuer. HTTP is allowed only on localhost, 127.0.0.1 and [::1].
2. Click **Find issuer** to read the server’s protected resource metadata. Verify the proposed issuer against the provider’s documentation or enter its exact URL manually. The issuer may differ from the MCP server.
3. For an existing public client, register the **Redirect URL for registration** shown in this browser, then enter the **Client ID**. Chrome and Firefox use different URLs. Alternatively, select **Register a public client automatically** if the issuer supports dynamic registration. This creates a client at the provider. The extension saves its ID after successful connection.
4. Enter any required scopes separated by spaces. Click **Sign in and list tools**, allow access to the sites and sign in in the browser window. Review the tools before enabling them.
5. The extension keeps access and refresh tokens in browser session storage. If a refresh token is issued, it refreshes expired credentials before the next call. A failed operation is never automatically replayed. After restarting the browser, choose **Sign in / refresh**. **Sign out locally** removes tokens and disables this connection. Revoke the grant separately with the provider if needed.

Compatible providers must support public clients, the browser redirect URL, and S256 in OAuth or OpenID discovery metadata. Authorization, token and optional registration endpoints must share the issuer’s origin. Clients requiring a secret are unsupported. This applies to MCP servers only, independently of LLM login. See [MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization), [Chrome Identity](https://developer.chrome.com/docs/extensions/reference/api/identity) and [Firefox Identity](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/identity/launchWebAuthFlow).

## Tools

| Function | Example prompt |
| --- | --- |
| `read_current_tab` | “Read the open article and list the claims worth questioning.” |
| `web_search` | “Find the Chrome Side Panel API documentation and cite your sources.” |
| `web_fetch` | “Read https://example.com/ and explain what the site is for.” |
| `run_python` | “Use Python to calculate the mean and plot a histogram of 14, 21, 5, 7 and 42.” |
| `run_javascript` | “Calculate the median of 14, 21, 5, 7 and 42 in the JS sandbox.” |
| `get_help_contents` | “Which chapters of the guide cover automation?” |
| `search_help` | “Find the instructions for changing the WebGPU streaming interval.” |
| `read_help_section` | “Read the section on page monitoring and explain how to track one block.” |
| `read_js_howto` | “Check the HowTo for ways to pass arguments to custom JS tools.” |
| `draft_js_tool` | “Create a tool that counts word frequencies in text.” |

### Chat permissions

- **Allow once** approves the current call. A chat-wide approval remembers the decision for the operation described above the button.
- Search and Web Fetch approvals are scoped to the origin (protocol, host and port). DuckDuckGo HTTP and tab search use different hosts. Direct commands and model calls require separate approvals.
- Tab reading grants apply to a site. Frame reading also checks the frame origin. You can allow text entry, list selection, scrolling and new Smart-Lab drafts in empty editors until the document changes. Subsequent calls may use different values.
- Switching chats, saving settings or closing the panel resets chat permissions. To clear them manually, use **Settings → Tools → Reset chat permissions**. Chrome site permissions and persistent site reading grants are managed separately.

The model selects a tool. Reading the built-in guide and preparing a JS tool draft happen locally without confirmation. For other actions, review the text, query or URL in the dialog. Denying a request stops it. Chrome may separately request and remember host access. Revoke it in the extension’s browser settings. Switch individual tools off in **Tools**.

- **Active tab.** If you navigate manually during a task, click the extension icon again and resend the request. After approved tool navigation, the agent continues automatically. Reading captures the main document and excludes frames, form fields and editable areas. Other visible text may still contain personal information. Review the preview. Snapshots are limited to 500,000 characters, with up to 12,000 per excerpt. Chrome internal pages and the Chrome Web Store are inaccessible.
- **Search.** Choose the engine in **Settings → Web Search & Web Fetch**. Both `web_search` and `/search` use this choice. A failed search tool call offers a manual search link in chat.
- **Web Fetch.** Supply an HTTPS URL from the current question or a search result from this request. The tool reads up to 2 MiB of HTML or text without cookies, JavaScript execution or redirects. PDFs, authenticated pages and client-rendered sites may be unavailable. Direct IP addresses, local names and the model host are blocked. A permitted hostname could still resolve to an internal address. Approve only trusted destinations.

### Search and manual verification

| Option | Behavior |
| --- | --- |
| DuckDuckGo · auto (default) | Request HTML without cookies. On HTTP 202 or a verification form, offer the same query in a DuckDuckGo tab. Further queries offer a tab immediately until you switch chats, save settings or reload the panel. |
| DuckDuckGo · HTTP | Use a cookie-free request only. Stop if verification is required. |
| DuckDuckGo · tab | Open the regular DuckDuckGo results in a temporary tab. |
| Google · tab | Open Google Search in a temporary tab. |
| Yandex · tab | Open results on `ya.ru`. After verification, wait for the original query to return. |
| Bing · tab | Open `www.bing.com` and extract direct URLs from encoded Bing links. |
| Brave Search · tab | Open `search.brave.com`. Try again later if rate-limited. |

Each call uses a single engine. To test it without calling a model, save settings and enter `/search Mozilla Firefox`. Engines may ignore time, language, region and SafeSearch filters.

Review the address and query before opening the tab. It uses the current Chrome profile, including cookies. The query may appear in browser history and your search account. The extension never switches to another engine automatically.

If a CAPTCHA appears, the extension brings the tab forward and waits up to three minutes. Complete verification manually and leave the query unchanged. Once results appear, the extension extracts titles, links and snippets, closes the temporary tab and resumes. Click the red square to stop waiting. If a layout change or cross-domain redirect prevents extraction, open the results yourself and use `/tab`.

## Browser automation

Click the extension icon on the target page. Under **Settings → Browser Automation**, enable the required functions and save. Automation tools start disabled. New chats show examples for enabled functions.

Start with `inspect_page`, `get_frames`, `inspect_frame`, `get_editor` and `set_editor_content`. Try this prompt.

> Find the post editor on this page and check nested frames. Insert a draft with a heading, list and link. This forum uses BBCode. Stop before publishing.

### Navigation within a single request

Enable **Settings → Browser Automation → open_tab**. Leave `read_current_tab` enabled in **Tools**. Try the example in the browser automation group.

> Open Smart-Lab and read the latest news. Separate news reports from bloggers’ opinions.

For multiple articles, also enable `inspect_page`, `navigate_page` and `go_back`. Ask the assistant to find two article links on the page, open each in turn, read them and compare them. Check the URL at each step. Chrome may request access to the site after opening it. If the domain changes, the extension asks separately for the final destination.

Opening, navigating and switching tabs includes a wait of up to 30 seconds for loading. Navigation clears the previous text snapshot and element IDs. Use `wait_for_element` for controls that appear later. Use the navigation tools to keep the agent in sync when changing pages or tabs.

### Smart-Lab blog posts

Choose the classic editor on the [new post page](https://smart-lab.ru/topic/add/). Enable `smartlab_post` under Browser Automation. In a new chat, select **Draft a Smart-Lab blog post**. Check the fields and text before insertion.

Supply `title` and `content`. The `format` can be `markdown`, `html` or `text`. Optional `blog` and `comments` must match the dropdown labels exactly. Pass an array of 1–7 unique `tags` and a boolean for `hide_from_main`. Omitted fields stay unchanged. Check that the site accepts the tags. The default `mode: "empty"` protects existing drafts. Use `replace` to allow replacement. The tool leaves rule acceptance, preview and publication to you.

### Smart-Lab comments

Sign in, open an article and its new comment editor, then click the extension icon. Enable `smartlab_comment` under Browser Automation. The **Draft a comment on Smart-Lab** example also needs `read_current_tab`. You can ask the assistant to insert text you supply without reading the article.

The tool accepts `content`, `format` (`markdown` by default, `html` or `text`) and `mode`. The `empty` mode fills only a blank editor. For existing drafts, explicitly request `append` or `replace`. Once approved, the extension calls TinyMCE in the parent page, synchronizes `form_comment_text` and verifies the text. Check the formatting and intended recipient before publishing manually.

### Automation tools

| Task | Functions |
| --- | --- |
| Tab structure | `get_frames` lists frame IDs, parents and origins. `inspect_frame` and `read_frame` take a numeric `frame`. The main document has ID 0. |
| Fields and editors | `inspect_page`, `get_forms`, `get_element` and `get_editor` support open shadow roots. For lists, `limit` counts elements (up to 80). For `read_current_tab` and `read_frame` it counts characters (1–12,000). Pass `nextOffset` as `offset` to continue. A value of `null` means the end. |
| Waiting and scrolling | `wait_for_element` searches by label, `wait_for_frame` by ID or origin. Both wait up to five seconds. `scroll_to` brings an element into view. |
| Forms | `fill_field`, `fill_form` (up to 20 fields in sequence), `select_option` and `set_checkbox` for checkboxes or radio buttons. You can approve similar field edits for this document. Cancellation leaves previous edits in place. |
| Formatting | `set_editor_content` replaces the editor contents. Source `format` defaults to Markdown. Text fields accept `markdown`, `html`, `text` or `bbcode` as the `target`. Rich text editors receive sanitized HTML. |
| Actions | `click_element` and `submit_form`. |
| New tab | `open_tab({url})` opens an HTTPS address in a new active tab in the current window and returns its `tabId`. |
| Current tab | `navigate_page({url})` opens an HTTPS address. `go_back()` goes back one page. |
| Loading | `wait_for_page({timeout_ms})` waits for loading to finish and refreshes the snapshot on the next read. The timeout ranges from 500 to 60,000 ms and defaults to 30,000. |
| Listing and switching | `list_tabs()` shows web tabs in the current window, IDs, sites and available titles. The model receives the list after approval. `switch_tab({tabId})` activates a listed tab or one opened by the assistant. |
| Closing | `close_tab({tabId})` closes only tabs created by `open_tab` in the current chat session. Closing the active tab returns to the original. Restoring a chat from history does not restore permission to close tabs. |
| Screenshots | `capture_page` requires Vision. Review the visible area before sharing it. The screenshot is used for this request. |

### Limits and confirmations

- Choose a preferred approval mode for reading. For persistent access, select the site-and-model option in Settings, then confirm that choice for each tool on first use. Resetting reading permissions clears these grants. Chrome manages its own site permissions separately.
- Clicks, checkbox changes, screenshots, navigation, form submission and editor replacement require approval every time. Editing a field can trigger autosave. A button click can publish instantly. Verify the site, button and text before approving. Requesting submission does not guarantee that the site accepted the data.
- Inspection skips text field values and excludes password, hidden and file inputs. Screenshots and visible text can still reveal private information. Require approval for every read on sensitive pages.
- Obtain fresh element IDs within the current request. Inspect again if the tab, document or element changes. Chrome may request host access for third-party frames. Closed shadow roots, browser pages, isolated frames and some editors are inaccessible.
- Adapters support TinyMCE, CKEditor, Quill, TipTap, CodeMirror and Monaco when their instances are accessible. ProseMirror and other editable regions use paste events or browser editing. Sites can reject synthetic events. Review the preview. Markdown-to-BBCode conversion covers basic headings, emphasis, lists, quotes, links and code. Forum dialects vary.

### Page API for custom JS tools

Enable the required automation methods and check **Allow api.page on active tab** in the custom tool editor. This disables sandbox networking. Plain `/js` commands have no page access. **Editor tests act on the real tab.** Each page action still requires the usual approval.

This example takes a string parameter named `title` and requires `inspect_page` and `fill_field`. Adjust the label to match the page.

```js
const fields = await api.page.inspect({ label: "Title" });
if (fields.total !== 1) throw Error("Specify a unique title field");
return await api.page.fill(fields.elements[0].id, args.title);
```

All methods return promises. Use `frames()`, `inspect({frame, label, role})`, `find({frame, label, role})`, `fill(id, value)`, `select(id, value)`, `check(id, checked)`, `click(id)` and `setEditor(id, content, {format, target})`. The generic `call(name, args)` supports enabled automation methods except screenshots, navigation and tab management. Each run allows up to 20 page calls. Approval time counts toward the script timeout. The built-in `read_js_howto` tells the model which methods are available and how to pass arguments.

## Creating JS tools

Start a new chat and select **Quick start → Create a reusable JavaScript tool**. Add your task at the end of the prompt. The JavaScript sandbox group also includes compound interest and text statistics examples.

> Create a tool that takes a principal amount, an annual percentage rate and a term in years. Return the final balance with annual compounding and the interest earned. Test it with 1000, 10 and 2. No network access is needed.

1. A model with function calling reads the local guide via `read_js_howto`. The guide covers parameters, sandbox capabilities, limits, current network access and an example.
2. The model sends code to `draft_js_tool`. The extension checks the parameters, test JSON and syntax. It reports errors to the model so it can revise the draft. A valid draft appears in the chat.
3. Click **Review draft**. Check the code, description and example. **Check syntax** compiles without executing. **Run test** runs the test arguments in a disposable sandbox. Expect a balance of 1,210 and interest of 210 in the example above. Only the editor displays test results.
4. Check **Enable for the model** and click **Save tool**, or save it disabled and enable it later. Changes take effect on the next request. Both testing and calling tools require `run_javascript`.
5. Ask the assistant to use the tool. The first call previews the code and arguments. You can approve repeat calls with different arguments for this version in the current chat. Editing code requires fresh approval. A chat-wide grant for plain `run_javascript` does not extend to custom tools.

In **Settings → Custom JS tools**, create, edit, duplicate, disable or delete tools. Changes are saved immediately in the browser profile’s IndexedDB, separately from chats. Deleting a chat leaves saved tools intact. You can explicitly save tools from temporary chats too.

### HowTo · JS API

Function and parameter names must begin with a lowercase Latin letter. Use lowercase letters, digits and `_`, up to 48 characters. Describe the function and add up to 16 parameters. Set a type (`string`, `number`, `integer` or `boolean`), description and required flag for each. The extension builds the JSON Schema. Strings need at least one non-whitespace character. Omit unused optional fields.

For `square_number`, add a required numeric parameter `n`. Paste the body of an async function into the JavaScript field.

```js
return { square: args.n ** 2 };
```

Enter `{"n":4}` as test arguments. Expect `{"square":16}`. Use `{}` for a function with no parameters.

- Saved tools and their tests receive an `args` object. For a one-off `/js` command, define the data directly in the code.
- Use `return`, `await`, `console.log` and built-in JavaScript objects. Return JSON-compatible values. Scripts have no direct access to the DOM or Chrome APIs. Enable `api.page` separately for page interactions. With approval, the model can also read the tab via `read_current_tab` and pass text as a string argument.
- New tools start with networking off. Requests require HTTPS GET permission in the editor, sandbox network access and an enabled `web_fetch`. The sandbox limits below apply.
- The model sees names, descriptions and schemas for enabled tools. The schema excludes source code and test examples. Draft code, arguments and results can appear in chat history and exports. Keep keys, passwords and personal data out of them.

## Assistant settings

**Max output** defaults to 32,768 tokens for a new local server profile. The local maximum is 262,144 tokens (256K). The limit must be smaller than the context. WebGPU uses automatic limits unless you set a value per model. Select a 128K context to allow 65,536 output tokens in WebGPU.

**Prompt collection.** Groups appear in empty chats. The first line labels the button. Clicking it inserts the whole prompt into the composer. Hide, rename or reset built-in groups and edit or disable individual examples. You can delete your own groups and prompts. Resetting built-ins preserves custom entries. Click **Save** to apply changes.

**Generation → Calls.** Set a budget of 1–512 calls per request, default 64. Every function counts separately, even in a batch. When more calls are needed, stop or double the limit up to 512 for this request. The next message uses your saved setting.

**Chat history and context compaction.** Autosave determines whether new chats are saved or temporary. Turning it off leaves saved chats in history. Automatic compaction starts at 80% context usage by default, or when there is too little space for a reply. The latest 10 messages are retained verbatim when space permits. The summary is capped at 8,192 tokens or a quarter of the context, whichever is smaller. Use `/compress` to apply the same rules manually. The original conversation remains visible. If compaction fails, the previous summary stays in place.

Context is checked before sending a message, after each batch of tool calls and after the final answer. When space runs low, the model summarizes earlier steps for the current request. The original prompt stays intact. Calls and their results are handled together. Compaction never interrupts generation, including Thinking.

Expand **Messages summarized** to read the notes. The `/compress` command works even when automatic compaction is off. If all messages fit in the protected history, a hint appears without a model request.

**Loop protection.** Configure thresholds for repeated text, identical calls, recurring errors and alternating A/B calls. The first detection asks the model to change approach. The next stops execution. Transient server errors allow two additional attempts per request by default. The timeout defaults to 600 seconds. During streaming each batch of data, including reasoning and tool calls, restarts the countdown. Without streaming it covers the entire attempt. Set it between 1 and 21,600 seconds (6 hours) in Loop protection.

**Web Search & Web Fetch.** Set result count, SafeSearch, region, language, date range and up to five search domains. Configure the minimum request interval and retries for temporary errors. The in-memory cache defaults to five minutes for searches and 15 minutes for pages. Switching chats, saving settings or closing the panel clears it. Cached reads require the same permissions.

### Python sandbox in Chrome and Firefox

Open **Settings → Python sandbox**, enable Python and save. Choose **Agent** or **Developer**. This feature is off by default. The XPI bundles the same offline runtime and requires Firefox 154 or newer for isolated sandbox pages.

Run a local command without calling a model. Paste the entire block and send it as one message.

```python
/python values = pd.Series([14, 21, 5, 7, 42])
print(values.describe())
plt.plot(values, marker="o")
plt.axhline(np.mean(values), color="orange")
plt.show()
```

For agent use, ask “Use Python to compare these numbers and draw a chart” and include the numbers. Review the proposed code. You can approve one run or grant permission for subsequent Python scripts in the same chat. Switching chats, saving settings or resetting the permission clears the grant. JavaScript permissions are separate.

- Pyodide 314.0.8 runs Python 3.14.2 with NumPy 2.4.6 (`np`), pandas 3.0.2 (`pd`) and Matplotlib 3.10.8 (`plt`). Files are bundled for offline use. No system Python, proxy or GPU is required.
- Each invocation starts a disposable worker. Variables and files disappear after execution. There is no network, package installation, direct tab or history access. Startup can take several seconds. The execution timeout is 60 seconds by default (1–120), excluding initialization. Use Stop to cancel. Heavy workloads can still exhaust browser memory.
- Use `print` or a final expression. Limits are 16,000 input characters, 16,384 output characters and one PNG plot up to 1 MiB. Agent calls return text to the model. The plot is shown locally. Code, output and plots can appear in saved chats and Markdown exports.

### JavaScript sandbox

The assistant can call `run_javascript`. For a direct calculation without a model, enter this command in chat.

```js
/js const a = [14, 21, 5, 7, 42];
console.log(a.length);
return a.reduce((x, y) => x + y, 0) / a.length;
```

Review the code before running it. Approve once or allow further runs until you switch chats, save settings, revoke permission or close the panel. Direct commands work without an LLM. Code and output remain in the tool message, saved history and exports. When the model calls the tool, it also receives the result.

Each run uses a disposable worker inside an isolated extension page. The worker receives no tab contents, panel DOM, keys or Chrome APIs automatically. Use `return`, `await` and `console.log`. Code is limited to 16,000 characters and output to 8,192. The timeout defaults to 10 seconds and ranges from 100 ms to 30 seconds. Scripts can consume memory and CPU time.

**Networking is off by default.** Enable Web Fetch and **JavaScript sandbox → Network access**. A restricted channel permits up to three HTTPS GET requests per run. Try `/js return await (await fetch("https://example.com/")).text()`. URLs can expose data and domains may resolve to internal networks. With no trusted domains, approve an address once or grant access to that site for the chat. Each tool and custom code revision has its own network grant. Exact trusted hostnames with existing Chrome permission can skip the prompt. Grant only the access you need. The script timer keeps running during approval.

## History and privacy

Open **Chat history and context compression → Show model reasoning** in settings. This option is on by default. When the model returns separate reasoning or a summary, click **Thinking** above the answer or tool call. For streams, the timer measures the interval from the first reasoning fragment to the first reply fragment or the end of generation. Hiding these blocks does not change model reasoning settings. Saved chats retain these blocks. Markdown exports omit them. Turning the option off hides existing blocks and stops saving new ones.

The `webNavigation` permission lets the extension inspect the tab’s frame structure. The extension keeps no navigation log. This permission alone grants no access to third-party frame contents.

Settings live in `chrome.storage.local`. Requests go directly to the model server and external sites.

### API key storage

By default, **Settings → Connection** stores the key in `chrome.storage.session` until the Chrome session ends or the extension reloads.

- To keep a key across restarts, select **Remember API key** and click **Save**. The key is stored **unencrypted** in the current profile’s `chrome.storage.local`. Use this only in a private profile.
- When switching providers, the extension looks up the key by full base URL, including port and path. Models sharing an API endpoint share its key.
- To return to session-only storage, uncheck the option and save. To remove a saved key, click **Delete saved key** and confirm. Removal takes effect immediately. Clear the field and save to erase a session key.
- Settings exports and backups omit the API key field. Keep secrets out of prompts and tool code if you plan to share files.

Chats are stored in the browser profile’s IndexedDB. Open history to resume, rename or delete a conversation or start a temporary chat. Temporary chats stay out of the database. Closing the panel stops active generation. Reopen saved conversations manually. The selected model automatically summarizes long conversations based on an estimated length.

Messages, summaries, JavaScript code and output, tool arguments and Markdown exports may contain quotes, links and search queries. The extension does not separately archive raw page snapshots or complete tool results. The model receives approved excerpts and conversation history. Temporary chats do not control provider logs.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The assistant cannot see a page | Switch to the page and click the extension icon. Browser settings and other protected pages cannot be read. For an iframe, inspect its origin and grant access only if you trust it. |
| A tool is missing | Check the role, enabled tools and Tool Router. Start a new chat or use `/tools reset` after changing the task. |
| No reply from a local server | Check the server address including the API root, model ID, host permission and the server's allowed origins. For HTTP 403, verify the extension origin shown in Settings. |
| No WebGPU output yet | Run Check WebGPU, check memory and model loading progress. The first update can take longer than the streaming interval while the prompt is processed. |
| A task did not run | Check the schedule, recent runs and whether the browser is running. Background model tasks need an API provider. |
