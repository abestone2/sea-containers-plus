"use strict";

// One history and one writer for all windows, even with the sidebar closed.
const historyOfLoads = new LoadHistory();
const icons = new IconIndex();
const prefix = "icon:";
const latest = new Map();
let warning = "";
function cacheError() {
  warning = "Firefox could not save or read the icon cache. Check extension storage.";
}
const ready = browser.storage.local.get(null).then(async stored => {
  const records = Object.entries(stored).filter(([key]) => key.startsWith(prefix));
  const remove = [];
  for (const [key, entry] of records.sort((a, b) => a[1].time - b[1].time)) {
    const page = key.slice(prefix.length);
    if (entry.time < Date.now() - 90 * 86400000 || !entry.icon?.startsWith("data:image/png;")) {
      remove.push(key);
    } else {
      remove.push(...icons.put(page, entry).map(id => prefix + id));
    }
  }
  if (remove.length) await browser.storage.local.remove(remove);
}).catch(cacheError);

async function thumbnail(data) {
  const image = new Image();
  image.src = data;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  canvas.getContext("2d").drawImage(image, 0, 0, 32, 32);
  return canvas.toDataURL("image/png");
}

async function remember(tab) {
  if (tab.incognito || !/^https?:\/\//i.test(tab.url) || isPDF(tab) ||
      !imageData(tab.favIconUrl) || tab.favIconUrl.length > 524288) return;
  const last = latest.get(tab.id);
  if (last?.url === tab.url && last.data === tab.favIconUrl) return;
  const token = {url: tab.url, data: tab.favIconUrl};
  latest.set(tab.id, token);
  const [keys, icon] = await Promise.all([pageKeys(tab), thumbnail(token.data).catch(() => null), ready]);
  if (!icon || latest.get(tab.id) !== token) return;
  const old = icons.pages.get(keys.page);
  if (old?.icon === icon && Date.now() - old.time < 86400000) return;
  const entry = {icon, site: keys.site, time: Date.now()};
  const expired = icons.put(keys.page, entry);
  if (expired.length) browser.storage.local.remove(expired.map(id => prefix + id)).catch(cacheError);
  await browser.storage.local.set({[prefix + keys.page]: entry});
}

function observe(tab) {
  if (tab.incognito) return;
  historyOfLoads.observe(tab);
  // Don't associate the previous page's image with a navigation in progress.
  if (tab.status === "complete" || tab.discarded) remember(tab).catch(cacheError);
}

browser.tabs.onCreated.addListener(observe);
browser.tabs.onUpdated.addListener((id, changes, tab) => observe(tab));
browser.tabs.onRemoved.addListener(id => {
  historyOfLoads.seen.delete(id);
  latest.delete(id);
});
const initialized = browser.tabs.query({}).then(tabs => tabs.forEach(observe));

window.sea = {
  initialized,
  state: tab => historyOfLoads.state(tab),
  async cached(tab) {
    const [keys] = await Promise.all([pageKeys(tab), ready]);
    return keys && icons.get(keys);
  },
  async stats() {
    await ready;
    return {count: icons.pages.size, warning};
  },
  async clear() {
    await ready;
    latest.clear();
    icons.pages.clear();
    icons.bytes = 0;
    const keys = await browser.storage.local.getKeys();
    await browser.storage.local.remove(keys.filter(key => key.startsWith(prefix)));
    warning = "";
  }
};

// Register once across windows. Only the sidebar can add these to a menu.
for (const [id, title] of Object.entries({
  unload: "Unload Tab", reload: "Reload Tab", mute: "Mute Tab", pin: "Pin Tab",
  setIcon: "Set Custom Favicon…", removeIcon: "Remove Custom Favicon"
})) {
  browser.menus.create({
    id, title, contexts: ["link", "page"], viewTypes: ["sidebar"],
    documentUrlPatterns: [browser.runtime.getURL("sidebar.html")]
  });
}
