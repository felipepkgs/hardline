"use strict";
const copyButton = document.querySelector(".copy");
copyButton?.addEventListener("click", async () => {
  const commands = "brew install --cask felipepkgs/hardline/hardline";
  try {
    await navigator.clipboard.writeText(commands);
    copyButton.textContent = "Copied";
    setTimeout(() => copyButton.textContent = "Copy", 1800);
  } catch {
    copyButton.textContent = "Select commands";
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(document.querySelector(".command code"));
    selection.removeAllRanges();
    selection.addRange(range);
  }
});

const preview = document.querySelector(".preview");
const progressFill = preview?.querySelector(".torrent:not(.complete) .progress b");
const progressValue = preview?.querySelector(".torrent:not(.complete) .progress-value");
let progress = 68;

window.setInterval(() => {
  if (!progressFill || !progressValue) return;
  progress = progress >= 99 ? 68 : Math.min(99, progress + 0.5);
  progressFill.style.width = `${progress}%`;
  progressValue.textContent = `${progress.toFixed(1)}%`;
}, 500);
