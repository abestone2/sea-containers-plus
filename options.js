"use strict";
(async () => {
  const {sea} = await browser.runtime.getBackgroundPage();
  const status = document.getElementById("stats");
  const {count, warning} = await sea.stats();
  status.textContent = warning || count + (count === 1 ? " saved icon" : " saved icons");
  document.getElementById("clear").onclick = async () => {
    try {
      await sea.clear();
      status.textContent = "Automatic cache cleared. Custom icons were kept.";
    } catch {
      status.textContent = "Firefox could not clear the cache.";
    }
  };
})();
