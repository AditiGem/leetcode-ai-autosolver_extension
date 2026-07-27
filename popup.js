const $ = (id) => document.getElementById(id);

const MODEL_PLACEHOLDERS = {
  groq: "llama-3.3-70b-versatile",
  gemini: "gemini-2.5-flash",
  anthropic: "claude-sonnet-4-6",
  openai: "gpt-4o-mini",
  openrouter: "meta-llama/llama-3.3-70b-instruct",
  deepseek: "deepseek-chat",
};

const KEY_PLACEHOLDERS = {
  groq: "gsk_...",
  gemini: "AIza...",
  anthropic: "sk-ant-...",
  openai: "sk-...",
  openrouter: "sk-or-...",
  deepseek: "sk-...",
};

function sendMessage(msg) {
  return new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));
}

function setStatus(text, isError = false) {
  const statusEl = $("status");
  if (!statusEl) return;
  statusEl.textContent = text;
  statusEl.classList.toggle("error", isError);
}

function refreshConditionalRows() {
  const trigger = $("trigger").value;
  $("failureThresholdRow").style.display = trigger === "on-failure" ? "block" : "none";
  $("streakHourRow").style.display = trigger === "streak-protect" ? "block" : "none";
}

function refreshProviderPlaceholders() {
  const provider = $("provider").value;
  $("model").placeholder = `e.g. ${MODEL_PLACEHOLDERS[provider] || ""}`;
  $("apiKey").placeholder = KEY_PLACEHOLDERS[provider] || "";
}

function updateDisplayMetrics(settings, latencyMs = null) {
  if ($("displayProvider")) $("displayProvider").textContent = settings.provider || "Groq";
  if ($("displayModel")) $("displayModel").textContent = settings.model || "llama-3.3-70b";
  if ($("displayLatency")) {
    $("displayLatency").textContent = latencyMs ? `${latencyMs} ms` : "-- ms";
  }
}

async function loadSettings() {
  const { settings } = await sendMessage({ type: "GET_SETTINGS" });
  if (settings) {
    if ($("provider")) $("provider").value = settings.provider || "groq";
    if ($("model")) $("model").value = settings.model || "llama-3.3-70b-versatile";
    if ($("apiKey")) $("apiKey").value = settings.apiKey || "";
    if ($("trigger")) $("trigger").value = settings.trigger || "manual";
    if ($("failureThreshold")) $("failureThreshold").value = settings.failureThreshold || 2;
    if ($("streakHour")) $("streakHour").value = settings.streakProtectHour || 22;
    if ($("autoSubmit")) $("autoSubmit").checked = !!settings.autoSubmit;
    refreshConditionalRows();
    refreshProviderPlaceholders();
    updateDisplayMetrics(settings);
  }
}

function validateSettings(settings) {
  if (!settings.apiKey) return "Please enter an API key in Settings tab before saving.";
  if (!settings.model) return "Please enter a model name in Settings tab before saving.";
  return null;
}

async function saveSettings() {
  const settings = {
    provider: $("provider").value,
    model: $("model").value.trim() || MODEL_PLACEHOLDERS[$("provider").value],
    apiKey: $("apiKey").value.trim(),
    trigger: $("trigger").value,
    failureThreshold: parseInt($("failureThreshold").value, 10) || 2,
    streakProtectHour: parseInt($("streakHour").value, 10) || 22,
    autoSubmit: $("autoSubmit").checked,
  };

  const validationError = validateSettings(settings);
  if (validationError) {
    setStatus(validationError, true);
    return;
  }

  await sendMessage({ type: "SET_SETTINGS", settings });
  updateDisplayMetrics(settings);
  setStatus("Settings saved successfully.");
}

function setSolveInProgress(inProgress) {
  const btn = $("solveBtn");
  if (!btn) return;
  btn.disabled = inProgress;
  btn.textContent = inProgress ? "Solving..." : "Solve Current Problem Now";
  if ($("displayStatus")) {
    $("displayStatus").textContent = inProgress ? "Solving..." : "Ready";
  }
}

async function solveNow() {
  const mode = $("solveMode") ? $("solveMode").value : "solve";
  setSolveInProgress(true);

  if (mode === "multi-solution") {
    setStatus("Generating Brute, Better & Optimal solutions...");
    try {
      const { ok, solutions, error } = await sendMessage({ type: "MULTI_SOLUTION" });
      if (!ok) {
        setStatus(`Error: ${error}`, true);
        return;
      }
      showAISuiteOutput(solutions);
      setStatus("Multi-solutions generated. View in AI Suite tab.");
    } catch (err) {
      setStatus(`Error: ${err.message}`, true);
    } finally {
      setSolveInProgress(false);
    }
    return;
  }

  setStatus("Fetching problem & generating solution...");
  try {
    const { ok, result, error } = await sendMessage({ type: "SOLVE_NOW" });
    if (!ok) {
      setStatus(`Error: ${error}`, true);
      if ($("displayStatus")) $("displayStatus").textContent = "Error";
      return;
    }

    if (result?.latencyMs) {
      if ($("displayLatency")) $("displayLatency").textContent = `${result.latencyMs} ms`;
    }

    if (result.submitted) {
      setStatus(`Submitted. Result: ${result.result || "(No result text)"}`);
      if ($("displayStatus")) $("displayStatus").textContent = "Submitted";
    } else {
      setStatus("Solution generated and filled into Monaco editor. Review & submit!");
      if ($("displayStatus")) $("displayStatus").textContent = "Success";
    }
    await loadHistory();
  } catch (err) {
    setStatus(`Error: ${err.message}`, true);
    if ($("displayStatus")) $("displayStatus").textContent = "Error";
  } finally {
    setSolveInProgress(false);
  }
}

// ---------- Tab Switcher ----------
function initTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-content").forEach((c) => c.classList.remove("active"));

      btn.classList.add("active");
      const targetId = btn.getAttribute("data-tab");
      if ($(targetId)) $(targetId).classList.add("active");

      if (targetId === "tab-history") {
        loadHistory();
      }
    });
  });
}

// ---------- Dark / Light Theme Toggle ----------
async function initTheme() {
  const { theme } = await chrome.storage.local.get({ theme: "dark" });
  document.documentElement.setAttribute("data-theme", theme);

  $("themeToggleBtn").addEventListener("click", async () => {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    await chrome.storage.local.set({ theme: next });
  });
}

// ---------- AI Suite Actions ----------
function showAISuiteOutput(text) {
  const panel = $("aiSuiteOutput");
  if (!panel) return;
  panel.style.display = "block";
  panel.textContent = text;
}

async function runAISuiteAction(actionType, loadingText) {
  showAISuiteOutput(`${loadingText}...`);
  try {
    const res = await sendMessage({ type: actionType });
    if (!res.ok) throw new Error(res.error);
    const content = res.explanation || res.review || res.testcases || "No output returned.";
    showAISuiteOutput(content);
  } catch (err) {
    showAISuiteOutput(`Error: ${err.message}`);
  }
}

// ---------- History Loader ----------
async function loadHistory() {
  const tbody = $("historyTableBody");
  if (!tbody) return;

  try {
    const { ok, history = [] } = await sendMessage({ type: "GET_HISTORY" });
    if (!ok || !history.length) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color:var(--text-secondary);">No history recorded yet</td></tr>';
      return;
    }

    tbody.innerHTML = history
      .slice(0, 10)
      .map(
        (item) => `
        <tr>
          <td title="${item.title}">${item.title ? item.title.substring(0, 16) + '...' : 'Problem'}</td>
          <td>${item.language || ''}</td>
          <td>${item.provider || ''}</td>
          <td>${item.latencyMs ? item.latencyMs + 'ms' : '--'}</td>
        </tr>`
      )
      .join("");
  } catch {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color:var(--text-secondary);">Error loading history</td></tr>';
  }
}

async function clearHistory() {
  await sendMessage({ type: "CLEAR_HISTORY" });
  await loadHistory();
}

async function solveAndNext() {
  setSolveInProgress(true);
  if ($("solveAndNextBtn")) $("solveAndNextBtn").disabled = true;
  setStatus("Solving, auto-submitting & navigating to next problem...");
  try {
    const { ok, result, error } = await sendMessage({ type: "SOLVE_AND_NEXT" });
    if (!ok) {
      setStatus(`Error: ${error}`, true);
      return;
    }
    setStatus("Submitted! Navigating to next LeetCode problem...");
    await loadHistory();
  } catch (err) {
    setStatus(`Error: ${err.message}`, true);
  } finally {
    setSolveInProgress(false);
    if ($("solveAndNextBtn")) $("solveAndNextBtn").disabled = false;
  }
}

function updateBatchStateUI(batchState) {
  if (!batchState) return;
  const batchBtn = $("batchSolveBtn");
  const stopBtn = $("stopBatchBtn");
  if (!batchBtn || !stopBtn) return;

  if (batchState.active && batchState.remaining > 0) {
    batchBtn.style.display = "none";
    stopBtn.style.display = "block";
    const currentNum = batchState.total - batchState.remaining + 1;
    setStatus(`Batch active: Solving problem ${currentNum} of ${batchState.total}...`);
    if ($("displayStatus")) $("displayStatus").textContent = `Batch (${currentNum}/${batchState.total})`;
  } else {
    batchBtn.style.display = "inline-block";
    stopBtn.style.display = "none";
  }
}

async function startBatch() {
  const count = parseInt($("batchCount").value, 10) || 2;
  setStatus(`Starting Batch Auto-Solver for ${count} questions...`);
  try {
    const { ok, batchState, error } = await sendMessage({ type: "START_BATCH", count });
    if (!ok) {
      setStatus(`Error starting batch: ${error}`, true);
      return;
    }
    updateBatchStateUI(batchState);
  } catch (err) {
    setStatus(`Error: ${err.message}`, true);
  }
}

async function stopBatch() {
  try {
    const { ok, batchState } = await sendMessage({ type: "STOP_BATCH" });
    if (ok) {
      updateBatchStateUI(batchState);
      setStatus("Batch Auto-Solver stopped.");
      if ($("displayStatus")) $("displayStatus").textContent = "Ready";
    }
  } catch (err) {
    setStatus(`Error: ${err.message}`, true);
  }
}

async function checkBatchStatus() {
  try {
    const { ok, batchState } = await sendMessage({ type: "GET_BATCH_STATUS" });
    if (ok && batchState) {
      updateBatchStateUI(batchState);
    }
  } catch (e) {
    // safe
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  initTabs();
  await initTheme();
  await loadSettings();
  await checkBatchStatus();

  if ($("trigger")) $("trigger").addEventListener("change", refreshConditionalRows);
  if ($("provider")) $("provider").addEventListener("change", refreshProviderPlaceholders);
  if ($("saveBtn")) $("saveBtn").addEventListener("click", saveSettings);
  if ($("solveBtn")) $("solveBtn").addEventListener("click", solveNow);
  if ($("solveAndNextBtn")) $("solveAndNextBtn").addEventListener("click", solveAndNext);
  if ($("batchSolveBtn")) $("batchSolveBtn").addEventListener("click", startBatch);
  if ($("stopBatchBtn")) $("stopBatchBtn").addEventListener("click", stopBatch);

  if ($("explainBtn")) $("explainBtn").addEventListener("click", () => runAISuiteAction("EXPLAIN_CODE", "Explaining problem & algorithm"));
  if ($("reviewBtn")) $("reviewBtn").addEventListener("click", () => runAISuiteAction("REVIEW_CODE", "Reviewing editor code"));
  if ($("testcasesBtn")) $("testcasesBtn").addEventListener("click", () => runAISuiteAction("GENERATE_TESTS", "Generating test cases"));
  if ($("clearHistoryBtn")) $("clearHistoryBtn").addEventListener("click", clearHistory);
});
