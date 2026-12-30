const test = require("node:test");
const assert = require("node:assert/strict");
const {replacementTab, LoadHistory, isPDF, imageData, pageKeys, IconIndex} = require("../model.js");

test("restored, loaded, discarded, reloaded and new session", () => {
  const history = new LoadHistory();
  const tab = {url: "https://example.org/", id: 7, discarded: true};
  history.observe(tab);
  assert.equal(history.state(tab), "pending");
  tab.discarded = false;
  history.observe(tab);
  assert.equal(history.state(tab), "loaded");
  tab.discarded = true;
  history.observe(tab);
  assert.equal(history.state(tab), "unloaded");
  assert.equal(new LoadHistory().state(tab), "pending");
  tab.discarded = false;
  assert.equal(history.state(tab), "loaded");
});

test("PDF hints and ordinary URLs", () => {
  for (const url of ["file:///doc.PDF#page=23", "https://example.org/a.pdf?download", "data:application/pdf;base64,AAA"]) {
    assert.ok(isPDF({url}));
  }
  assert.ok(isPDF({title: "Kant.pdf"}));
  assert.ok(!isPDF({url: "https://example.org/?q=old.pdf", title: "Research"}));
  assert.ok(!isPDF({url: "https://example.org/notes.pdf.html"}));
});

test("only embedded image data", () => {
  assert.ok(imageData("data:image/svg+xml;base64,ABC"));
  assert.ok(imageData("data:image/png;base64,ABC"));
  assert.ok(!imageData("https://example.org/favicon.ico"));
  assert.ok(!imageData("data:text/html,abc"));
  assert.ok(!imageData(undefined));
});

test("exact pages before site fallback, no cross-container or private storage", async () => {
  const index = new IconIndex();
  const tab = {cookieStoreId: "firefox-default", url: "https://example.org/a?q=secret"};
  const a = await pageKeys(tab);
  const b = await pageKeys({...tab, url: "https://example.org/b"});
  const c = await pageKeys({...tab, url: "https://example.org/c"});
  assert.deepEqual(await pageKeys({...tab, url: tab.url+"#here"}), a);
  assert.ok(!JSON.stringify(a).includes("secret"));
  index.put(a.page, {site: a.site, icon: "A"});
  index.put(b.page, {site: b.site, icon: "B"});
  assert.equal(index.get(a), "A");
  assert.equal(index.get(c), "B");
  assert.equal(index.get(await pageKeys({...tab, cookieStoreId:"firefox-container-1"})), undefined);
  assert.equal(index.get(await pageKeys({...tab, url:"http://example.org/a"})), undefined);
  assert.equal(await pageKeys({...tab, incognito:true}), null);
  assert.equal(await pageKeys({url: "file:///Users/test/doc.txt"}), null);
});

test("both cache bounds and replacement accounting", () => {
  const index = new IconIndex(2, 8);
  index.put("a", {icon: "aaa"});
  index.put("b", {icon: "bbb"});
  assert.deepEqual(index.put("c", {icon: "cc"}), ["a"]);
  assert.deepEqual(index.put("b", {icon: "1234567"}), ["c"]);
  assert.equal(index.bytes, 7);
});

test("prefer a designated successor, then the opener, then a neighbor", () => {
  const tabs = [0, 1, 2, 3].map(index => ({index, id: index + 10, windowId: 1}));
  const [opener, active, right, successor] = tabs;
  active.successorTabId = successor.id;
  active.openerTabId = opener.id;
  assert.equal(replacementTab(active, tabs), successor);
  successor.discarded = true;
  assert.equal(replacementTab(active, tabs), opener);
  delete active.openerTabId;
  assert.equal(replacementTab(active, tabs), right);
  assert.equal(replacementTab(right, tabs), active);
});

test("use Firefox ordering, excluding hidden, unloaded, split partners and other windows", () => {
  const tabs = [0, 1, 2, 3, 4, 5, 6].map(index =>
    ({index, id: index, windowId: 1, splitViewId: -1}));
  const [left, active, hidden, away, partner, sleeping, right] = tabs;
  hidden.hidden = true;
  away.windowId = 2;
  partner.splitViewId = active.splitViewId = 42;
  sleeping.discarded = true;
  active.successorTabId = sleeping.id;
  active.openerTabId = hidden.id;
  assert.equal(replacementTab(active, tabs.reverse()), right);
  right.discarded = true;
  assert.equal(replacementTab(active, tabs), left);
  left.discarded = true;
  assert.equal(replacementTab(active, tabs), undefined);
  assert.equal(replacementTab(active, [active]), undefined);
});

test("custom sites share an exact hostname across containers and exclude PDFs", () => {
  const {customHost} = require("../model.js");
  const url = "https://Example.org:8443/a?b";
  assert.equal(customHost({url, cookieStoreId: "personal"}), "example.org");
  assert.equal(customHost({url:"http://example.org/b", discarded:true}), "example.org");
  assert.equal(customHost({url:"https://www.example.org/"}), "www.example.org");
  assert.equal(customHost({url, incognito:true}), "");
  for (const value of ["about:home", "file:///test", "https://example.org/a.pdf", "invalid"])
    assert.equal(customHost({url:value}), "");
});
