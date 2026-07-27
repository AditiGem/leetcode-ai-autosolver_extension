// inject.js — runs in the PAGE (MAIN) world, so it has access to window.monaco
// and any global editor instances LeetCode exposes. Communicates back to
// content.js exclusively via window.postMessage.

(function () {
  /**
   * Attempts to locate the active Monaco editor instance.
   * Retries up to maxRetries times with delays if Monaco hasn't initialized yet.
   * @returns {any|null}
   */
  function findMonacoEditor() {
    if (!window.monaco || !window.monaco.editor) return null;
    const editors = window.monaco.editor.getEditors
      ? window.monaco.editor.getEditors()
      : [];

    if (editors && editors.length > 0) {
      // Prefer a non-read-only editor instance
      const writable = editors.find(
        (e) => e && !e.getOption(window.monaco.editor.EditorOption.readOnly)
      );
      return writable || editors[0];
    }
    return null;
  }

  /**
   * Async helper that waits for Monaco editor to become available.
   * @param {number} timeoutMs
   * @returns {Promise<any>}
   */
  async function waitForMonacoEditor(timeoutMs = 5000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const editor = findMonacoEditor();
      if (editor) return editor;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("Monaco editor unavailable on page after retry timeout.");
  }

  async function getCurrentLanguage() {
    const editor = await waitForMonacoEditor(3000);
    const model = editor.getModel();
    return model ? model.getLanguageId() : null;
  }

  async function getEditorCode() {
    const editor = await waitForMonacoEditor(3000);
    const model = editor.getModel();
    return model ? model.getValue() : "";
  }

  async function setEditorCode(code) {
    const editor = await waitForMonacoEditor(5000);
    const model = editor.getModel();
    if (!model) throw new Error("Monaco editor model is null");

    // Preserve existing selection / cursor position if possible
    const selection = editor.getSelection();

    // Replace full contents via edit operation to preserve undo stack & trigger React state listeners
    const fullRange = model.getFullModelRange();
    editor.executeEdits("lc-ai-autosolver", [
      { range: fullRange, text: code, forceMoveMarkers: true },
    ]);
    editor.pushUndoStop();

    // Restore cursor position if valid
    if (selection) {
      try {
        editor.setSelection(selection);
      } catch (e) {
        // Safe fallback if selection range was out of bounds for new code length
      }
    }
  }

  function clickButtonWithFallbacks(selectors, label) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        el.click();
        return;
      }
    }
    throw new Error(`Could not find ${label} button on page.`);
  }

  function clickRun() {
    clickButtonWithFallbacks(
      [
        '[data-e2e-locator="console-run-button"]',
        'button[data-cy="run-code-btn"]',
        'button:has(svg[data-icon="play"])',
      ],
      "Run"
    );
  }

  function clickSubmit() {
    clickButtonWithFallbacks(
      [
        '[data-e2e-locator="console-submit-button"]',
        'button[data-cy="submit-code-btn"]',
        'button.bg-green-s',
      ],
      "Submit"
    );
  }

  function clickNextQuestion() {
    const selectors = [
      '[data-cy="next-question-btn"]',
      '[data-e2e-locator="next-question-button"]',
      'a[id="next-question-btn"]',
      'button[title*="Next"]',
      'button[aria-label*="Next"]',
      'a[aria-label*="Next"]',
      'a[href*="/problems/"][title*="Next"]',
      'a[href*="/problems/"]:has(svg[data-icon="chevron-right"])',
      'a[href*="/problems/"]:has(svg[data-icon="angle-right"])',
      'a[class*="next-question"]',
      'button[class*="next-question"]',
    ];

    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        if (el.tagName === "A" && el.href) {
          window.location.href = el.href;
        } else {
          el.click();
        }
        return true;
      }
    }

    // Secondary fallback: Find any next question link in the problem header/toolbar
    const links = Array.from(document.querySelectorAll('a[href*="/problems/"]'));
    const nextLink = links.find(
      (a) =>
        a.textContent.toLowerCase().includes("next") ||
        a.getAttribute("aria-label")?.toLowerCase().includes("next") ||
        a.title?.toLowerCase().includes("next")
    );

    if (nextLink) {
      window.location.href = nextLink.href;
      return true;
    }

    // Ultimate Fallback: Navigate to LeetCode random next question URL
    window.location.href = "https://leetcode.com/problems/random-one/";
    return true;
  }

  function getSubmitResult() {
    const selectors = [
      '[data-e2e-locator="submission-result"]',
      'span[data-e2e-locator="submission-result"]',
      ".result-state--header",
      'div[class*="status-column"]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) {
        return el.textContent.trim();
      }
    }
    return null;
  }

  const handlers = {
    getCurrentLanguage,
    getEditorCode,
    setEditorCode: ({ code }) => setEditorCode(code),
    clickRun,
    clickSubmit,
    clickNextQuestion,
    getSubmitResult,
  };

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "lc-ai-content") return;

    const { id, action, payload } = data;
    Promise.resolve()
      .then(() =>
        handlers[action]
          ? handlers[action](payload || {})
          : Promise.reject(new Error(`Unknown action "${action}"`))
      )
      .then((result) => {
        window.postMessage({ source: "lc-ai-page", id, result }, "*");
      })
      .catch((err) => {
        window.postMessage({ source: "lc-ai-page", id, error: err.message }, "*");
      });
  });
})();
