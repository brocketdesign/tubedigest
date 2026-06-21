// TubeDigest — popup.js

function send(message) {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve));
}

const $ = (id) => document.getElementById(id);

async function refresh() {
  const { claudeApiKey } = await new Promise((r) =>
    chrome.storage.local.get(["claudeApiKey"], r)
  );
  const hasKey = !!claudeApiKey;
  $("apiWarn").classList.toggle("show", !hasKey);
  $("generate").disabled = !hasKey;

  const res = await send({ type: "GET_SESSION" });
  const count = res && res.session ? res.session.length : 0;
  $("count").textContent = String(count);
}

$("generate").addEventListener("click", async () => {
  $("generate").disabled = true;
  $("status").textContent = "Generating digest… this can take a moment.";
  const res = await send({ type: "GENERATE_DIGEST" });
  if (res && res.ok) {
    $("status").textContent = "Digest ready! Opening dashboard…";
    chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
  } else {
    $("status").textContent = (res && res.message) || "Something went wrong.";
    $("generate").disabled = false;
  }
});

$("dashboard").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
});

$("settings").addEventListener("click", (e) => {
  e.preventDefault();
  if (chrome.runtime.openOptionsPage) {
    chrome.runtime.openOptionsPage();
  } else {
    chrome.tabs.create({ url: chrome.runtime.getURL("settings.html") });
  }
});

refresh();
