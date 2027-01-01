# LeetCode AI Auto-Solver

A Manifest V3 Chrome extension that extracts LeetCode problem details, sends prompts to a configurable LLM provider, generates coding solutions, and inserts generated code into LeetCode's Monaco editor. It also includes explanation, code review, test generation, multi-solution, history, and batch workflows.

## Features

- Extracts problem statements and relevant page information using page scripts, with a DOM/GraphQL-based extraction flow.
- Supports Groq, Gemini, Claude, OpenAI, OpenRouter, and DeepSeek provider integrations.
- Generates solutions, explains problems/algorithms, reviews current editor code, and generates test cases.
- Supports multiple languages and multi-solution generation.
- Inserts generated code into the Monaco editor.
- Supports auto-submit, next-question navigation, and batch-solving workflows.
- Stores solution history and settings using Chrome extension storage.
- Includes popup settings and a separate advanced options page for custom prompts and extension preferences.

## Screenshots

The popup capture shows the provider/model status, single-problem solving, auto-submit and next-problem workflow, and batch-solving controls.

<p align="center">
  <img src="assets/screenshots/01-extension-popup-and-workflows.webp" width="520" alt="LeetCode AI Auto-Solver extension popup and workflow controls" />
</p>

## Architecture

```text
LeetCode page
    |
    v
Content script — problem extraction and page events
    |
    v
Background service worker — prompts, provider dispatch, workflow control
    |
    v
Configured LLM provider
    |
    v
Generated response
    |
    v
Injected editor bridge — Monaco code insertion / submission interaction
```

## LLM providers

Provider request implementations are present for Groq, Gemini, Claude, OpenAI, OpenRouter, and DeepSeek. Groq has been confirmed in the owner's Chrome testing. The other provider integrations are implemented in the source but have not all been independently live-tested with their own API credentials.

## Testing status

The extension has been tested in Google Chrome with Groq solution generation and Monaco Editor code insertion. The owner has also confirmed that the **auto-submit, next-question, and batch buttons work properly** in their testing.

Other provider integrations and advanced features are implemented in the codebase; this statement does not claim that every provider, problem type, or submission outcome has been exhaustively tested. Programmatic submission interaction is implemented, but acceptance/rejection outcomes remain dependent on LeetCode's response and should be checked in the interface.

## Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/AditiGem/leetcode-ai-autosolver_extension.git
   cd leetcode-ai-autosolver_extension
   ```
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Select **Load unpacked** and choose the folder containing `manifest.json`.
4. Open the extension popup's **Settings** tab and select a provider, model, and API key.
5. Use the Advanced Options page for custom prompts and additional configuration.

## Security and responsible use

- API keys are configured locally through the extension interface and stored using Chrome extension storage; never commit credentials.
- Prompts may send problem text and related context to the selected model provider.
- Review generated code and test it before submission. AI-generated code can be incomplete or incorrect.
- Use automated submission and navigation only in accordance with the platform's applicable rules.

## Main files

| File | Responsibility |
|---|---|
| `manifest.json` | Manifest V3 metadata and permissions |
| `background.js` | Provider requests and workflow orchestration |
| `content.js` | Page extraction and message handling |
| `inject.js` | Monaco editor and page interaction bridge |
| `popup.html` / `popup.js` | Popup controls and provider settings |
| `options.html` / `options.js` | Advanced configuration |

## Author

**AditiGem** — [GitHub](https://github.com/AditiGem)
