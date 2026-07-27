# 🚀 LeetCode AI Auto-Solver (Production Grade)

An enterprise-grade Chrome Extension (Manifest V3) that automatically extracts LeetCode problem details, generates optimal solutions via multi-provider AI integrations, formats code cleanly, and injects it into LeetCode's Monaco Editor while preserving undo history and cursor state.

---

## 🏗️ Extension Architecture & Execution Pipeline

```
┌────────────────────────┐      ┌─────────────────────────┐      ┌────────────────────────┐
│  Popup / Options UI    │ ───► │  Background Worker      │ ───► │  LLM AI Providers      │
│  (Dashboard & Config)  │ ◄─── │  (Engine & Strategy)    │ ◄─── │  (Groq, Gemini, etc.)  │
└────────────────────────┘      └─────────────────────────┘      └────────────────────────┘
                                            │
                                            ▼
                                ┌─────────────────────────┐
                                │  Content Script         │
                                │  (GraphQL + DOM Scraper)│
                                └─────────────────────────┘
                                            │
                                     postMessage Bridge
                                            ▼
                                ┌─────────────────────────┐
                                │  Inject Script          │
                                │  (Page World / Monaco)  │
                                └─────────────────────────┘
```

---

## 🔄 End-to-End Workflow Diagram

```
User Click / Trigger Alarm
            │
            ▼
[ background.js ] Send FETCH_PROBLEM & GET_CURRENT_LANGUAGE to Content Script
            │
            ▼
[ content.js ] ──► (1) Attempt LeetCode GraphQL fetch (with exponential backoff retries)
            │      (2) Fallback to DOM Scraper if GraphQL is blocked or unauthenticated
            │
            ▼
[ background.js ] ──► Formats structured Prompt via PromptBuilder Module
            │     ──► Queries AI Provider (Groq default: llama-3.3-70b-versatile)
            │     ──► Sanitizes AI output (Strips markdown fences, backticks, conversational preamble)
            │     ──► Stores solution in cache & local history tracker
            │
            ▼
[ content.js ] Forward SET_EDITOR_CODE to Inject Script via postMessage
            │
            ▼
[ inject.js ] ──► Waits for window.monaco editor initialization
            ──► Preserves current selection & cursor position
            ──► Applies code replacement via executeEdits & pushUndoStop
            ──► (Optional) Clicks Submit button & returns result banner text
```

---

## 🌟 Key Features & Technical Capabilities

1. **Multi-Provider AI Abstraction Layer**:
   - **Groq** (Default - `llama-3.3-70b-versatile`)
   - **Google Gemini** (`gemini-2.5-flash`)
   - **Anthropic Claude** (`claude-sonnet-4-6`)
   - **OpenAI** (`gpt-4o-mini`)
   - **OpenRouter** (`meta-llama/llama-3.3-70b-instruct`)
   - **DeepSeek** (`deepseek-chat`)

2. **Robust Problem Scraper**:
   - Primary: High-speed GraphQL question fetch with backoff retries.
   - Fallback: Comprehensive DOM Scraper parsing problem title, difficulty tags, description text, and starter code.
   - SPA Navigation Detection: MutationObserver + `popstate`/`hashchange` listeners.

3. **Advanced Monaco Editor Bridge (`inject.js`)**:
   - Polling retry mechanism for dynamic editor initialization.
   - Cursor position & text selection preservation.
   - Undo history stack preservation (`executeEdits` + `pushUndoStop`).
   - Broad language support: Python 3, C++, Java, JavaScript, TypeScript, Go, Rust, Kotlin, Swift.

4. **Production AI Tooling Suite & Automation**:
   - **Single Solution**: Generates clean, directly executable code with zero commentary.
   - **⏩ Solve, Auto-Submit & Next Question**: Automates solving, editor filling, submitting to judge, and navigating to the next problem in a single click.
   - **🔁 Custom Batch Auto-Solver Mode**: Configurable question count $N$ (e.g. 2, 5, 10 problems) to automatically solve, submit, and transition across $N$ consecutive questions automatically.
   - **Multi-Solution Mode**: Returns Brute Force, Better, and Optimal solutions.
   - **Code Review Mode**: Analyzes current editor code for bugs, optimizations, and clean code refactorings.
   - **Code Explanation**: Structured algorithm analysis, time & space complexity, edge case breakdown.
   - **Test Case Generator**: Generates sample cases, boundary conditions, stress tests, and hidden test guesses.

5. **Performance & Security**:
   - AbortController request timeouts & HTTP error code handling (401, 403, 404, 429, 500).
   - In-memory solution caching to minimize API usage.
   - Persistent solution history logger stored in `chrome.storage.local`.
   - Dark & Light mode theme support.

---

## 📁 File Structure & Responsibilities

| File | Context / World | Primary Responsibility |
|---|---|---|
| `manifest.json` | — | Chrome Manifest V3 permissions, service worker, content script rules, host permissions |
| `background.js` | Service Worker | AI Provider Strategy, Prompt Builder, Sanitizer, History Manager, Trigger Alarms |
| `content.js` | Isolated World | GraphQL scraper, DOM fallback scraper, SPA navigation observer, postMessage bridge |
| `inject.js` | Main (Page) World | Direct `window.monaco` manipulation, cursor & undo stack management, submit button trigger |
| `popup.html` / `popup.js` | Extension Popup | Tabbed dashboard UI, provider settings, AI suite actions, history viewer, theme toggle |
| `options.html` / `options.js` | Extension Options | Advanced prompt customization, language overrides, cache management |

---

## ⚡ Setup & Installation

1. **Obtain an API Key**:
   - **Groq (Default):** Create a free key at [console.groq.com](https://console.groq.com) (Key starts with `gsk_...`).
   - **Google Gemini:** Get a key at [Google AI Studio](https://aistudio.google.com/).
   - **Anthropic Claude:** Get a key at [console.anthropic.com](https://console.anthropic.com).
2. **Load Unpacked Extension**:
   - Open Chrome and navigate to `chrome://extensions`.
   - Enable **Developer mode** (toggle in upper right corner).
   - Click **Load unpacked** and select this directory.
3. **Configure Options**:
   - Click the extension icon in the toolbar.
   - Enter your **API Key** in the Settings tab (Groq is configured by default).
   - Click **Save Settings**.
4. **Solve LeetCode Problems**:
   - Open any problem on `leetcode.com/problems/*`.
   - Click **Solve Current Problem Now** in the extension popup.

---

## 🔒 Security & Best Practices

- **API Key Storage**: Stored exclusively in `chrome.storage.sync` (never transmitted except directly to the selected provider's official API endpoint).
- **Output Sanitization**: All AI output is passed through strict sanitization routines to prevent non-code code injection into the editor.
- **Message Validation**: `postMessage` origin and `source` validation between `content.js` and `inject.js`.

