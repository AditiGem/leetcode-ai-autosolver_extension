// background.js — MV3 service worker
// Responsibilities:
//   1. Call the configured LLM API (Gemini or Anthropic) with the problem statement to generate a solution.
//   2. Orchestrate the end-to-end flow: fetch problem -> generate code -> fill editor -> run -> submit.
//   3. Manage the "trigger" system (manual / on-failure / streak-protect) via chrome.alarms.

const DEFAULT_SETTINGS = {
  provider: "groq",
  apiKey: "",
  model: "llama-3.3-70b-versatile",
  autoSubmit: false, // safety default: OFF. User must explicitly opt in.
  trigger: "manual", // "manual" | "on-failure" | "streak-protect"
  streakProtectHour: 22, // local hour (0-23) to check streak if trigger === "streak-protect"
  failureThreshold: 2, // number of failed submissions before auto-solve offers to kick in
};

// ---------- Settings ----------
/**
 * Reads persisted settings, merged over defaults.
 * @returns {Promise<typeof DEFAULT_SETTINGS>}
 */
async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

/**
 * Persists a partial settings patch.
 * @param {Partial<typeof DEFAULT_SETTINGS>} partial
 */
async function setSettings(partial) {
  await chrome.storage.sync.set(partial);
}

// ---------- Prompt building ----------
/**
 * Builds the solve prompt sent to whichever LLM provider is configured.
 * Written to work equally well for Gemini and Anthropic — both are plain
 * single-turn text-completion calls, so a shared prompt keeps behavior
 * consistent across providers.
 * @param {{title:string, difficulty:string, description:string, starterCode?:string}} problem
 * @param {string} language
 * @param {string} customInstructions
 * @returns {string}
 */
function buildPrompt(problem, language, customInstructions) {
  return `You are an expert competitive programmer solving a LeetCode problem in ${language}.

Title: ${problem.title} (${problem.difficulty})

Problem statement:
${problem.description}

Starter code:
${problem.starterCode || "(no starter code found, write a complete solution with an appropriate function signature)"}

Output rules (follow all of them exactly):
- Return ONLY raw, directly executable code. No explanations, no commentary, no markdown, no triple backticks, no language tags.
- Preserve the exact existing function/class signature from the starter code so it fits LeetCode's test harness unchanged.
- Do not print or log anything; only implement the required function(s).
- Do not wrap the solution in any extra class or main block beyond what the starter code already defines.
- Optimize for the best achievable time complexity first, then space complexity, without sacrificing correctness.
- Handle edge cases and hidden test cases, not just the visible examples (empty input, boundary values, duplicates, etc.).${customInstructions ? `\n- ${customInstructions}` : ""}

Return only the code.`;
}

// ---------- Shared HTTP helper ----------
/**
 * Performs a JSON POST/GET request and returns the parsed body, throwing a
 * descriptive Error on any non-2xx response or network failure.
 * @param {string} url
 * @param {RequestInit} init
 * @param {string} providerLabel used in error messages, e.g. "Gemini", "Anthropic"
 * @returns {Promise<any>}
 */
async function requestJson(url, init, providerLabel) {
  let res;
  try {
    res = await fetch(url, init);
  } catch (networkErr) {
    throw new Error(`${providerLabel} network error: ${networkErr.message}`);
  }

  const raw = await res.text();
  let parsed = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    // Non-JSON body; fall through and surface the raw text on failure below.
  }

  if (!res.ok) {
    const detail = parsed?.error?.message || parsed?.error || raw || res.statusText;
    switch (res.status) {
      case 401:
        throw new Error(`${providerLabel} API error 401: Invalid API key. Check the key in the extension popup.`);
      case 403:
        throw new Error(`${providerLabel} API error 403: Access denied or quota exceeded. ${detail}`);
      case 404:
        throw new Error(`${providerLabel} API error 404: Model not found. Check the model name in settings. ${detail}`);
      case 429:
        throw new Error(`${providerLabel} API error 429: Rate limit exceeded. Try again shortly.`);
      case 500:
      case 502:
      case 503:
        throw new Error(`${providerLabel} API error ${res.status}: Server error. ${detail}`);
      default:
        throw new Error(`${providerLabel} API error ${res.status}: ${detail}`);
    }
  }

  return parsed;
}

/** Strips leading/trailing markdown code fences the model may add despite instructions. */
function stripCodeFences(text) {
  return text.replace(/^```[a-zA-Z]*\n?/, "").replace(/```$/, "").trim();
}

// ---------- LLM providers ----------
/**
 * Calls the Anthropic Messages API.
 * @param {typeof DEFAULT_SETTINGS} settings
 * @param {string} prompt
 * @returns {Promise<string>} raw generated code
 */
async function callAnthropic(settings, prompt) {
  if (!settings.apiKey) throw new Error("No Anthropic API key configured. Set one in the extension popup.");

  const data = await requestJson(
    "https://api.anthropic.com/v1/messages",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": settings.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: settings.model,
        max_tokens: 2000,
        messages: [{ role: "user", content: prompt }],
      }),
    },
    "Anthropic"
  );

  const text = (data?.content || []).map((b) => b.text || "").join("\n");
  if (!text.trim()) throw new Error("Anthropic API error: empty response from model.");
  return stripCodeFences(text);
}

/**
 * Calls the Groq chat completions API.
 * @param {typeof DEFAULT_SETTINGS} settings
 * @param {string} prompt
 * @returns {Promise<string>} raw generated code
 */
async function callGroq(settings, prompt) {
  if (!settings.apiKey)
    throw new Error("No Groq API key configured.");

  const data = await requestJson(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        model: settings.model,
        messages: [
          {
            role: "user",
            content: prompt,
          },
        ],
        temperature: 0.2,
        max_tokens: 4096,
      }),
    },
    "Groq"
  );

  const text = data.choices?.[0]?.message?.content;

  if (!text)
    throw new Error("Groq API returned an empty response.");

  return stripCodeFences(text);
}

/**
 * Dispatches to the configured provider and returns generated code.
 * @param {{title:string, difficulty:string, description:string, starterCode?:string}} problem
 * @param {string} language
 * @returns {Promise<string>}
 */
async function generateSolution(problem, language) {
  const settings = await getSettings();
  const { customInstructions } = await chrome.storage.sync.get({ customInstructions: "" });
  const prompt = buildPrompt(problem, language, customInstructions);

  switch (settings.provider) {
    case "groq":
      return callGroq(settings, prompt);
    case "anthropic":
      return callAnthropic(settings, prompt);
    default:
      throw new Error(`Unsupported provider: "${settings.provider}"`);
  }
}

// ---------- Orchestration: fetch -> generate -> fill -> (run) -> (submit) ----------
async function sendToTab(tabId, message) {
  const response = await chrome.tabs.sendMessage(tabId, message);
  if (!response || !response.ok) throw new Error(response?.error || "Content script error");
  return response;
}

async function solveCurrentTab(tabId, { autoSubmit } = {}) {
  const settings = await getSettings();
  const shouldSubmit = autoSubmit ?? settings.autoSubmit;

  const { problem } = await sendToTab(tabId, { type: "FETCH_PROBLEM" });
  const { lang } = await sendToTab(tabId, { type: "GET_CURRENT_LANGUAGE" });

  // Map Monaco language id to a human-readable name for the prompt, and try
  // to find a matching starter snippet from LeetCode's codeSnippets list.
  const { langOverride } = await chrome.storage.sync.get({ langOverride: "" });
  const langMap = { python3: "python3", python: "python", javascript: "javascript", typescript: "typescript", java: "java", cpp: "cpp", csharp: "csharp", golang: "go" };
  const langSlug = langOverride || langMap[lang] || lang || "python3";
  const snippet = problem.codeSnippets?.find((s) => s.langSlug === langSlug);
  problem.starterCode = snippet?.code || "";

  const code = await generateSolution(problem, langSlug);
  await sendToTab(tabId, { type: "SET_EDITOR_CODE", code });

  if (shouldSubmit) {
    await sendToTab(tabId, { type: "CLICK_SUBMIT" });
    // Give LeetCode's judge a few seconds, then report result to whoever asked.
    await new Promise((r) => setTimeout(r, 5000));
    const { result } = await sendToTab(tabId, { type: "GET_SUBMIT_RESULT" });
    return { code, submitted: true, result };
  }

  return { code, submitted: false };
}

// ---------- Messages from popup ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === "GET_SETTINGS") {
        sendResponse({ ok: true, settings: await getSettings() });
      } else if (msg.type === "SET_SETTINGS") {
        await setSettings(msg.settings);
        await configureAlarm();
        sendResponse({ ok: true });
      } else if (msg.type === "SOLVE_NOW") {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const result = await solveCurrentTab(tab.id, { autoSubmit: msg.autoSubmit });
        sendResponse({ ok: true, result });
      } else {
        sendResponse({ ok: false, error: `Unknown message type: ${msg.type}` });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err.message });
    }
  })();
  return true;
});

// ---------- Trigger system ----------
const ALARM_NAME = "lc-ai-streak-check";

async function configureAlarm() {
  await chrome.alarms.clear(ALARM_NAME);
  const settings = await getSettings();
  if (settings.trigger !== "streak-protect") return;

  // Fire once a day at the configured hour; the listener below decides
  // whether the streak actually needs protecting.
  const now = new Date();
  const next = new Date();
  next.setHours(settings.streakProtectHour, 0, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);

  chrome.alarms.create(ALARM_NAME, {
    when: next.getTime(),
    periodInMinutes: 24 * 60,
  });
}

async function hasSolvedToday() {
  // Uses LeetCode's public progress API for the logged-in user's recent
  // submissions. Requires the user to be logged in to leetcode.com in the browser.
  try {
    const res = await fetch("https://leetcode.com/api/submissions/?limit=1", { credentials: "include" });
    if (!res.ok) return null; // unknown; don't act on bad data
    const data = await res.json();
    const last = data.submissions_dump?.[0];
    if (!last) return false;
    const lastDate = new Date(last.timestamp * 1000);
    const now = new Date();
    return lastDate.toDateString() === now.toDateString();
  } catch {
    return null;
  }
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  const settings = await getSettings();
  if (settings.trigger !== "streak-protect") return;

  const solvedToday = await hasSolvedToday();
  if (solvedToday) return; // streak already safe, do nothing

  // Notify the user rather than silently acting behind their back — even
  // with auto-submit enabled, a heads-up notification keeps this transparent.
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "LeetCode streak at risk",
    message: settings.autoSubmit
      ? "No submission detected today. Open today's problem tab and the extension will auto-solve it for you."
      : "No submission detected today. Open the extension to generate a solution for today's problem.",
  });
});

chrome.runtime.onInstalled.addListener(() => {
  configureAlarm();
});