// content.js — runs in an ISOLATED world on leetcode.com/problems/*
// Responsibilities:
//   1. Scrape the current problem (title, description, difficulty, starter code, language).
//   2. Bridge commands to inject.js (page context) to read/write the Monaco editor and click Run/Submit.
//   3. Respond to messages from the popup/background service worker.

const BRIDGE_ID = "lc-ai-bridge";

// ---------- Inject the page-context script once ----------
function ensureInjected() {
  if (document.getElementById(BRIDGE_ID)) return;
  const s = document.createElement("script");
  s.id = BRIDGE_ID;
  s.src = chrome.runtime.getURL("inject.js");
  s.onload = () => s.remove();
  (document.head || document.documentElement).appendChild(s);
}
ensureInjected();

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

// ---------- Scrape problem via LeetCode's GraphQL endpoint ----------
function getTitleSlugFromUrl() {
  const m = location.pathname.match(/\/problems\/([^/]+)/);
  return m ? m[1] : null;
}

async function fetchProblem() {
  const titleSlug = getTitleSlugFromUrl();
  if (!titleSlug) throw new Error("Not on a LeetCode problem page");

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

  const res = await fetch("https://leetcode.com/graphql", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: { titleSlug } }),
  });

  if (!res.ok) throw new Error(`GraphQL request failed: ${res.status}`);
  const json = await res.json();
  const q = json?.data?.question;
  if (!q) throw new Error("Could not parse question data");

  // Strip HTML from the description for a cleaner prompt.
  const doc = new DOMParser().parseFromString(q.content || "", "text/html");
  const plainDescription = doc.body.textContent.trim();

  return {
    questionId: q.questionId,
    title: q.title,
    titleSlug: q.titleSlug,
    difficulty: q.difficulty,
    description: plainDescription,
    codeSnippets: q.codeSnippets, // [{lang, langSlug, code}]
    sampleTestCase: q.sampleTestCase,
  };
}

// ---------- Message handling from popup/background ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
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
  return true; // keep the message channel open for async sendResponse
});
