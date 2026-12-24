"use strict";

const frame = document.querySelector(".window");
const screenshot = frame.querySelector("img");
const glass = frame.href;
const imageVersion = new URL(glass).search;
const views = document.querySelectorAll(".views button");
for (const button of views) {
  button.addEventListener("click", () => {
    const view = button.dataset.view;
    for (const other of views) other.setAttribute("aria-pressed", String(button === other));
    frame.href = view === "liquidglass" ? glass : "screenshots/hardline-current-" + view + ".png" + imageVersion;
    screenshot.src = frame.href;
    screenshot.alt = view === "settings"
      ? "Liquid Glass settings with 85% opacity, three active downloads and 64 peers per torrent"
      : "Hardline in " + button.textContent + " with fictional transfers showing speed and progress";
  });
}

const windows = document.querySelector("#windows");
function revealWindows() {
  if (location.hash === "#windows") windows.open = true;
}
window.addEventListener("hashchange", revealWindows);
document.querySelector('a[href="#windows"]').addEventListener("click", () => windows.open = true);
revealWindows();

const copy = document.querySelector(".copy");
const command = document.querySelector(".command code");
let reset;
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(command.textContent);
    copy.textContent = "Copied";
  } catch {
    window.getSelection().selectAllChildren(command);
    copy.textContent = "Selected";
  }
  clearTimeout(reset);
  reset = setTimeout(() => copy.textContent = "Copy", 1800);
});
