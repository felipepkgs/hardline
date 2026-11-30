"use strict";
const copyButton = document.querySelector(".copy");
copyButton?.addEventListener("click", async () => {
  const commands = "brew tap felipepkgs/homebrew-hardline\nbrew install --cask hardline";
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
