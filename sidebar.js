"use strict";
const byId = id => document.getElementById(id);
const main = byId("sidebarContainer");
const menu = byId("actions");
const tip = byId("tip");
const rows = new Map();
const groups = new Map();
const globe = "img/defaultFavicon.svg";
let sea, windowId, expanded, selected, target, anchor, dragged;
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

function updateImage(row, tab) {
  const image = row.querySelector("img");
  const src = isPDF(tab) ? "img/pdf.svg" : imageData(tab.favIconUrl) ? tab.favIconUrl : null;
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
  const badge = row.querySelector(".badge");
  badge.textContent = [tab.pinned && "📌", tab.mutedInfo?.muted ? "🔇" : tab.audible && "🔊"]
    .filter(Boolean).join("");
  const icon = row.querySelector(".switch");
  icon.title = "Switch to " + name;
  icon.setAttribute("aria-label", icon.title);
  row.querySelector(".close-tab").setAttribute("aria-label", "Close " + name);
  const dot = row.querySelector(".indicator");
  dot.title = describe(tab) + " · Right-click for tab actions";
  dot.setAttribute("aria-label", dot.title + " · " + name);
  updateImage(row, tab);
  if (row.shortcut) {
    row.shortcut.title = icon.title;
    row.shortcut.setAttribute("aria-label", icon.title);
  }
  if (target === tab.id && menu.matches(":popover-open")) {
    fillMenu(tab);
    position(menu, anchor);
  }
}

function makeRow(id) {
  const row = byId("row").content.firstElementChild.cloneNode(true);
  row.dataset.tabId = id;
  const dot = row.querySelector(".indicator");
  const icon = row.querySelector(".switch");
  // The row is intentionally not a link. A missed close must do nothing.
  icon.onclick = () => run(() => browser.tabs.update(id, {active: true}));
  row.querySelector(".close-tab").onclick = () => run(() => browser.tabs.remove(id));
  row.oncontextmenu = event => {
    event.preventDefault();
    if (event.target.closest(".indicator, .switch")) openMenu(row, event.target.closest("button"));
  };
  dot.onkeydown = event => {
    if (["Enter", " ", "ContextMenu"].includes(event.key) || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      openMenu(row, dot);
    }
  };
  const title = row.querySelector(".tab-title");
  title.onmouseenter = () => {
    hideTip();
    if (title.scrollWidth <= title.clientWidth) return;
    tipTimer = setTimeout(() => {
      if (!title.matches(":hover") || menu.matches(":popover-open")) return;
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

function fillMenu(tab) {
  byId("name").textContent = tab.title || tab.url;
  const reason = tab.active ? "Switch to another tab before unloading this one." :
    tab.discarded ? "Click its icon to load it." : "Unloading can lose unsaved work.";
  byId("details").textContent = describe(tab) + ". " + reason;
  byId("unload").disabled = tab.active || tab.discarded;
  byId("reload").disabled = tab.discarded;
  byId("mute").textContent = tab.mutedInfo?.muted ? "Unmute Tab" : "Mute Tab";
  byId("pin").textContent = tab.pinned ? "Unpin Tab" : "Pin Tab";
}

function openMenu(row, control) {
  hideTip();
  target = row.tab.id;
  anchor = control;
  fillMenu(row.tab);
  menu.showPopover();
  position(menu, control);
  menu.querySelector("button:enabled").focus({preventScroll: true});
}

menu.onclick = event => {
  const button = event.target.closest("button");
  if (!button || button.disabled) return;
  const id = target;
  menu.hidePopover();
  run(async () => {
    const tab = await browser.tabs.get(id);
    if (tab.windowId !== windowId) return;
    switch (button.id) {
      case "unload":
        if (tab.active || tab.discarded) return;
        await browser.tabs.discard(id);
        if (!(await browser.tabs.get(id)).discarded) notify("Firefox kept this tab loaded.");
        await syncTabs();
        break;
      case "reload": await browser.tabs.reload(id); break;
      case "mute": await browser.tabs.update(id, {muted: !tab.mutedInfo?.muted}); break;
      case "pin": await browser.tabs.update(id, {pinned: !tab.pinned}); break;
    }
  });
};
document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    hideTip();
    if (menu.matches(":popover-open")) {
      menu.hidePopover();
      anchor?.focus({preventScroll: true});
    }
  }
});
function dismiss() {
  hideTip();
  menu.hidePopover();
}
// On platforms where contextmenu fires on mouse-down, automatic light dismissal
// closes a new popover on the matching mouse-up. Dismiss on the next press.
document.addEventListener("pointerdown", event => {
  if (!menu.contains(event.target)) dismiss();
}, true);
document.addEventListener("focusin", event => {
  if (menu.matches(":popover-open") && !menu.contains(event.target) && event.target !== anchor) dismiss();
});
window.addEventListener("blur", dismiss);
window.addEventListener("scroll", dismiss);
window.addEventListener("resize", dismiss);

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
    if (target === id) dismiss();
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
        shortcut.oncontextmenu = e => { e.preventDefault(); openMenu(row, shortcut); };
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
