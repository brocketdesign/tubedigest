// TubeDigest — content_script.js
// Injected into every YouTube page. Detects when a video is being watched,
// tracks watch time, and notifies the background service worker once the
// configured threshold is reached.

(() => {
  "use strict";

  const DEFAULT_THRESHOLD_SECONDS = 45;

  let currentVideoId = null; // video we are currently timing
  let lastSentVideoId = null; // last video reported as VIDEO_WATCHED
  let watchTimer = null; // setTimeout handle for the threshold
  let thresholdSeconds = DEFAULT_THRESHOLD_SECONDS;
  let lastHref = location.href;

  // Load the user-configured watch threshold (falls back to default).
  function loadThreshold() {
    try {
      chrome.storage.local.get(["watchThreshold"], (res) => {
        if (res && typeof res.watchThreshold === "number") {
          thresholdSeconds = res.watchThreshold;
        }
      });
    } catch (_) {
      // Extension context may be invalidated during reloads — ignore.
    }
  }

  function parseVideoId(href) {
    try {
      const url = new URL(href);
      if (url.pathname === "/watch") {
        return url.searchParams.get("v");
      }
    } catch (_) {}
    return null;
  }

  function isShorts(href) {
    try {
      return new URL(href).pathname.startsWith("/shorts/");
    } catch (_) {
      return false;
    }
  }

  function getTitle() {
    // document.title looks like "Video Title - YouTube"
    return document.title.replace(/\s*-\s*YouTube\s*$/, "").trim();
  }

  function getChannelName() {
    const selectors = [
      "#channel-name a",
      "ytd-channel-name a",
      "#owner #channel-name a",
      "ytd-video-owner-renderer #channel-name a",
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) return el.textContent.trim();
    }
    return "Unknown channel";
  }

  function clearWatchTimer() {
    if (watchTimer) {
      clearTimeout(watchTimer);
      watchTimer = null;
    }
  }

  function startTracking(videoId) {
    clearWatchTimer();
    currentVideoId = videoId;

    watchTimer = setTimeout(() => {
      // Still on the same video after the threshold and not already sent.
      if (currentVideoId !== videoId) return;
      if (lastSentVideoId === videoId) return;

      const payload = {
        videoId,
        title: getTitle(),
        channelName: getChannelName(),
        url: `https://www.youtube.com/watch?v=${videoId}`,
        timestamp: Date.now(),
      };

      try {
        chrome.runtime.sendMessage({ type: "VIDEO_WATCHED", payload }, () => {
          // Swallow "receiving end does not exist" errors silently.
          void chrome.runtime.lastError;
        });
        lastSentVideoId = videoId;
      } catch (_) {
        // Context invalidated — ignore.
      }
    }, thresholdSeconds * 1000);
  }

  function handleNavigation() {
    const href = location.href;
    const videoId = parseVideoId(href);

    if (isShorts(href) || !videoId) {
      // Not a standard watch page — stop any pending timer.
      clearWatchTimer();
      currentVideoId = null;
      return;
    }

    if (videoId === currentVideoId) return; // already tracking this one

    // New video detected — refresh threshold and restart tracking.
    loadThreshold();
    startTracking(videoId);
  }

  // YouTube is a SPA. Detect navigation two ways:
  // 1) MutationObserver on <title> (changes on every navigation)
  // 2) Polling location.href every 2 seconds as a fallback
  function init() {
    loadThreshold();

    const titleEl = document.querySelector("title");
    if (titleEl) {
      new MutationObserver(() => {
        if (location.href !== lastHref) {
          lastHref = location.href;
        }
        handleNavigation();
      }).observe(titleEl, { childList: true });
    }

    setInterval(() => {
      if (location.href !== lastHref) {
        lastHref = location.href;
        handleNavigation();
      }
    }, 2000);

    // Pick up changes to the configured threshold live.
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes.watchThreshold) {
          const v = changes.watchThreshold.newValue;
          if (typeof v === "number") thresholdSeconds = v;
        }
      });
    } catch (_) {}

    handleNavigation();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
