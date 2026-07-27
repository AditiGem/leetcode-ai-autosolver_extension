// content.js — runs in an ISOLATED world on leetcode.com/problems/*
// Responsibilities:
//   1. Scrape the current problem (title, description, difficulty, starter code, language).
//   2. Bridge commands to inject.js (page context) to read/write the Monaco editor and click Run/Submit.
//   3. Respond to messages from the popup/background service worker.

const BRIDGE_ID = "lc-ai-bridge";

// ---------- Inject the page-context script once & observe SPA navigation ----------
function ensureInjected() {
  if (document.getElementById(BRIDGE_ID)) return;
  const s = document.createElement("script");
  s.id = BRIDGE_ID;
  s.src = chrome.runtime.getURL("inject.js");
  s.onload = () => s.remove();
  (document.head || document.documentElement).appendChild(s);
}
ensureInjected();

// Re-inject on SPA navigation (URL change / title change)
let lastUrl = location.href;
const navObserver = new MutationObserver(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href;
    ensureInjected();
  }
});
navObserver.observe(document, { subtree: true, childList: true });
window.addEventListener("popstate", ensureInjected);
window.addEventListener("hashchange", ensureInjected);

// ---------- Helpers to talk to inject.js via postMessage ----------
let msgCounter = 0;
function callPage(action, payload = {}) {
  return new Promise((resolve, reject) => {
    const id = `lc-ai-${Date.now()}-${msgCounter++}`;
    const timeout = setTimeout(() => {
      window.removeEventListener("message", handler);
      reject(new Error(`Timed out waiting for page response to "${action}"`));
    }, 15000);

    function handler(event) {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.source !== "lc-ai-page" || data.id !== id) return;
      clearTimeout(timeout);
      window.removeEventListener("message", handler);
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    }
    window.addEventListener("message", handler);
    window.postMessage({ source: "lc-ai-content", id, action, payload }, "*");
  });
}

// ---------- Problem extraction (GraphQL with retries + DOM Fallback) ----------
function getTitleSlugFromUrl() {
  const m = location.pathname.match(/\/problems\/([^/]+)/);
  return m ? m[1] : null;
}

/**
 * DOM extraction fallback when LeetCode GraphQL is blocked, unauthenticated, or fails.
 */
function scrapeProblemFromDOM() {
  const titleSlug = getTitleSlugFromUrl() || "unknown-problem";

  // Scrape title
  const titleEl =
    document.querySelector('[data-cy="question-title"]') ||
    document.querySelector(".text-title-large") ||
    document.querySelector("h1") ||
    document.querySelector("title");
  let title = titleEl ? titleEl.textContent.trim() : titleSlug;
  title = title.replace(/^LeetCode\s*-\s*/i, "").replace(/\s*-\s*LeetCode$/i, "");

  // Scrape difficulty
  const diffEl =
    document.querySelector('[class*="text-difficulty-"]') ||
    document.querySelector(".text-easy") ||
    document.querySelector(".text-medium") ||
    document.querySelector(".text-hard");
  const difficulty = diffEl ? diffEl.textContent.trim() : "Medium";

  // Scrape description container
  const descEl =
    document.querySelector('[data-track-load="description_content"]') ||
    document.querySelector(".elfjS") ||
    document.querySelector('div[class*="content__"]') ||
    document.querySelector('[data-key="description-content"]');

  let plainDescription = "";
  if (descEl) {
    plainDescription = descEl.textContent.trim();
  } else {
    plainDescription = `Problem statement for ${title}. (Extracted via DOM fallback)`;
  }

  return {
    questionId: "DOM-FALLBACK",
    title,
    titleSlug,
    difficulty,
    description: plainDescription,
    codeSnippets: [],
    sampleTestCase: "",
  };
}

async function fetchProblemWithGraphQL(titleSlug, retries = 2) {
  const query = `
    query questionData($titleSlug: String!) {
      question(titleSlug: $titleSlug) {
        questionId
        title
        titleSlug
        difficulty
        content
        exampleTestcases
        codeSnippets {
          lang
          langSlug
          code
        }
        sampleTestCase
      }
    }
  `;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch("https://leetcode.com/graphql", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, variables: { titleSlug } }),
      });

      if (!res.ok) throw new Error(`GraphQL request HTTP ${res.status}`);
      const json = await res.json();
      const q = json?.data?.question;
      if (!q) throw new Error("GraphQL returned null question data");

      const doc = new DOMParser().parseFromString(q.content || "", "text/html");
      const plainDescription = doc.body.textContent.trim();

      return {
        questionId: q.questionId,
        title: q.title,
        titleSlug: q.titleSlug,
        difficulty: q.difficulty,
        description: plainDescription,
        codeSnippets: q.codeSnippets || [],
        sampleTestCase: q.sampleTestCase || "",
      };
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
    }
  }
}

async function fetchProblem() {
  const titleSlug = getTitleSlugFromUrl();
  if (!titleSlug) throw new Error("Not on a valid LeetCode problem page.");

  try {
    return await fetchProblemWithGraphQL(titleSlug);
  } catch (graphqlError) {
    console.warn("[LeetCode AI Auto-Solver] GraphQL fetch failed, using DOM fallback:", graphqlError.message);
    return scrapeProblemFromDOM();
  }
}

// ---------- Message handling from popup/background ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      ensureInjected();
      switch (msg.type) {
        case "FETCH_PROBLEM": {
          const problem = await fetchProblem();
          sendResponse({ ok: true, problem });
          break;
        }
        case "GET_CURRENT_LANGUAGE": {
          const lang = await callPage("getCurrentLanguage");
          sendResponse({ ok: true, lang });
          break;
        }
        case "GET_EDITOR_CODE": {
          const code = await callPage("getEditorCode");
          sendResponse({ ok: true, code });
          break;
        }
        case "SET_EDITOR_CODE": {
          await callPage("setEditorCode", { code: msg.code });
          sendResponse({ ok: true });
          break;
        }
        case "CLICK_RUN": {
          await callPage("clickRun");
          sendResponse({ ok: true });
          break;
        }
        case "CLICK_SUBMIT": {
          await callPage("clickSubmit");
          sendResponse({ ok: true });
          break;
        }
        case "CLICK_NEXT": {
          await callPage("clickNextQuestion");
          sendResponse({ ok: true });
          break;
        }
        case "GET_SUBMIT_RESULT": {
          const result = await callPage("getSubmitResult");
          sendResponse({ ok: true, result });
          break;
        }
        default:
          sendResponse({ ok: false, error: `Unknown message type: ${msg.type}` });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err.message });
    }
  })();
  return true;
});
