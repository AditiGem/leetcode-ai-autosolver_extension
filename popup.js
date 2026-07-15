const $ = (id) => document.getElementById(id);

const MODEL_PLACEHOLDERS = {
  groq: "llama-3.3-70b-versatile",
  anthropic: "claude-sonnet-4-6",
};

const KEY_PLACEHOLDERS = {
  groq: "gsk_...",
  anthropic: "sk-ant-...",
};

function sendMessage(msg) {
  return new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));
}

function setStatus(text, isError = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", isError);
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

async function loadSettings() {
  const { settings } = await sendMessage({ type: "GET_SETTINGS" });
  $("provider").value = settings.provider;
  $("model").value = settings.model;
  $("apiKey").value = settings.apiKey;
  $("trigger").value = settings.trigger;
  $("failureThreshold").value = settings.failureThreshold;
  $("streakHour").value = settings.streakProtectHour;
  $("autoSubmit").checked = settings.autoSubmit;
  refreshConditionalRows();
  refreshProviderPlaceholders();
}

function validateSettings(settings) {
  if (!settings.apiKey) return "Please enter an API key before saving.";
  if (!settings.model) return "Please enter a model name before saving.";
  return null;
}

async function saveSettings() {
  const settings = {
    provider: $("provider").value,
    model: $("model").value.trim(),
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
  setStatus("Settings saved.");
}

function setSolveInProgress(inProgress) {
  $("solveBtn").disabled = inProgress;
  $("solveBtn").textContent = inProgress ? "Solving..." : "Solve current problem now";
}

async function solveNow() {
  setSolveInProgress(true);
  setStatus("Fetching problem and generating solution...");
  try {
    const { ok, result, error } = await sendMessage({ type: "SOLVE_NOW" });
    if (!ok) {
      setStatus(`Error: ${error}`, true);
      return;
    }
    if (result.submitted) {
      setStatus(`Submitted. Result: ${result.result || "(no result text found)"}`);
    } else {
      setStatus("Solution generated and filled into the editor. Review it, then submit manually.");
    }
  } catch (err) {
    setStatus(`Error: ${err.message}`, true);
  } finally {
    setSolveInProgress(false);
  }
}

document.addEventListener("DOMContentLoaded", loadSettings);
$("trigger").addEventListener("change", refreshConditionalRows);
$("provider").addEventListener("change", refreshProviderPlaceholders);
$("saveBtn").addEventListener("click", saveSettings);
$("solveBtn").addEventListener("click", solveNow);