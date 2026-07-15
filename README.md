# LeetCode AI Auto-Solver (learning project)

A Chrome (MV3) extension that: scrapes the current LeetCode problem → sends it to an LLM
(Google Gemini or Anthropic) → fills the generated code into the Monaco editor → optionally
runs/submits it, with a couple of trigger modes (manual, after N failed attempts, or "protect my
streak").

Built as a learning exercise in extension architecture, isolated-world vs page-world scripting,
LLM API integration, and alarm-based trigger workflows.

> **Heads up:** automated submissions likely conflict with LeetCode's Terms of Service, and a
> streak/stat produced this way isn't a genuine skill signal. Default `autoSubmit` is OFF — the
> extension fills the editor and lets you review/submit. Flip it on only if you understand and
> accept that tradeoff (e.g. a private practice account, not one you show to employers).

## File overview

| File | World | Purpose |
|---|---|---|
| `manifest.json` | — | MV3 config, permissions, content script registration |
| `content.js` | isolated | Scrapes problem via LeetCode GraphQL, bridges messages to `inject.js` |
| `inject.js` | page (MAIN) | Talks to `window.monaco` directly, clicks Run/Submit |
| `background.js` | service worker | Calls the LLM API (Gemini or Anthropic), orchestrates the flow, manages `chrome.alarms` triggers |
| `popup.html/js` | — | Main settings + "Solve current problem now" button |
| `options.html/js` | — | Advanced settings (custom prompt instructions, language override) |

### Why two scripts talk to Monaco via `postMessage`

Content scripts execute in an **isolated world** — they share the DOM with the page but not its
JS globals, so `window.monaco` is `undefined` from `content.js`. `inject.js` is injected as a real
`<script>` tag, so it runs in the page's own world and *can* see `window.monaco`. The two
communicate via `window.postMessage`, which is the standard bridge pattern for this situation.

## Setup

1. **Get an API key:**
   - **Google Gemini (default provider):** go to [Google AI Studio](https://aistudio.google.com/),
     sign in, and generate an API key (starts with `AIza...`).
   - **Anthropic (alternative provider):** get a key from
     [console.anthropic.com](https://console.anthropic.com).
2. **Load the extension unpacked:**
   - Chrome → `chrome://extensions` → enable "Developer mode" (top right) → "Load unpacked" →
     select this folder.
3. **Configure it:** click the extension icon → choose a provider (Gemini is selected by
   default) → paste your API key → set the model (defaults to `gemini-2.5-flash`) → save.
4. **Navigate to a problem:** e.g. `https://leetcode.com/problems/two-sum/` (must be logged in
   to LeetCode for the GraphQL scrape and streak-check to work).
5. Click **"Solve current problem now"** in the popup.

## Debug checklist (things that commonly break)

- **"Monaco editor instance not found"** — Open DevTools on the problem page and run
  `window.monaco` in the console. If `undefined`, LeetCode may have changed how/when the editor
  library attaches to `window`; you may need to poll for it in `inject.js` instead of checking once.
- **GraphQL fields missing / `fetchProblem` throws** — Open the Network tab, reload the problem
  page, find the `graphql` request LeetCode itself makes, and diff its query against the one in
  `content.js`. LeetCode occasionally renames/removes fields.
- **Run/Submit buttons don't click** — Inspect the actual button in DevTools and check its
  `data-e2e-locator` attribute still matches `console-run-button` / `console-submit-button`.
  If LeetCode changed it, update the values in `inject.js`.
- **Nothing happens when clicking "Solve now"** — Open the service worker console
  (`chrome://extensions` → your extension → "service worker" link) to see `background.js` errors,
  and the page console for `content.js`/`inject.js` errors.
- **Gemini API errors** — `background.js` surfaces the HTTP status in the popup: `401` means an
  invalid key, `403` usually means quota/access issues on your Google AI Studio project, `404`
  means the model name doesn't exist (check spelling, e.g. `gemini-2.5-flash`), `429` means you're
  rate-limited. Confirm `host_permissions` in `manifest.json` includes
  `https://generativelanguage.googleapis.com/*`.
- **Anthropic API errors** — Same status-code handling applies; confirm `host_permissions`
  includes `https://api.anthropic.com/*` and that your key has quota.
- **Streak-protect notification never fires** — `chrome.alarms` minimum granularity is roughly
  a minute; check `chrome://extensions` → service worker console for alarm scheduling logs, and
  confirm `hasSolvedToday()` isn't silently returning `null` because the submissions API call failed
  (it requires an active LeetCode session cookie).

## Suggested extensions if you keep building this

- Poll `chrome.alarms` more granularly and re-check streak status closer to midnight using the
  `streakGraceMinutes` option (currently stored but not yet wired into alarm timing — a good next
  exercise).
- Add a diff view in the popup showing the LLM's solution before filling the editor.
- Track pass/fail history locally so `on-failure` trigger mode can count consecutive fails per
  problem (currently the setting exists but the counting logic isn't implemented yet — another
  good exercise: listen for submission results via `inject.js` and increment a counter in
  `chrome.storage.local`).
