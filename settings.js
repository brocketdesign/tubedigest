// TubeDigest — settings.js

const $ = (id) => document.getElementById(id);

const THRESHOLD_STEPS = [15, 30, 45, 60]; // slider index -> seconds
const TOKEN_STEPS = [1000, 2000, 4000]; // slider index -> tokens

function send(message) {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve));
}

function get(keys) {
  return new Promise((r) => chrome.storage.local.get(keys, r));
}

function set(obj) {
  return new Promise((r) => chrome.storage.local.set(obj, r));
}

function flashSaved(text = "Saved ✓") {
  const el = $("saveStatus");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(flashSaved._t);
  flashSaved._t = setTimeout(() => el.classList.remove("show"), 1500);
}

// ---- Load existing settings ----
async function load() {
  const s = await get([
    "claudeApiKey",
    "watchThreshold",
    "digestLanguage",
    "maxTranscriptTokens",
  ]);

  if (s.claudeApiKey) $("apiKey").value = s.claudeApiKey;

  const threshold = typeof s.watchThreshold === "number" ? s.watchThreshold : 45;
  const tIdx = Math.max(0, THRESHOLD_STEPS.indexOf(threshold));
  $("threshold").value = String(tIdx === -1 ? 2 : tIdx);
  $("thresholdValue").textContent = String(THRESHOLD_STEPS[$("threshold").value]);

  $("language").value = s.digestLanguage || "English";

  const tokens =
    typeof s.maxTranscriptTokens === "number" ? s.maxTranscriptTokens : 4000;
  const kIdx = Math.max(0, TOKEN_STEPS.indexOf(tokens));
  $("maxTokens").value = String(kIdx === -1 ? 2 : kIdx);
  $("maxTokensValue").textContent = String(TOKEN_STEPS[$("maxTokens").value]);
}

// ---- API key ----
$("apiKey").addEventListener("change", async () => {
  await set({ claudeApiKey: $("apiKey").value.trim() });
  flashSaved();
});

$("toggleKey").addEventListener("click", () => {
  const input = $("apiKey");
  const showing = input.type === "text";
  input.type = showing ? "password" : "text";
  $("toggleKey").textContent = showing ? "Show" : "Hide";
});

$("testKey").addEventListener("click", async () => {
  const key = $("apiKey").value.trim();
  const result = $("testResult");
  if (!key) {
    result.textContent = "Enter a key first.";
    result.className = "test-result err";
    return;
  }
  result.textContent = "Testing…";
  result.className = "test-result";
  const res = await send({ type: "TEST_API_KEY", apiKey: key });
  if (res && res.ok) {
    result.textContent = "Valid ✓";
    result.className = "test-result ok";
    await set({ claudeApiKey: key });
  } else {
    result.textContent = (res && res.message) || "Invalid key.";
    result.className = "test-result err";
  }
});

// ---- Threshold slider ----
$("threshold").addEventListener("input", () => {
  $("thresholdValue").textContent = String(THRESHOLD_STEPS[$("threshold").value]);
});
$("threshold").addEventListener("change", async () => {
  await set({ watchThreshold: THRESHOLD_STEPS[$("threshold").value] });
  flashSaved();
});

// ---- Language ----
$("language").addEventListener("change", async () => {
  await set({ digestLanguage: $("language").value });
  flashSaved();
});

// ---- Max tokens slider ----
$("maxTokens").addEventListener("input", () => {
  $("maxTokensValue").textContent = String(TOKEN_STEPS[$("maxTokens").value]);
});
$("maxTokens").addEventListener("change", async () => {
  await set({ maxTranscriptTokens: TOKEN_STEPS[$("maxTokens").value] });
  flashSaved();
});

// ---- Clear all data ----
$("clearData").addEventListener("click", async () => {
  if (!confirm("Clear ALL TubeDigest data (API key, current session, history)?")) return;
  await new Promise((r) => chrome.storage.local.clear(r));
  try {
    chrome.action.setBadgeText({ text: "" });
  } catch (_) {}
  await load();
  flashSaved("All data cleared.");
});

load();
