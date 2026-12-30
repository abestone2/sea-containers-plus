"use strict";
const byId = id => document.getElementById(id);
const main = byId("sidebarContainer");
const tip = byId("tip");
const rows = new Map();
const groups = new Map();
const globe = "img/defaultFavicon.svg";
let sea, windowId, expanded, selected, dragged;
let messageTimer, tipTimer;

function notify(message) {
  const box = byId("message");
  box.textContent = message;
  box.hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => box.hidden = true, 4200);
}

function run(action) {
  action().catch(error => notify(error.message || "Firefox could not complete that action."));
}

function expand(id) {
  expanded = id;
  for (const [key, section] of groups) {
    section.classList.toggle("closed", key !== id);
    section.querySelector(".toggle").setAttribute("aria-expanded", String(key === id));
  }
}

function makeGroup(info) {
  const section = byId("group").content.firstElementChild.cloneNode(true);
  const id = info.cookieStoreId;
  section.dataset.identityIcon = info.icon || "undefined";
  section.dataset.identityColor = info.color || "";
  section.querySelector(".container-name").textContent = info.name;
  section.querySelector(".toggle").onclick = () => expand(expanded === id ? null : id);
  const add = section.querySelector(".new-tab");
  add.title = "Open new tab in " + info.name;
  add.setAttribute("aria-label", add.title);
  add.onclick = () => run(() => browser.tabs.create({windowId, cookieStoreId: id}));
  groups.set(id, section);
  main.append(section);
}

async function rebuildGroups() {
  const identities = await browser.contextualIdentities.query({});
  groups.clear();
  main.replaceChildren();
  makeGroup({name: "Default", cookieStoreId: "firefox-default"});
  identities.forEach(makeGroup);
  await syncTabs();
}

function describe(tab) {
  switch (sea.state(tab)) {
    case "pending": return "No load observed this session";
    case "unloaded": return "Unloaded";
    default: return tab.status === "loading" ? "Loading" : "Loaded";
  }
}

// Store only the small rendered PNG and the explicitly chosen hostname.
const customPrefix = "custom:";
const customIcons = new Map();
const picker = byId("picker");
const fileInput = byId("file");

function chooseIcon(host) {
  byId("hostname").textContent = host;
  byId("fileError").textContent = "";
  fileInput.value = "";
  picker.showModal();
}

async function renderIcon(file) {
  if (file.size > 5 * 1024 * 1024) throw new Error("Choose an image under 5 MB.");
  const reader = new FileReader();
  const image = new Image();
  try {
    image.src = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    await image.decode();
  } catch {
    throw new Error("Couldn’t read this image. Try a PNG file.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  const scale = 32 / Math.max(image.naturalWidth, image.naturalHeight);
  const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
  ctx.drawImage(image, (32 - w) / 2, (32 - h) / 2, w, h);
  return canvas.toDataURL("image/png");
}

fileInput.onchange = async () => {
  const file = fileInput.files[0];
  if (!file) return;
  const host = byId("hostname").textContent;
  try {
    const icon = await renderIcon(file);
    if (!picker.open || fileInput.files[0] !== file) return;
    await browser.storage.local.set({[customPrefix + host]: icon});
    picker.close();
  } catch (error) {
    if (fileInput.files[0] !== file) return;
    fileInput.value = "";
    byId("fileError").textContent = error.message || "Couldn’t save this icon.";
  }
};

function customChanges(changes) {
  const hosts = new Set();
  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith(customPrefix)) continue;
    const host = key.slice(customPrefix.length);
    if (change.newValue) customIcons.set(host, change.newValue);
    else customIcons.delete(host);
    hosts.add(host);
  }
  if (!hosts.size) return;
  for (const row of rows.values()) {
    if (hosts.has(customHost(row.tab))) updateImage(row, row.tab);
  }
}

function updateImage(row, tab) {
  const image = row.querySelector("img");
  const src = customIcons.get(customHost(tab)) ||
    (isPDF(tab) ? "img/pdf.svg" : imageData(tab.favIconUrl) ? tab.favIconUrl : null);
  const key = src || tab.url || globe;
  if (row.imageKey === key) return;
  row.imageKey = key;
  function display(value) {
    if (row.imageKey !== key) return;
    row.missing = value === globe;
    image.setAttribute("src", value);
    if (row.shortcut) row.shortcut.querySelector("img").setAttribute("src", value);
  }
  function fallback() {
    image.onerror = null;
    display(globe);
    sea.cached(tab).then(icon => { if (icon) display(icon); }).catch(() => {});
  }
  if (src) {
    image.onerror = fallback;
    display(src);
  } else fallback();
}

function updateRow(row, tab) {
  row.tab = tab;
  row.classList.toggle("active", tab.active);
  row.draggable = !tab.pinned;
  row.dataset.state = sea.state(tab);
  const name = tab.title || tab.url || "New tab";
  const title = row.querySelector(".tab-title");
  if (title.textContent !== name) title.textContent = name;
  // A real link gives Firefox the URL for Copy Link and the container submenu.
  if (/^(https?|file|ftp|about):/i.test(tab.url)) title.href = tab.url;
  else title.removeAttribute("href");
  const badge = row.querySelector(".badge");
  badge.textContent = [tab.pinned && "📌", tab.mutedInfo?.muted ? "🔇" : tab.audible && "🔊"]
    .filter(Boolean).join("");
  const icon = row.querySelector(".switch");
  icon.title = "Switch to " + name;
  icon.setAttribute("aria-label", icon.title);
  row.querySelector(".close-tab").setAttribute("aria-label", "Close " + name);
  const dot = row.querySelector(".indicator");
  dot.title = describe(tab);
  dot.setAttribute("aria-label", dot.title + " · " + name);
  updateImage(row, tab);
  if (row.shortcut) {
    row.shortcut.title = icon.title;
    row.shortcut.setAttribute("aria-label", icon.title);
  }
}

function makeRow(id) {
  const row = byId("row").content.firstElementChild.cloneNode(true);
  row.dataset.tabId = id;
  const icon = row.querySelector(".switch");
  icon.onclick = () => run(() => browser.tabs.update(id, {active: true}));
  row.querySelector(".close-tab").onclick = () => run(() => browser.tabs.remove(id));
  const title = row.querySelector(".tab-title");
  // Preserve native link commands, but never navigate the sidebar on a click.
  title.onclick = title.onauxclick = event => event.preventDefault();
  title.onmouseenter = () => {
    hideTip();
    if (title.scrollWidth <= title.clientWidth) return;
    tipTimer = setTimeout(() => {
      if (!title.matches(":hover")) return;
      tip.textContent = title.textContent;
      tip.hidden = false;
      position(tip, title);
    }, 400);
  };
  title.onmouseleave = hideTip;
  rows.set(id, row);
  return row;
}

function hideTip() {
  clearTimeout(tipTimer);
  tip.hidden = true;
}

function position(box, control) {
  const rect = control.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  box.style.maxWidth = Math.max(0, width - 12) + "px";
  const height = document.documentElement.clientHeight;
  box.style.left = Math.max(6, Math.min(rect.right, width - 6) - box.offsetWidth) + "px";
  const y = rect.bottom + 4 + box.offsetHeight < height - 6 ?
    rect.bottom + 4 : rect.top - box.offsetHeight - 4;
  box.style.top = Math.max(6, y) + "px";
}

// Keep Firefox's own link commands below our actions. Suppress the page
// context menu on the dot, close button and other non-title areas.
document.addEventListener("contextmenu", event => {
  hideTip();
  const control = event.target.closest(".tab-title, .pinned-tabs .switch");
  const id = Number(control?.closest("[data-tab-id]")?.dataset.tabId);
  const tab = rows.get(id)?.tab;
  if (!tab) {
    event.preventDefault();
    return;
  }
  const host = customHost(tab);
  control.menuHost = host;
  browser.menus.overrideContext({showDefaults: control.hasAttribute("href")});
  run(async () => {
    await Promise.all([
      browser.menus.update("setIcon", {enabled: !!host}),
      browser.menus.update("removeIcon", {enabled: customIcons.has(host)}),
      browser.menus.update("unload", {enabled: !tab.discarded}),
      browser.menus.update("reload", {enabled: !tab.discarded}),
      browser.menus.update("mute", {title: tab.mutedInfo?.muted ? "Unmute Tab" : "Mute Tab"}),
      browser.menus.update("pin", {title: tab.pinned ? "Unpin Tab" : "Pin Tab"})
    ]);
    await browser.menus.refresh();
  });
});

browser.menus.onClicked.addListener(info => {
  // Firefox's active tab can differ from the one represented by this title.
  // Resolve the actual clicked node, even for duplicate URLs and multiple windows.
  if (info.viewType !== "sidebar" || info.targetElementId == null) return;
  const control = browser.menus.getTargetElement(info.targetElementId);
  const id = Number(control?.closest("[data-tab-id]")?.dataset.tabId);
  if (!rows.has(id)) return;
  if (info.menuItemId === "setIcon" || info.menuItemId === "removeIcon") {
    const host = control.menuHost;
    if (!host || host !== customHost(rows.get(id).tab)) return;
    if (info.menuItemId === "setIcon") chooseIcon(host);
    else run(() => browser.storage.local.remove(customPrefix + host));
    return;
  }
  run(() => tabAction(id, info.menuItemId));
});

async function unloadTab(id) {
  // Use a fresh snapshot. Selection or ordering may have changed with the menu open.
  const tabs = await browser.tabs.query({windowId});
  const tab = tabs.find(item => item.id === id);
  if (!tab || tab.discarded) return;
  if (tab.active) {
    const next = replacementTab(tab, tabs);
    if (next) {
      await browser.tabs.update(next.id, {active: true});
    } else {
      await browser.tabs.create({windowId, cookieStoreId: tab.cookieStoreId, active: true});
    }
    const original = await browser.tabs.get(id);
    if (original.windowId !== windowId || original.discarded) return;
    if (original.active) {
      notify("The tab is still selected, so Firefox kept it loaded.");
      return;
    }
  }
  // Firefox may leave the tab loaded even when discard() resolves successfully.
  await browser.tabs.discard(id);
  if (!(await browser.tabs.get(id)).discarded) notify("Firefox kept this tab loaded.");
  await syncTabs();
}

async function tabAction(id, action) {
  if (action === "unload") return unloadTab(id);
  const tab = await browser.tabs.get(id);
  if (tab.windowId !== windowId) return;
  switch (action) {
    case "reload": if (!tab.discarded) await browser.tabs.reload(id); break;
    case "mute": await browser.tabs.update(id, {muted: !tab.mutedInfo?.muted}); break;
    case "pin": await browser.tabs.update(id, {pinned: !tab.pinned}); break;
  }
}
document.addEventListener("keydown", event => {
  if (event.key === "Escape") hideTip();
});
document.addEventListener("pointerdown", hideTip);
window.addEventListener("blur", hideTip);
window.addEventListener("scroll", hideTip);
window.addEventListener("resize", hideTip);

// A restored tab may have painted a globe before a sibling supplied a site icon.
// Batch cache writes so a startup burst does not repaint every row for every icon.
let retryTimer;
function retryMissing(changes) {
  if (!Object.values(changes).some(change => change.newValue)) return;
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    for (const row of rows.values()) {
      if (!row.missing || !/^https?:/.test(row.tab.url)) continue;
      row.imageKey = null;
      updateImage(row, row.tab);
    }
  }, 150);
}

let revision = 0;
async function syncTabs() {
  const current = ++revision;
  const tabs = await browser.tabs.query({windowId});
  if (current !== revision) return;
  const live = new Set(tabs.map(tab => tab.id));
  for (const [id, row] of rows) {
    if (live.has(id)) continue;
    row.remove();
    row.shortcut?.remove();
    rows.delete(id);
    hideTip();
  }
  const counts = new Map();
  let active;
  for (const tab of tabs) {
    const section = groups.get(tab.cookieStoreId);
    if (!section) continue;
    const row = rows.get(tab.id) || makeRow(tab.id);
    updateRow(row, tab);
    const list = section.querySelector(".tab-container");
    const index = counts.get(section) || 0;
    if (list.children[index] !== row) list.insertBefore(row, list.children[index] || null);
    counts.set(section, index + 1);
    if (tab.pinned) {
      if (!row.shortcut) {
        const shortcut = row.querySelector(".switch").cloneNode(true);
        shortcut.onclick = () => {
          expand(tab.cookieStoreId);
          row.scrollIntoView({block: "nearest"});
          row.querySelector(".switch").click();
        };
        shortcut.dataset.tabId = tab.id;
        row.shortcut = shortcut;
      }
      section.querySelector(".pinned-tabs").append(row.shortcut);
    } else {
      row.shortcut?.remove();
      row.shortcut = null;
    }
    if (tab.active) active = tab;
  }
  for (const section of groups.values()) {
    const count = counts.get(section);
    section.querySelector(".tab-count").textContent = count ? "(" + count + ")" : "";
  }
  if (active && active.id !== selected) {
    selected = active.id;
    expand(active.cookieStoreId);
    rows.get(selected).scrollIntoView({block: "nearest"});
  } else expand(expanded);
}

let scheduled = false;
function refresh() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    run(syncTabs);
  });
}

main.ondragstart = event => {
  const row = event.target.closest(".tab-item");
  if (!row || row.tab.pinned) return;
  dragged = row;
  row.classList.add("dragging");
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", String(row.tab.id));
};
function dropRow(event) {
  const row = event.target.closest(".tab-item");
  if (dragged && row && row !== dragged && !row.tab.pinned &&
      dragged.tab.cookieStoreId === row.tab.cookieStoreId) return row;
}
main.ondragover = event => {
  main.querySelector(".over")?.classList.remove("over");
  const row = dropRow(event);
  if (!row) return;
  event.preventDefault();
  row.classList.add("over");
};
main.ondrop = event => {
  const row = dropRow(event);
  if (!row) return;
  event.preventDefault();
  const from = dragged.tab, to = row.tab;
  run(() => browser.tabs.move(from.id, {index: to.index + (from.index > to.index ? 1 : 0)}));
};
main.ondragend = () => {
  dragged?.classList.remove("dragging");
  main.querySelector(".over")?.classList.remove("over");
  dragged = null;
};

run(async () => {
  windowId = (await browser.windows.getCurrent()).id;
  sea = (await browser.runtime.getBackgroundPage()).sea;
  await sea.initialized;
  browser.storage.local.onChanged.addListener(customChanges);
  try {
    const keys = await browser.storage.local.getKeys();
    const saved = await browser.storage.local.get(keys.filter(key => key.startsWith(customPrefix)));
    for (const [key, icon] of Object.entries(saved)) customIcons.set(key.slice(customPrefix.length), icon);
  } catch {
    notify("Couldn’t load custom favicons. Check extension storage.");
  }
  browser.storage.local.onChanged.addListener(retryMissing);
  for (const event of ["onCreated", "onRemoved", "onMoved", "onAttached", "onDetached", "onActivated"]) {
    browser.tabs[event].addListener(refresh);
  }
  browser.tabs.onUpdated.addListener((id, changes, tab) => {
    if (tab.windowId !== windowId) return;
    if (!rows.has(id) || "pinned" in changes || "discarded" in changes) refresh();
    else updateRow(rows.get(id), tab);
  });
  for (const event of ["onCreated", "onRemoved", "onUpdated"]) {
    browser.contextualIdentities[event].addListener(() => run(rebuildGroups));
  }
  await rebuildGroups();
});
