// TubeDigest — background.js (service worker)
// Manages session state, transcript fetching, Claude API calls and storage.

const CLAUDE_ENDPOINT = "https://api.anthropic.com/v1/messages";
const CLAUDE_MODEL = "claude-sonnet-4-6";
const ANTHROPIC_VERSION = "2023-06-01";

const MAX_HISTORY = 30;
const MAX_VIDEOS_PER_DIGEST = 15;
const DEFAULT_MAX_TRANSCRIPT_TOKENS = 4000;
const CHARS_PER_TOKEN = 4; // rough heuristic

// ---------------------------------------------------------------------------
// Storage helpers
// ---------------------------------------------------------------------------

function storageGet(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function storageSet(obj) {
  return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
}

async function getSession() {
  const { currentSession } = await storageGet(["currentSession"]);
  return Array.isArray(currentSession) ? currentSession : [];
}

async function setSession(session) {
  await storageSet({ currentSession: session });
  updateBadge(session.length);
}

function updateBadge(count) {
  try {
    chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
    chrome.action.setBadgeBackgroundColor({ color: "#e63946" });
  } catch (_) {}
}

// ---------------------------------------------------------------------------
// Transcript fetching
// ---------------------------------------------------------------------------

async function fetchTranscript(videoId) {
  try {
    const pageUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const response = await fetch(pageUrl);
    const html = await response.text();

    const match = html.match(/"captionTracks":\[(.*?)\]/);
    if (!match) return null;

    let tracks;
    try {
      tracks = JSON.parse(`[${match[1]}]`);
    } catch (_) {
      return null;
    }

    const track = tracks.find((t) => t.languageCode === "en") || tracks[0];
    if (!track || !track.baseUrl) return null;

    // baseUrl in page source is JSON-escaped (& etc.)
    const baseUrl = track.baseUrl.replace(/\\u0026/g, "&");
    const xmlResponse = await fetch(baseUrl);
    const xml = await xmlResponse.text();

    // Service workers have no DOMParser — parse the simple timedtext XML manually.
    const texts = [];
    const re = /<text[^>]*>([\s\S]*?)<\/text>/g;
    let m;
    while ((m = re.exec(xml)) !== null) {
      texts.push(decodeEntities(m[1]));
    }
    const out = texts.join(" ").replace(/\s+/g, " ").trim();
    return out || null;
  } catch (err) {
    console.warn("[TubeDigest] transcript fetch failed", videoId, err && err.message);
    return null;
  }
}

function decodeEntities(str) {
  return str
    .replace(/&amp;#39;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\n/g, " ");
}

function truncateTranscript(text, maxTokens) {
  if (!text) return text;
  const maxChars = maxTokens * CHARS_PER_TOKEN;
  if (text.length <= maxChars) return text;
  // Keep the start (intros are most informative), truncate the end.
  return text.slice(0, maxChars) + " …[truncated]";
}

// ---------------------------------------------------------------------------
// VIDEO_WATCHED handling
// ---------------------------------------------------------------------------

async function handleVideoWatched(payload) {
  if (!payload || !payload.videoId) return;
  const session = await getSession();

  if (session.some((v) => v.videoId === payload.videoId)) return; // dedupe

  const entry = {
    videoId: payload.videoId,
    title: payload.title || "Untitled",
    channelName: payload.channelName || "Unknown channel",
    url: payload.url,
    timestamp: payload.timestamp || Date.now(),
    transcript: "",
    transcriptAvailable: false,
  };

  session.push(entry);
  await setSession(session);

  // Fetch transcript asynchronously, then persist the update.
  fetchTranscript(payload.videoId).then(async (transcript) => {
    const current = await getSession();
    const idx = current.findIndex((v) => v.videoId === payload.videoId);
    if (idx === -1) return;
    if (transcript) {
      current[idx].transcript = transcript;
      current[idx].transcriptAvailable = true;
    } else {
      current[idx].transcriptAvailable = false;
    }
    await setSession(current);
  });
}

// ---------------------------------------------------------------------------
// Claude API
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT =
  "You are a knowledge extraction assistant. You receive transcripts from " +
  "YouTube videos the user has watched in a single session. Your job is to " +
  "extract the most valuable insights and structure them into a useful digest.\n\n" +
  "Always respond in valid JSON only. No markdown, no preamble, no explanation " +
  "outside the JSON.";

function buildVideoList(session, maxTokens) {
  return session
    .map((v) => {
      const transcript = v.transcriptAvailable
        ? truncateTranscript(v.transcript, maxTokens)
        : "Not available";
      return [
        "---",
        `Video ID: ${v.videoId}`,
        `Title: ${v.title}`,
        `Channel: ${v.channelName}`,
        `Transcript: ${transcript}`,
        "---",
      ].join("\n");
    })
    .join("\n");
}

function buildUserPrompt(session, maxTokens, language) {
  const date = new Date().toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const videoList = buildVideoList(session, maxTokens);
  const langLine =
    language && language !== "English"
      ? `\nWrite ALL human-readable text fields (titles, summaries, learnings, article, tweets) in ${language}.\n`
      : "";

  return `Here are the videos watched in this session:

${videoList}

For each video, I provided: title, channel, and transcript (if available).
${langLine}
Return a JSON object with this exact structure:
{
  "sessionTitle": "A short descriptive title for this session (what was it about overall)",
  "date": "${date}",
  "totalVideos": ${session.length},
  "topicClusters": [
    {
      "theme": "Theme name",
      "videoIds": ["id1", "id2"],
      "summary": "2-3 sentence summary of what these videos covered collectively"
    }
  ],
  "videos": [
    {
      "videoId": "...",
      "title": "...",
      "channel": "...",
      "keyLearnings": ["learning 1", "learning 2", "learning 3"],
      "oneSentenceSummary": "..."
    }
  ],
  "sessionSummary": "3-5 sentences summarizing the overall session and its value",
  "articleDraft": {
    "title": "SEO-friendly article title",
    "intro": "Opening paragraph (2-3 sentences)",
    "body": "Main body content in Markdown, organized by topic clusters, citing each video",
    "conclusion": "Closing paragraph"
  },
  "twitterThread": [
    "Tweet 1 (hook)",
    "Tweet 2",
    "Tweet 3",
    "Tweet 4",
    "Tweet 5 (CTA)"
  ]
}`;
}

async function callClaude(apiKey, session, maxTokens, language) {
  const body = {
    model: CLAUDE_MODEL,
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages: [
      { role: "user", content: buildUserPrompt(session, maxTokens, language) },
    ],
  };

  const res = await fetch(CLAUDE_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.json()).error?.message || "";
    } catch (_) {}
    const err = new Error(detail || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const text = (data.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
  return text;
}

function parseDigestJson(text) {
  // Claude should return raw JSON, but strip code fences defensively.
  let cleaned = text.trim();
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) cleaned = fence[1].trim();
  return JSON.parse(cleaned);
}

async function generateDigest() {
  const { claudeApiKey, maxTranscriptTokens, digestLanguage } = await storageGet([
    "claudeApiKey",
    "maxTranscriptTokens",
    "digestLanguage",
  ]);

  if (!claudeApiKey) {
    return { ok: false, error: "NO_API_KEY", message: "No API key set. Add it in Settings." };
  }

  let session = await getSession();
  if (session.length === 0) {
    return {
      ok: false,
      error: "EMPTY_SESSION",
      message: "No videos captured yet. Watch a YouTube video for 45+ seconds.",
    };
  }

  // Cap videos per digest to stay within Claude's context window.
  let truncatedNote = null;
  if (session.length > MAX_VIDEOS_PER_DIGEST) {
    truncatedNote = `Only the first ${MAX_VIDEOS_PER_DIGEST} videos were included.`;
    session = session.slice(0, MAX_VIDEOS_PER_DIGEST);
  }

  const maxTokens =
    typeof maxTranscriptTokens === "number"
      ? maxTranscriptTokens
      : DEFAULT_MAX_TRANSCRIPT_TOKENS;
  const language = digestLanguage || "English";

  await storageSet({ digestStatus: { state: "running", startedAt: Date.now() } });

  try {
    let raw = await callClaude(claudeApiKey, session, maxTokens, language);
    let digest;
    try {
      digest = parseDigestJson(raw);
    } catch (_) {
      // Retry once on invalid JSON.
      raw = await callClaude(claudeApiKey, session, maxTokens, language);
      try {
        digest = parseDigestJson(raw);
      } catch (_) {
        await storageSet({
          digestStatus: { state: "error", message: "Claude returned invalid JSON.", raw },
        });
        return { ok: false, error: "BAD_JSON", message: "Claude returned invalid JSON.", raw };
      }
    }

    await saveToHistory(session, digest);
    await setSession([]); // clear current session after a successful digest
    await storageSet({ digestStatus: { state: "done", finishedAt: Date.now() } });

    return { ok: true, digest, note: truncatedNote };
  } catch (err) {
    const message = mapClaudeError(err);
    await storageSet({ digestStatus: { state: "error", message } });
    return { ok: false, error: "API_ERROR", status: err.status, message };
  }
}

function mapClaudeError(err) {
  if (err.status === 401) return "Invalid API key. Check Settings.";
  if (err.status === 429) return "Rate limit reached. Wait a moment and retry.";
  if (err.message && /Failed to fetch/i.test(err.message))
    return "Network error. Check your connection and retry.";
  return err.message || "Unexpected error calling Claude.";
}

// ---------------------------------------------------------------------------
// Session history
// ---------------------------------------------------------------------------

async function saveToHistory(session, digest) {
  const { sessionHistory } = await storageGet(["sessionHistory"]);
  const history = Array.isArray(sessionHistory) ? sessionHistory : [];

  const entry = {
    id: `sess_${Date.now()}`,
    date: new Date().toISOString(),
    sessionTitle: digest.sessionTitle || "Untitled session",
    videoCount: session.length,
    digest,
    videos: session,
  };

  history.unshift(entry);
  while (history.length > MAX_HISTORY) history.pop();
  await storageSet({ sessionHistory: history });
}

async function getHistory() {
  const { sessionHistory } = await storageGet(["sessionHistory"]);
  return Array.isArray(sessionHistory) ? sessionHistory : [];
}

async function deleteHistoryEntry(id) {
  const history = await getHistory();
  await storageSet({ sessionHistory: history.filter((e) => e.id !== id) });
}

// ---------------------------------------------------------------------------
// Test API key (minimal call)
// ---------------------------------------------------------------------------

async function testApiKey(apiKey) {
  try {
    const res = await fetch(CLAUDE_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model: CLAUDE_MODEL,
        max_tokens: 8,
        messages: [{ role: "user", content: "ping" }],
      }),
    });
    if (res.ok) return { ok: true };
    const detail = await res.json().catch(() => ({}));
    return {
      ok: false,
      status: res.status,
      message: mapClaudeError({ status: res.status, message: detail.error?.message }),
    };
  } catch (err) {
    return { ok: false, message: "Network error. Check your connection." };
  }
}

// ---------------------------------------------------------------------------
// Message router
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message.type) {
      case "VIDEO_WATCHED":
        await handleVideoWatched(message.payload);
        sendResponse({ ok: true });
        break;
      case "GENERATE_DIGEST":
        sendResponse(await generateDigest());
        break;
      case "GET_SESSION":
        sendResponse({ ok: true, session: await getSession() });
        break;
      case "CLEAR_SESSION":
        await setSession([]);
        sendResponse({ ok: true });
        break;
      case "GET_HISTORY":
        sendResponse({ ok: true, history: await getHistory() });
        break;
      case "DELETE_SESSION":
        await deleteHistoryEntry(message.id);
        sendResponse({ ok: true });
        break;
      case "TEST_API_KEY":
        sendResponse(await testApiKey(message.apiKey));
        break;
      default:
        sendResponse({ ok: false, error: "UNKNOWN_MESSAGE" });
    }
  })();
  return true; // keep the message channel open for the async response
});

// Restore badge on startup.
chrome.runtime.onStartup.addListener(async () => updateBadge((await getSession()).length));
chrome.runtime.onInstalled.addListener(async () => updateBadge((await getSession()).length));
