// inject.js — runs in the PAGE (MAIN) world, so it has access to window.monaco
// and any global editor instances LeetCode exposes. Communicates back to
// content.js exclusively via window.postMessage.

(function () {
  function findMonacoEditor() {
    // LeetCode's editor is Monaco. When multiple editor instances exist
    // (description pane, editor pane, console), grab the one with focus/model
    // that's actually editable and has content matching a code language.
    if (!window.monaco || !window.monaco.editor) return null;
    const editors = window.monaco.editor.getEditors
      ? window.monaco.editor.getEditors()
      : window.monaco.editor.getModels().map(() => null).filter(Boolean);

    if (editors && editors.length) {
      // Prefer an editor that is not read-only.
      const writable = editors.find((e) => e && !e.getOption(window.monaco.editor.EditorOption.readOnly));
      return writable || editors[0];
    }
    return null;
  }

  function getCurrentLanguage() {
    const editor = findMonacoEditor();
    if (!editor) return null;
    const model = editor.getModel();
    return model ? model.getLanguageId() : null;
  }

  function setEditorCode(code) {
    const editor = findMonacoEditor();
    if (!editor) throw new Error("Monaco editor instance not found");
    const model = editor.getModel();
    // Replace the full contents via an edit operation so undo history
    // and change-detection listeners fire correctly (React state, etc).
    const fullRange = model.getFullModelRange();
    editor.executeEdits("lc-ai", [{ range: fullRange, text: code }]);
    editor.pushUndoStop();
  }

  function clickButtonByTestId(testId) {
    const el = document.querySelector(`[data-e2e-locator="${testId}"]`);
    if (!el) throw new Error(`Button with locator "${testId}" not found`);
    el.click();
  }

  function clickRun() {
    // LeetCode's run button locator (subject to LeetCode UI changes).
    clickButtonByTestId("console-run-button");
  }

  function clickSubmit() {
    clickButtonByTestId("console-submit-button");
  }

  function getSubmitResult() {
    // Best-effort scrape of the result banner after submission.
    const el = document.querySelector('[data-e2e-locator="submission-result"]');
    return el ? el.textContent.trim() : null;
  }

  const handlers = {
    getCurrentLanguage,
    setEditorCode: ({ code }) => setEditorCode(code),
    clickRun,
    clickSubmit,
    getSubmitResult,
  };

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "lc-ai-content") return;

    const { id, action, payload } = data;
    Promise.resolve()
      .then(() => handlers[action] ? handlers[action](payload || {}) : Promise.reject(new Error(`Unknown action ${action}`)))
      .then((result) => {
        window.postMessage({ source: "lc-ai-page", id, result }, "*");
      })
      .catch((err) => {
        window.postMessage({ source: "lc-ai-page", id, error: err.message }, "*");
      });
  });
})();
