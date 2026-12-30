"use strict";

// Firefox knows whether a tab is discarded, but not its history before startup.
class LoadHistory {
  seen = new Set();

  observe(tab) {
    if (!tab.discarded && (tab.active || (tab.url && tab.url !== "about:blank"))) {
      this.seen.add(tab.id);
    }
  }

  state(tab) {
    if (!tab.discarded) return "loaded";
    return this.seen.has(tab.id) ? "unloaded" : "pending";
  }
}

// Approximate Firefox's selection after a close using the metadata it exposes.
// Don't wake an unloaded tab or switch to the other half of the same split view.
function replacementTab(tab, tabs) {
  const eligible = tabs.filter(other =>
    other.windowId === tab.windowId && other.id !== tab.id &&
    !other.hidden && !other.discarded &&
    !(tab.splitViewId >= 0 && other.splitViewId === tab.splitViewId)
  );
  for (const id of [tab.successorTabId, tab.openerTabId]) {
    const match = eligible.find(other => other.id === id);
    if (match) return match;
  }
  eligible.sort((a, b) => a.index - b.index);
  return eligible.find(other => other.index > tab.index) || eligible.at(-1);
}

function isPDF(tab) {
  return /\.pdf$/i.test((tab.url || "").split(/[?#]/, 1)[0]) ||
    /\.pdf(?:$|\s+[-–—]\s+(?:pdf\.js|mozilla firefox)$)/i.test(tab.title?.trim()) ||
    /^data:application\/pdf[;,]/i.test(tab.url) ||
    /^resource:\/\/pdf\.js\//i.test(tab.favIconUrl);
}

function imageData(url) {
  return /^data:image\/(?:png|webp|gif|jpe?g|bmp|x-icon|vnd\.microsoft\.icon|svg\+xml|avif)[;,]/i.test(url);
}

// Never put raw URLs, titles or search strings in extension storage.
async function pageKeys(tab) {
  if (tab.incognito || !/^https?:\/\//i.test(tab.url)) return null;
  const url = new URL(tab.url);
  const digest = async value => {
    const bytes = new TextEncoder().encode(tab.cookieStoreId + " " + value);
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
  };
  const [page, site] = await Promise.all([
    digest(url.origin + url.pathname + url.search), digest(url.origin)
  ]);
  return {page, site};
}

class IconIndex {
  pages = new Map();
  bytes = 0;

  constructor(limit = 1500, budget = 4 * 1024 * 1024) {
    this.limit = limit;
    this.budget = budget;
  }

  get({page, site}) {
    const exact = this.pages.get(page);
    if (exact) return exact.icon;
    // A different page on this site may be all we have after session restore.
    let fallback;
    for (const entry of this.pages.values()) {
      if (entry.site === site) fallback = entry.icon;
    }
    return fallback;
  }

  put(page, entry) {
    const old = this.pages.get(page);
    if (old) {
      this.bytes -= old.icon.length;
      this.pages.delete(page);
    }
    this.pages.set(page, entry);
    this.bytes += entry.icon.length;
    const evicted = [];
    while (this.pages.size > this.limit || this.bytes > this.budget) {
      const first = this.pages.keys().next().value;
      this.bytes -= this.pages.get(first).icon.length;
      this.pages.delete(first);
      evicted.push(first);
    }
    return evicted;
  }
}

if (typeof module !== "undefined") module.exports = {customHost, replacementTab, LoadHistory, isPDF, imageData, pageKeys, IconIndex};

// Deliberate preferences are shared between containers, unlike the browsing cache.
function customHost(tab) {
  if (tab.incognito || isPDF(tab)) return "";
  try {
    const url = new URL(tab.url);
    return ["http:", "https:"].includes(url.protocol) ? url.hostname : "";
  } catch {
    return "";
  }
}
