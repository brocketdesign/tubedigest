// TubeDigest — dashboard.js

const $ = (id) => document.getElementById(id);

function send(message) {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve));
}
function get(keys) {
  return new Promise((r) => chrome.storage.local.get(keys, r));
}

let history = [];
let selectedId = null;

// ---------------------------------------------------------------------------
// Minimal, safe Markdown -> HTML (escapes first, then formats a subset).
// ---------------------------------------------------------------------------
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderMarkdown(md) {
  if (!md) return "";
  let html = escapeHtml(md);
  html = html
    .replace(/^### (.*)$/gm, "<h3>$1</h3>")
    .replace(/^## (.*)$/gm, "<h2>$1</h2>")
    .replace(/^# (.*)$/gm, "<h1>$1</h1>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/^\s*[-*] (.*)$/gm, "<li>$1</li>");
  // Wrap consecutive <li> into <ul>
  html = html.replace(/(<li>[\s\S]*?<\/li>)/g, (m) => `<ul>${m}</ul>`).replace(/<\/ul>\s*<ul>/g, "");
  // Paragraphs from blank-line-separated blocks that aren't already block tags.
  html = html
    .split(/\n{2,}/)
    .map((block) => {
      if (/^\s*<(h\d|ul|li|pre|blockquote)/.test(block.trim())) return block;
      return `<p>${block.replace(/\n/g, "<br>")}</p>`;
    })
    .join("\n");
  return html;
}

function copyText(text, btn) {
  navigator.clipboard.writeText(text).then(() => {
    const old = btn.textContent;
    btn.textContent = "Copied ✓";
    setTimeout(() => (btn.textContent = old), 1200);
  });
}

function fmtDate(iso) {
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch (_) {
    return iso;
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function renderHistoryList() {
  const list = $("historyList");
  list.innerHTML = "";
  if (history.length === 0) {
    list.innerHTML = `<p class="muted small">No digests yet.</p>`;
    return;
  }
  for (const entry of history) {
    const item = document.createElement("div");
    item.className = "history-item" + (entry.id === selectedId ? " active" : "");
    item.innerHTML = `
      <div class="history-item-title"></div>
      <div class="history-item-meta">
        <span class="hi-date"></span> · <span class="hi-count"></span> videos
      </div>
      <button class="btn btn-tiny btn-danger delete-btn" data-id="${entry.id}">Delete</button>
    `;
    item.querySelector(".history-item-title").textContent = entry.sessionTitle;
    item.querySelector(".hi-date").textContent = fmtDate(entry.date);
    item.querySelector(".hi-count").textContent = String(entry.videoCount);
    item.addEventListener("click", (e) => {
      if (e.target.classList.contains("delete-btn")) return;
      selectedId = entry.id;
      renderHistoryList();
      renderDetail(entry);
    });
    item.querySelector(".delete-btn").addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!confirm("Delete this session?")) return;
      await send({ type: "DELETE_SESSION", id: entry.id });
      await loadHistory();
      if (selectedId === entry.id) {
        selectedId = null;
        $("detail").innerHTML = `<div class="empty-state"><p>Session deleted.</p></div>`;
      }
    });
    list.appendChild(item);
  }
}

function renderDetail(entry) {
  const d = entry.digest || {};
  const detail = $("detail");
  detail.innerHTML = "";

  // Header
  const header = document.createElement("div");
  header.className = "digest-header";
  header.innerHTML = `<h2></h2><div class="digest-meta"></div>`;
  header.querySelector("h2").textContent = d.sessionTitle || entry.sessionTitle;
  header.querySelector(".digest-meta").textContent =
    `${fmtDate(entry.date)} · ${d.totalVideos ?? entry.videoCount} videos`;
  detail.appendChild(header);

  // Session summary
  if (d.sessionSummary) {
    const sum = document.createElement("section");
    sum.className = "block";
    sum.innerHTML = `<h3>Summary</h3><p class="summary-text"></p>`;
    sum.querySelector(".summary-text").textContent = d.sessionSummary;
    detail.appendChild(sum);
  }

  // Topic clusters
  if (Array.isArray(d.topicClusters) && d.topicClusters.length) {
    const sec = document.createElement("section");
    sec.className = "block";
    sec.innerHTML = `<h3>Topic clusters</h3><div class="clusters"></div>`;
    const wrap = sec.querySelector(".clusters");
    for (const c of d.topicClusters) {
      const pill = document.createElement("div");
      pill.className = "cluster";
      pill.innerHTML = `<span class="pill"></span><p class="cluster-summary"></p>`;
      pill.querySelector(".pill").textContent = c.theme || "Theme";
      pill.querySelector(".cluster-summary").textContent = c.summary || "";
      wrap.appendChild(pill);
    }
    detail.appendChild(sec);
  }

  // Videos
  if (Array.isArray(d.videos) && d.videos.length) {
    const sec = document.createElement("section");
    sec.className = "block";
    sec.innerHTML = `<h3>Videos</h3><div class="videos"></div>`;
    const wrap = sec.querySelector(".videos");
    for (const v of d.videos) {
      const orig = (entry.videos || []).find((x) => x.videoId === v.videoId);
      const noTranscript = orig && orig.transcriptAvailable === false;
      const det = document.createElement("details");
      det.className = "video-item";
      const learnings = (v.keyLearnings || [])
        .map((l) => `<li></li>`)
        .join("");
      det.innerHTML = `
        <summary>
          <span class="video-title"></span>
          <span class="video-channel"></span>
          ${noTranscript ? '<span class="badge-warn" title="No transcript">⚠️</span>' : ""}
        </summary>
        <p class="video-summary"></p>
        <ul class="learnings">${learnings}</ul>
      `;
      det.querySelector(".video-title").textContent = v.title || "Untitled";
      det.querySelector(".video-channel").textContent = v.channel || "";
      det.querySelector(".video-summary").textContent = v.oneSentenceSummary || "";
      const lis = det.querySelectorAll(".learnings li");
      (v.keyLearnings || []).forEach((l, i) => {
        if (lis[i]) lis[i].textContent = l;
      });
      wrap.appendChild(det);
    }
    detail.appendChild(sec);
  }

  // Article draft
  if (d.articleDraft) {
    const a = d.articleDraft;
    const md = [
      a.title ? `# ${a.title}` : "",
      a.intro || "",
      a.body || "",
      a.conclusion || "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const sec = document.createElement("section");
    sec.className = "block";
    sec.innerHTML = `
      <div class="block-head">
        <h3>Article draft</h3>
        <button class="btn btn-small copy-article">Copy</button>
      </div>
      <div class="article rendered"></div>`;
    sec.querySelector(".article").innerHTML = renderMarkdown(md);
    sec.querySelector(".copy-article").addEventListener("click", (e) => copyText(md, e.target));
    detail.appendChild(sec);
  }

  // Twitter thread
  if (Array.isArray(d.twitterThread) && d.twitterThread.length) {
    const sec = document.createElement("section");
    sec.className = "block";
    sec.innerHTML = `
      <div class="block-head">
        <h3>Twitter thread</h3>
        <button class="btn btn-small copy-thread">Copy all</button>
      </div>
      <div class="thread"></div>`;
    const wrap = sec.querySelector(".thread");
    d.twitterThread.forEach((t, i) => {
      const tw = document.createElement("div");
      tw.className = "tweet";
      tw.innerHTML = `<span class="tweet-num">${i + 1}</span><span class="tweet-text"></span>`;
      tw.querySelector(".tweet-text").textContent = t;
      wrap.appendChild(tw);
    });
    const allText = d.twitterThread.map((t, i) => `${i + 1}/ ${t}`).join("\n\n");
    sec.querySelector(".copy-thread").addEventListener("click", (e) => copyText(allText, e.target));
    detail.appendChild(sec);
  }

  // Export
  const exportSec = document.createElement("section");
  exportSec.className = "block";
  exportSec.innerHTML = `<button class="btn download-md">Download as .md</button>`;
  exportSec.querySelector(".download-md").addEventListener("click", () => downloadMarkdown(entry));
  detail.appendChild(exportSec);
}

function digestToMarkdown(entry) {
  const d = entry.digest || {};
  const lines = [];
  lines.push(`# ${d.sessionTitle || entry.sessionTitle}`);
  lines.push(`*${fmtDate(entry.date)} · ${d.totalVideos ?? entry.videoCount} videos*`);
  lines.push("");
  if (d.sessionSummary) lines.push(`## Summary\n\n${d.sessionSummary}\n`);
  if (Array.isArray(d.topicClusters)) {
    lines.push("## Topic clusters\n");
    for (const c of d.topicClusters) lines.push(`- **${c.theme}** — ${c.summary}`);
    lines.push("");
  }
  if (Array.isArray(d.videos)) {
    lines.push("## Videos\n");
    for (const v of d.videos) {
      lines.push(`### ${v.title} — ${v.channel}`);
      if (v.oneSentenceSummary) lines.push(v.oneSentenceSummary);
      for (const l of v.keyLearnings || []) lines.push(`- ${l}`);
      lines.push("");
    }
  }
  if (d.articleDraft) {
    const a = d.articleDraft;
    lines.push("## Article draft\n");
    if (a.title) lines.push(`### ${a.title}`);
    if (a.intro) lines.push(a.intro);
    if (a.body) lines.push(a.body);
    if (a.conclusion) lines.push(a.conclusion);
    lines.push("");
  }
  if (Array.isArray(d.twitterThread)) {
    lines.push("## Twitter thread\n");
    d.twitterThread.forEach((t, i) => lines.push(`${i + 1}/ ${t}\n`));
  }
  return lines.join("\n");
}

function downloadMarkdown(entry) {
  const md = digestToMarkdown(entry);
  const blob = new Blob([md], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safe = (entry.sessionTitle || "digest").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  a.href = url;
  a.download = `tubedigest-${safe}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Current session bar + generate
// ---------------------------------------------------------------------------
async function refreshCurrentBar() {
  const res = await send({ type: "GET_SESSION" });
  const count = res && res.session ? res.session.length : 0;
  const bar = $("currentSessionBar");
  if (count === 0) {
    bar.textContent = "No videos in the current session yet.";
  } else {
    bar.textContent = `${count} video${count === 1 ? "" : "s"} in the current session — ready to digest.`;
  }
}

async function checkApiKey() {
  const { claudeApiKey } = await get(["claudeApiKey"]);
  const hasKey = !!claudeApiKey;
  $("apiWarn").style.display = hasKey ? "none" : "block";
  $("generateBtn").disabled = !hasKey;
}

async function loadHistory() {
  const res = await send({ type: "GET_HISTORY" });
  history = (res && res.history) || [];
  renderHistoryList();
}

$("generateBtn").addEventListener("click", async () => {
  const btn = $("generateBtn");
  btn.disabled = true;
  const orig = btn.textContent;
  btn.innerHTML = `<span class="spinner"></span> Generating…`;
  const res = await send({ type: "GENERATE_DIGEST" });
  btn.textContent = orig;
  btn.disabled = false;
  if (res && res.ok) {
    await loadHistory();
    await refreshCurrentBar();
    if (history.length) {
      selectedId = history[0].id;
      renderHistoryList();
      renderDetail(history[0]);
    }
    if (res.note) alert(res.note);
  } else {
    if (res && res.error === "BAD_JSON" && res.raw) {
      $("detail").innerHTML = `<div class="block"><h3>Raw response (invalid JSON)</h3><pre class="raw"></pre></div>`;
      $("detail").querySelector(".raw").textContent = res.raw;
    } else {
      alert((res && res.message) || "Failed to generate digest.");
    }
  }
});

$("newSessionBtn").addEventListener("click", async () => {
  if (!confirm("Clear the current watch session?")) return;
  await send({ type: "CLEAR_SESSION" });
  await refreshCurrentBar();
});

$("settingsLink").addEventListener("click", (e) => {
  e.preventDefault();
  if (chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage();
  else chrome.tabs.create({ url: chrome.runtime.getURL("settings.html") });
});

// Init
(async function init() {
  await checkApiKey();
  await loadHistory();
  await refreshCurrentBar();
  if (history.length) {
    selectedId = history[0].id;
    renderHistoryList();
    renderDetail(history[0]);
  }
})();
