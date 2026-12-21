"use strict";

const frame = document.querySelector(".window");
const screenshot = frame.querySelector("img");
const views = document.querySelectorAll(".views button");
for (const button of views) {
  button.addEventListener("click", () => {
    const view = button.dataset.view;
    for (const other of views) other.setAttribute("aria-pressed", String(button === other));
    frame.dataset.view = view;
    frame.href = view === "liquidglass"
      ? "screenshots/hardline-native-liquidglass.png"
      : "screenshots/hardline-current-" + view + ".png";
    screenshot.src = frame.href;
    screenshot.alt = view === "settings"
      ? "Settings with background opacity and the warning for 128 peers"
      : view === "liquidglass"
        ? "Native macOS Liquid Glass window over the Golden Gate wallpaper with a fictional queue"
        : "Hardline in " + button.textContent + " with four sample torrents";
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

const bar = document.querySelector(".track b");
const percent = document.querySelector("#percent");
const bytes = document.querySelector("#bytes");
let progress = 68;
setInterval(() => {
  progress = progress >= 99 ? 68 : progress + 0.5;
  bar.style.transitionDuration = progress === 68 ? "0s" : "";
  bar.style.width = progress + "%";
  percent.textContent = progress.toFixed(1) + "%";
  bytes.textContent = (95.4 * progress / 100).toFixed(1) + " MiB / 95.4 MiB";
}, 500);
