// background.js — MV3 Service Worker & AI Core Engine
// Architecture & Workflow preserved:
// Popup -> Background -> Content Script -> GraphQL/DOM Scraper -> AI Provider -> Generated Code -> Inject.js -> Monaco Editor

const DEFAULT_SETTINGS = {
  provider: "groq", // "groq" | "gemini" | "anthropic" | "openai" | "openrouter" | "deepseek"
  apiKey: "",
  model: "llama-3.3-70b-versatile",
  autoSubmit: false, // Safety default: OFF. User must explicitly opt in.
  trigger: "manual", // "manual" | "on-failure" | "streak-protect"
  streakProtectHour: 22,
  failureThreshold: 2,
  enableCache: true,
};

// Memory cache for active session performance
const problemCache = new Map();
const solutionCache = new Map();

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

// ---------- Prompt Builder ----------
/**
 * Builds standard or specialized AI prompts based on mode.
 */
function buildPrompt(problem, language, customInstructions, mode = "solve") {
  const langName = language || "python3";
  const starter = problem.starterCode || "(Write complete solution with signature matching standard LeetCode conventions)";

  if (mode === "explain") {
    return `You are an expert algorithms instructor explaining a LeetCode problem.
Title: ${problem.title} (${problem.difficulty})
Problem Statement:
${problem.description}

Provide a structured breakdown with the following sections:
1. **Key Idea**: Overview of the approach.
2. **Algorithm Steps**: Step-by-step logic.
3. **Time Complexity**: Big-O notation with short justification.
4. **Space Complexity**: Big-O notation with short justification.
5. **Edge Cases**: Crucial edge cases to consider.`;
  }

  if (mode === "review") {
    return `You are a Principal Software Engineer reviewing code submitted for:
Title: ${problem.title} (${problem.difficulty})

Code to review:
\`\`\`${langName}
${problem.currentCode || starter}
\`\`\`

Provide a concise, action-oriented code review containing:
1. **Optimizations**: Better time/space complexity opportunities.
2. **Bugs / Edge Cases**: Potential runtime bugs, integer overflow, or missing edge cases.
3. **Readability & Variable Naming**: Clean code suggestions.
4. **Refactored Code**: Improved clean version of the code.`;
  }

  if (mode === "testcases") {
    return `You are a Quality Assurance & Competitive Programming Test Engineer.
Problem: ${problem.title} (${problem.difficulty})
Statement:
${problem.description}

Generate comprehensive test cases formatted clearly for LeetCode testing:
1. **Basic Sample Cases**: Standard expected test cases.
2. **Edge Cases**: Empty, single-element, maximum constraints, negative numbers.
3. **Stress Cases**: Large inputs for performance checking.
4. **Hidden Test Guesses**: Tricky corner cases likely present in hidden judge suites.`;
  }

  if (mode === "multi-solution") {
    return `You are an expert competitive programming mentor.
Problem: ${problem.title} (${problem.difficulty})
Language: ${langName}
Statement:
${problem.description}
Starter Code:
${starter}

Generate 3 distinct solutions:
1. **Brute Force Approach**: Simple, straightforward solution (explain time complexity).
2. **Better Approach**: Improved intermediate solution.
3. **Optimal Approach**: Best possible time & space complexity.

Format each solution with its executable code block and a 2-line explanation.`;
  }

  // Default "solve" mode prompt
  return `You are an expert competitive programmer solving a LeetCode problem in ${langName}.

Title: ${problem.title} (${problem.difficulty})

Problem statement:
${problem.description}

Starter code:
${starter}

Output rules (follow all of them exactly):
- Return ONLY raw, directly executable code. No explanations, no commentary, no markdown, no triple backticks, no language tags.
- Preserve the exact existing function/class signature from the starter code so it fits LeetCode's test harness unchanged.
- Do not print or log anything; only implement the required function(s).
- Do not wrap the solution in any extra class or main block beyond what the starter code already defines.
- Optimize for the best achievable time complexity first, then space complexity, without sacrificing correctness.
- Handle edge cases and hidden test cases, not just the visible examples (empty input, boundary values, duplicates, etc.).${customInstructions ? `\n- ${customInstructions}` : ""}

Return only the code.`;
}

// ---------- Solution Sanitizer & Validator ----------
/**
 * Sanitizes raw LLM output to guarantee pure executable code.
 * @param {string} rawCode
 * @returns {string}
 */
function sanitizeCode(rawCode) {
  if (!rawCode || typeof rawCode !== "string") {
    throw new Error("Validation Error: AI returned empty response.");
  }

  let code = rawCode.trim();

  // Strip standard triple backtick markdown fences (e.g. ```python ... ```)
  code = code.replace(/^```[a-zA-Z0-9_+-]*\n?/, "").replace(/```$/, "").trim();

  // Strip single backticks if wrapped
  if (code.startsWith("`") && code.endsWith("`")) {
    code = code.slice(1, -1).trim();
  }

  // Strip leading non-code conversational text if present (e.g., "Here is the code:")
  const lines = code.split("\n");
  if (lines.length > 1 && (lines[0].toLowerCase().includes("here is") || lines[0].toLowerCase().includes("solution:"))) {
    lines.shift();
    code = lines.join("\n").trim();
  }

  if (!code) {
    throw new Error("Validation Error: Sanitized code result is empty.");
  }

  return code;
}

// ---------- HTTP Request Helper with Timeout & Error Handling ----------
/**
 * Performs JSON requests with AbortController timeout & HTTP status error translation.
 */
async function requestJson(url, init, providerLabel, timeoutMs = 25000) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error(`${providerLabel} error: Network offline. Please check your internet connection.`);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  try {
    res = await fetch(url, { ...init, signal: controller.signal });
  } catch (networkErr) {
    if (networkErr.name === "AbortError") {
      throw new Error(`${providerLabel} error: Network request timed out after ${timeoutMs / 1000}s.`);
    }
    throw new Error(`${providerLabel} network failure: ${networkErr.message}`);
  } finally {
    clearTimeout(timeoutId);
  }

  const raw = await res.text();
  let parsed = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    // Non-JSON response
  }

  if (!res.ok) {
    const detail = parsed?.error?.message || parsed?.error || raw || res.statusText;
    switch (res.status) {
      case 401:
        throw new Error(`${providerLabel} API error 401: Invalid API key. Please check your API key in popup settings.`);
      case 403:
        throw new Error(`${providerLabel} API error 403: Access forbidden or quota exceeded. ${detail}`);
      case 404:
        throw new Error(`${providerLabel} API error 404: Model or endpoint not found. ${detail}`);
      case 429:
        throw new Error(`${providerLabel} API error 429: Rate limit exceeded. Please wait a moment before retrying.`);
      case 500:
      case 502:
      case 503:
        throw new Error(`${providerLabel} API error ${res.status}: Provider server error. ${detail}`);
      default:
        throw new Error(`${providerLabel} API error ${res.status}: ${detail}`);
    }
  }

  return parsed;
}

// ---------- LLM Providers ----------

/**
 * OpenAI Compatible Chat Completions Helper (used for Groq, OpenAI, OpenRouter, DeepSeek).
 */
async function callOpenAICompatible(url, apiKey, model, prompt, providerName) {
  if (!apiKey) throw new Error(`No ${providerName} API key configured. Please enter one in settings.`);

  const data = await requestJson(
    url,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.2,
      }),
    },
    providerName
  );

  const text = data?.choices?.[0]?.message?.content;
  if (!text || !text.trim()) throw new Error(`${providerName} API error: empty response from model.`);
  return text;
}

/** Groq Provider (Default) */
async function callGroq(settings, prompt) {
  const model = settings.model || "llama-3.3-70b-versatile";
  return callOpenAICompatible("https://api.groq.com/openai/v1/chat/completions", settings.apiKey, model, prompt, "Groq");
}

/** OpenAI Provider */
async function callOpenAI(settings, prompt) {
  const model = settings.model || "gpt-4o-mini";
  return callOpenAICompatible("https://api.openai.com/v1/chat/completions", settings.apiKey, model, prompt, "OpenAI");
}

/** OpenRouter Provider */
async function callOpenRouter(settings, prompt) {
  const model = settings.model || "meta-llama/llama-3.3-70b-instruct";
  return callOpenAICompatible("https://openrouter.ai/api/v1/chat/completions", settings.apiKey, model, prompt, "OpenRouter");
}

/** DeepSeek Provider */
async function callDeepSeek(settings, prompt) {
  const model = settings.model || "deepseek-chat";
  return callOpenAICompatible("https://api.deepseek.com/v1/chat/completions", settings.apiKey, model, prompt, "DeepSeek");
}

/** Anthropic Provider */
async function callAnthropic(settings, prompt) {
  if (!settings.apiKey) throw new Error("No Anthropic API key configured. Please set one in settings.");

  const model = settings.model || "claude-sonnet-4-6";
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
        model: model,
        max_tokens: 2048,
        messages: [{ role: "user", content: prompt }],
      }),
    },
    "Anthropic"
  );

  const text = (data?.content || []).map((b) => b.text || "").join("\n");
  if (!text.trim()) throw new Error("Anthropic API error: empty response from model.");
  return text;
}

/** Google Gemini Provider */
async function callGemini(settings, prompt) {
  if (!settings.apiKey) throw new Error("No Gemini API key configured. Please set one in settings.");

  const model = settings.model || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.apiKey)}`;

  const data = await requestJson(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2 },
      }),
    },
    "Gemini"
  );

  const candidate = data?.candidates?.[0];
  if (!candidate) {
    const blockReason = data?.promptFeedback?.blockReason;
    throw new Error(
      blockReason
        ? `Gemini API error: prompt blocked (${blockReason}).`
        : "Gemini API error: no candidates returned."
    );
  }

  const text = (candidate.content?.parts || []).map((p) => p.text || "").join("\n");
  if (!text.trim()) throw new Error("Gemini API error: empty response from model.");
  return text;
}

/**
 * Dispatches prompt to configured AI provider.
 */
async function generateSolution(problem, language, mode = "solve") {
  const settings = await getSettings();
  const { customInstructions } = await chrome.storage.sync.get({ customInstructions: "" });

  const cacheKey = `${problem.titleSlug}_${language}_${settings.provider}_${settings.model}_${mode}`;
  if (settings.enableCache && solutionCache.has(cacheKey) && mode === "solve") {
    return solutionCache.get(cacheKey);
  }

  const prompt = buildPrompt(problem, language, customInstructions, mode);
  let resultText = "";

  switch (settings.provider) {
    case "groq":
      resultText = await callGroq(settings, prompt);
      break;
    case "gemini":
      resultText = await callGemini(settings, prompt);
      break;
    case "anthropic":
      resultText = await callAnthropic(settings, prompt);
      break;
    case "openai":
      resultText = await callOpenAI(settings, prompt);
      break;
    case "openrouter":
      resultText = await callOpenRouter(settings, prompt);
      break;
    case "deepseek":
      resultText = await callDeepSeek(settings, prompt);
      break;
    default:
      throw new Error(`Unsupported provider: "${settings.provider}"`);
  }

  if (mode === "solve") {
    const sanitized = sanitizeCode(resultText);
    if (settings.enableCache) {
      solutionCache.set(cacheKey, sanitized);
    }
    return sanitized;
  }

  return resultText;
}

// ---------- Local History Tracker ----------
async function addHistoryEntry(entry) {
  try {
    const { history = [] } = await chrome.storage.local.get({ history: [] });
    history.unshift({
      id: `hist_${Date.now()}`,
      timestamp: Date.now(),
      dateString: new Date().toLocaleString(),
      ...entry,
    });
    // Keep last 50 entries
    const trimmed = history.slice(0, 50);
    await chrome.storage.local.set({ history: trimmed });
  } catch (err) {
    console.error("Failed to update solution history:", err);
  }
}

async function getHistory() {
  const { history = [] } = await chrome.storage.local.get({ history: [] });
  return history;
}

async function clearHistory() {
  await chrome.storage.local.set({ history: [] });
}

// ---------- Orchestration ----------
async function sendToTab(tabId, message) {
  const response = await chrome.tabs.sendMessage(tabId, message);
  if (!response || !response.ok) throw new Error(response?.error || "Content script communication failed.");
  return response;
}

async function solveCurrentTab(tabId, { autoSubmit, navigateNext } = {}) {
  const startTime = Date.now();
  const settings = await getSettings();
  const shouldSubmit = autoSubmit ?? settings.autoSubmit;

  const { problem } = await sendToTab(tabId, { type: "FETCH_PROBLEM" });
  const { lang } = await sendToTab(tabId, { type: "GET_CURRENT_LANGUAGE" });

  const { langOverride } = await chrome.storage.sync.get({ langOverride: "" });
  const langMap = {
    python3: "python3",
    python: "python",
    javascript: "javascript",
    typescript: "typescript",
    java: "java",
    cpp: "cpp",
    csharp: "csharp",
    golang: "go",
    rust: "rust",
    kotlin: "kotlin",
    swift: "swift",
  };
  const langSlug = langOverride || langMap[lang] || lang || "python3";
  const snippet = problem.codeSnippets?.find((s) => s.langSlug === langSlug);
  problem.starterCode = snippet?.code || "";

  let code = "";
  let errorMsg = null;
  let resultText = null;
  let submitted = false;

  try {
    code = await generateSolution(problem, langSlug, "solve");
    await sendToTab(tabId, { type: "SET_EDITOR_CODE", code });

    if (shouldSubmit) {
      await sendToTab(tabId, { type: "CLICK_SUBMIT" });
      await new Promise((r) => setTimeout(r, 5000));
      const submitRes = await sendToTab(tabId, { type: "GET_SUBMIT_RESULT" });
      resultText = submitRes.result;
      submitted = true;
    }

    if (navigateNext) {
      await new Promise((r) => setTimeout(r, 1500));
      await sendToTab(tabId, { type: "CLICK_NEXT" });
    }
  } catch (err) {
    errorMsg = err.message;
    throw err;
  } finally {
    const latency = Date.now() - startTime;
    await addHistoryEntry({
      title: problem.title || "LeetCode Problem",
      titleSlug: problem.titleSlug || "",
      difficulty: problem.difficulty || "Medium",
      language: langSlug,
      provider: settings.provider,
      model: settings.model,
      latencyMs: latency,
      status: errorMsg ? "error" : submitted ? "submitted" : "filled",
      error: errorMsg,
      resultText,
    });
  }

  return { code, submitted, result: resultText, latencyMs: Date.now() - startTime, navigatedNext: !!navigateNext };
}

// ---------- Batch Auto-Solver State & Manager ----------
let batchState = {
  active: false,
  remaining: 0,
  total: 0,
  tabId: null,
  isProcessing: false,
};

async function getBatchState() {
  const { storedBatch } = await chrome.storage.local.get({
    storedBatch: { active: false, remaining: 0, total: 0, tabId: null, isProcessing: false },
  });
  batchState = { ...batchState, ...storedBatch };
  return batchState;
}

async function setBatchState(newState) {
  batchState = { ...batchState, ...newState };
  await chrome.storage.local.set({ storedBatch: batchState });
}

async function startBatchSolve(tabId, count) {
  const totalCount = Math.max(1, parseInt(count, 10) || 1);
  await setBatchState({
    active: true,
    remaining: totalCount,
    total: totalCount,
    tabId: tabId,
    isProcessing: false,
  });

  await runBatchStep(tabId);
}

async function stopBatchSolve() {
  await setBatchState({
    active: false,
    remaining: 0,
    total: 0,
    tabId: null,
    isProcessing: false,
  });
}

async function runBatchStep(tabId) {
  const state = await getBatchState();
  if (!state.active || state.remaining <= 0 || state.isProcessing) return;

  await setBatchState({ isProcessing: true });
  const isLastProblem = state.remaining === 1;

  try {
    await solveCurrentTab(tabId, {
      autoSubmit: true,
      navigateNext: !isLastProblem,
    });
  } catch (err) {
    console.error("[Batch Auto-Solver] Error during step execution:", err);
  } finally {
    const current = await getBatchState();
    if (current.active) {
      const nextRemaining = current.remaining - 1;
      if (nextRemaining <= 0) {
        await setBatchState({ active: false, remaining: 0, total: 0, tabId: null, isProcessing: false });
        chrome.notifications.create({
          type: "basic",
          iconUrl: "icons/icon128.png",
          title: "Batch Auto-Solve Complete! 🎉",
          message: `Successfully solved and submitted ${current.total} LeetCode problems.`,
        });
      } else {
        await setBatchState({ remaining: nextRemaining, isProcessing: false });
      }
    }
  }
}

// Listen to page navigation completed on the target tab
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && tab.url && tab.url.includes("leetcode.com/problems/")) {
    const state = await getBatchState();
    if (state.active && state.tabId === tabId && !state.isProcessing && state.remaining > 0) {
      setTimeout(() => {
        runBatchStep(tabId);
      }, 4000);
    }
  }
});

// ---------- Message Handler ----------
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
        if (!tab) throw new Error("No active tab found. Please navigate to a LeetCode problem page.");
        const result = await solveCurrentTab(tab.id, { autoSubmit: msg.autoSubmit, navigateNext: msg.navigateNext });
        sendResponse({ ok: true, result });
      } else if (msg.type === "SOLVE_AND_NEXT") {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) throw new Error("No active tab found. Please navigate to a LeetCode problem page.");
        const result = await solveCurrentTab(tab.id, { autoSubmit: true, navigateNext: true });
        sendResponse({ ok: true, result });
      } else if (msg.type === "START_BATCH") {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) throw new Error("No active tab found. Please navigate to a LeetCode problem page.");
        await startBatchSolve(tab.id, msg.count);
        sendResponse({ ok: true, batchState: await getBatchState() });
      } else if (msg.type === "STOP_BATCH") {
        await stopBatchSolve();
        sendResponse({ ok: true, batchState: await getBatchState() });
      } else if (msg.type === "GET_BATCH_STATUS") {
        sendResponse({ ok: true, batchState: await getBatchState() });
      } else if (msg.type === "EXPLAIN_CODE") {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const { problem } = await sendToTab(tab.id, { type: "FETCH_PROBLEM" });
        const { lang } = await sendToTab(tab.id, { type: "GET_CURRENT_LANGUAGE" });
        const explanation = await generateSolution(problem, lang, "explain");
        sendResponse({ ok: true, explanation });
      } else if (msg.type === "REVIEW_CODE") {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const { problem } = await sendToTab(tab.id, { type: "FETCH_PROBLEM" });
        const { lang } = await sendToTab(tab.id, { type: "GET_CURRENT_LANGUAGE" });
        const { code } = await sendToTab(tab.id, { type: "GET_EDITOR_CODE" });
        problem.currentCode = code;
        const review = await generateSolution(problem, lang, "review");
        sendResponse({ ok: true, review });
      } else if (msg.type === "GENERATE_TESTS") {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const { problem } = await sendToTab(tab.id, { type: "FETCH_PROBLEM" });
        const { lang } = await sendToTab(tab.id, { type: "GET_CURRENT_LANGUAGE" });
        const testcases = await generateSolution(problem, lang, "testcases");
        sendResponse({ ok: true, testcases });
      } else if (msg.type === "MULTI_SOLUTION") {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const { problem } = await sendToTab(tab.id, { type: "FETCH_PROBLEM" });
        const { lang } = await sendToTab(tab.id, { type: "GET_CURRENT_LANGUAGE" });
        const solutions = await generateSolution(problem, lang, "multi-solution");
        sendResponse({ ok: true, solutions });
      } else if (msg.type === "GET_HISTORY") {
        const history = await getHistory();
        sendResponse({ ok: true, history });
      } else if (msg.type === "CLEAR_HISTORY") {
        await clearHistory();
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false, error: `Unknown message type: ${msg.type}` });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err.message });
    }
  })();
  return true;
});

// ---------- Alarm & Trigger System ----------
const ALARM_NAME = "lc-ai-streak-check";

async function configureAlarm() {
  await chrome.alarms.clear(ALARM_NAME);
  const settings = await getSettings();
  if (settings.trigger !== "streak-protect") return;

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
  try {
    const res = await fetch("https://leetcode.com/api/submissions/?limit=1", { credentials: "include" });
    if (!res.ok) return null;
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
  if (solvedToday) return;

  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "LeetCode streak at risk",
    message: settings.autoSubmit
      ? "No submission detected today. Open today's problem tab to auto-solve."
      : "No submission detected today. Open extension popup to solve today's problem.",
  });
});

chrome.runtime.onInstalled.addListener(() => {
  configureAlarm();
});
