const $ = (id) => document.getElementById(id);

const ADVANCED_DEFAULTS = {
  customInstructions: "",
  langOverride: "",
  streakGraceMinutes: 30,
};

async function load() {
  const stored = await chrome.storage.sync.get(ADVANCED_DEFAULTS);
  $("customInstructions").value = stored.customInstructions;
  $("langOverride").value = stored.langOverride;
  $("streakGraceMinutes").value = stored.streakGraceMinutes;
}

async function save() {
  await chrome.storage.sync.set({
    customInstructions: $("customInstructions").value.trim(),
    langOverride: $("langOverride").value.trim(),
    streakGraceMinutes: parseInt($("streakGraceMinutes").value, 10) || 30,
  });
  $("status").textContent = "Saved.";
  setTimeout(() => ($("status").textContent = ""), 2000);
}

document.addEventListener("DOMContentLoaded", load);
$("saveBtn").addEventListener("click", save);
