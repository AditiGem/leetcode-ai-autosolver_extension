const $ = (id) => document.getElementById(id);

const ADVANCED_DEFAULTS = {
  customInstructions: "",
  langOverride: "",
  streakGraceMinutes: 30,
  enableCache: true,
};

async function load() {
  const stored = await chrome.storage.sync.get(ADVANCED_DEFAULTS);
  if ($("customInstructions")) $("customInstructions").value = stored.customInstructions || "";
  if ($("langOverride")) $("langOverride").value = stored.langOverride || "";
  if ($("streakGraceMinutes")) $("streakGraceMinutes").value = stored.streakGraceMinutes || 30;
  if ($("enableCache")) $("enableCache").checked = stored.enableCache !== false;
}

async function save() {
  await chrome.storage.sync.set({
    customInstructions: $("customInstructions").value.trim(),
    langOverride: $("langOverride").value.trim(),
    streakGraceMinutes: parseInt($("streakGraceMinutes").value, 10) || 30,
    enableCache: $("enableCache").checked,
  });
  $("status").textContent = "Advanced settings saved successfully.";
  setTimeout(() => ($("status").textContent = ""), 3000);
}

async function clearCache() {
  await chrome.storage.local.remove(["solutionCache", "problemCache"]);
  $("status").textContent = "Local solution cache cleared.";
  setTimeout(() => ($("status").textContent = ""), 3000);
}

document.addEventListener("DOMContentLoaded", load);
if ($("saveBtn")) $("saveBtn").addEventListener("click", save);
if ($("clearCacheBtn")) $("clearCacheBtn").addEventListener("click", clearCache);
