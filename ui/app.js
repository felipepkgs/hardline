"use strict";
const $ = selector => document.querySelector(selector);
const invoke = (name, args) => window.__TAURI__.core.invoke(name, args);
const panel = $("#panel");
const content = $("#content");
const rows = new Map();
const icon = {Unknown:"document", Folder:"folder", Archive:"package", Video:"video_file", "Disc image":"dvd_logo", Game:"puzzle"};
let current, refreshing = false, messageTimer, hintTimer, hintIndex = 0;
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const hints = () => [
  "Paste a magnet link with " + (current?.mac ? "⌘V." : "Ctrl+V."),
  "Change seeding for one download in its actions menu.",
  "Drop a .torrent file anywhere in this window.",
  "Removing a torrent from the list keeps its files."
];

function toast(message) {
  const banner = $("#message");
  banner.textContent = message;
  banner.hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => banner.hidden = true, 8000);
}
function errorMessage(err) {
  const message = err.summary || String(err);
  if (!panel.open) return toast(message);
  let p = content.querySelector('[role="alert"]');
  if (!p) {
    p = document.createElement("p");
    p.setAttribute("role","alert");
    content.append(p);
  }
  p.textContent = err.details && err.details !== message ? message + " " + err.details : message;
  p.scrollIntoView({block:"nearest"});
}
async function run(fn) { try { await fn(); } catch (err) { errorMessage(err); } }
function dialog(title) {
  content.scrollTop = 0;
  panel.classList.remove("settings");
  $(".dialog-actions .primary")?.remove();
  $("#close").textContent = "Close";
  $("#panel-title").textContent = title;
  content.replaceChildren();
  $("#message").hidden = true;
  if (!panel.open) panel.showModal();
}
function button(label, fn, parent = content) {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = label;
  b.onclick = () => run(async () => { b.disabled = true; try { await fn(); } finally { b.disabled = false; } });
  parent.append(b); return b;
}
function text(value) { const p = document.createElement("p"); p.textContent = value; content.append(p); return p; }
function bytes(n) {
  let i = 0;
  while (n >= 1024 && i < 4) { n /= 1024; i++; }
  return (i === 0 ? n : n.toFixed(1)) + "\u00a0" + ["B","KiB","MiB","GiB","TiB"][i];
}
function speed(n) {
  return n >= 2 ? n.toFixed(1) + "\u00a0MiB/s" : Math.round(n * 1024) + "\u00a0KiB/s";
}
function appearance(settings) {
  document.body.dataset.theme = settings.theme;
  document.body.style.setProperty("--opacity", settings.opacity + "%");
}
function render(s) {
  current = s;
  $("#about").disabled = false;
  if (!panel.open || !panel.classList.contains("settings")) appearance(s.settings);
  document.body.dataset.platform = s.mac ? "mac" : "other";
  $("#folder").textContent = s.settings.folder;
  $("#shortcut").textContent = "or paste a magnet with " + (s.mac ? "⌘V" : "Ctrl+V");
  $("#hint span").textContent = hints()[hintIndex];
  $("#count").textContent = s.items.length + (s.items.length === 1 ? " torrent" : " torrents");
  $("#empty").hidden = s.items.length > 0;
  $("#empty").textContent = "No torrents yet.";
  const present = new Set(s.items.map(t => t.id));
  for (const [id,row] of rows) if (!present.has(id)) { row.remove(); rows.delete(id); }
  s.items.forEach((t,i) => {
    let row = rows.get(t.id);
    if (!row) {
      row = $("#row").content.firstElementChild.cloneNode(true);
      rows.set(t.id,row);
      const retry = row.querySelector(".failure button");
      retry.onclick = () => run(async () => {
        retry.disabled = true;
        try {
          await invoke("action",{id:t.id,action:"resume"});
          await refresh();
          if (retry.parentElement.hidden) row.querySelector(".more").focus();
        } finally { retry.disabled = false; }
      });
      row.querySelector(".more").onclick = () => actions(t.id);
      row.querySelector(".seed").onclick = () => run(async () => {
        const item = current.items.find(x => x.id === t.id);
        await invoke("action",{id:t.id,action:item.seed ? "unseed" : "seed"}); await refresh();
      });
      $("#rows").insertBefore(row,$("#rows").children[i] || null);
    }
    row.classList.toggle("done",t.done);
    const img = row.querySelector("img");
    const iconName = icon[t.kind] || icon.Unknown;
    const theme = document.body.dataset.theme;
    const prefix = theme === "finch" ? "finch-" : theme === "liquidglass" ? "glass-" : "";
    const src = "icons/" + prefix + iconName + ".svg";
    if (img.getAttribute("src") !== src) img.src = src;
    const title = row.querySelector("strong");
    title.textContent = t.name; title.title = t.name; title.setAttribute("aria-label",t.name);
    const transfer = t.total ? bytes(t.bytes) + " / " + bytes(t.total) : "Size pending";
    const downSpeed = !t.done && !t.paused && !t.error ? " · ↓\u00a0" + speed(t.down) : "";
    const upload = !t.error && (t.up > 0 || (t.done && t.seed)) ? " · ↑\u00a0" + speed(t.up) : "";
    row.querySelector(".details").textContent = t.kind + " · " + transfer + downSpeed + upload;
    const status = row.querySelector(".status");
    const failed = Boolean(t.error) && t.status !== "Removal pending";
    status.hidden = failed;
    status.textContent = t.status;
    row.dataset.status = failed ? "failed" : t.done ? "complete" : t.paused ? "paused" : "active";
    const failure = row.querySelector(".failure");
    failure.hidden = !failed;
    failure.querySelector("span").textContent = t.error?.summary || "";
    failure.querySelector("button").setAttribute("aria-label", "Retry " + t.name);
    row.querySelector(".track").hidden = failed && !t.total;
    const percent = t.done ? 100 : t.total ? Math.min(99,Math.floor(100 * t.bytes/t.total)) : 0;
    row.querySelector(".track small").textContent = t.total ? percent + "%" : "—";
    const bar = row.querySelector("progress");
    bar.setAttribute("aria-label", "Download progress for " + t.name);
    if (t.total) bar.value = percent; else bar.removeAttribute("value");
    const seed = row.querySelector(".seed");
    seed.hidden = !t.done; seed.textContent = t.seed ? "Seed on" : "Seed off";
    seed.setAttribute("aria-pressed", String(t.seed));
    seed.setAttribute("aria-label","Seed " + t.name);
    row.querySelector(".more").setAttribute("aria-label","Actions for " + t.name);
  });
}
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try { render(await invoke("snapshot")); } finally { refreshing = false; }
}
async function add(source) {
  const outcome = await invoke("add",{source});
  if (panel.open && content.querySelector("form")) panel.close();
  if (outcome === "duplicate") toast("Already downloading this");
  await refresh();
}
function addDialog() {
  dialog("Add torrent");
  const form = document.createElement("form");
  form.innerHTML = '<label>Magnet link<input type="text" required placeholder="magnet:?xt=…" autocomplete="off"></label><button class="primary">Add magnet</button>';
  content.append(form);
  form.onsubmit = e => { e.preventDefault(); run(() => add(form.querySelector("input").value.trim())); };
  button("Choose .torrent…",async () => {
    const path = await window.__TAURI__.dialog.open({filters:[{name:"Torrent",extensions:["torrent"]}]});
    if (path) await add(path);
  });
  form.querySelector("input").focus();
}
function actions(id) {
  const t = current.items.find(x => x.id === id);
  if (!t) return;
  dialog(t.name);
  text(t.error?.summary || t.status);
  if (t.error && t.error.details !== t.error.summary) text(t.error.details).className = "technical";
  async function act(action) { await invoke("action",{id,action}); panel.close(); await refresh(); }
  if (!t.done && t.status !== "Removal pending") {
    const resume = t.paused || t.error;
    button(t.error ? "Retry" : resume ? "Resume" : "Pause",() => act(resume ? "resume" : "pause"));
  }
  if (t.status !== "Removal pending") button(t.seed ? "Disable seeding after completion" : "Seed after completion",() => act(t.seed ? "unseed":"seed"));
  button(current.mac ? "Reveal in Finder" : "Reveal in Explorer",() => act("reveal"));
  content.append(document.createElement("hr"));
  button("Remove from list",() => act("forget"));
  button("Remove and delete files…",() => {
    dialog("Delete downloaded files?");
    text("Move files owned by “" + t.name + "” to " + (current.mac ? "Trash" : "the Recycle Bin") + " and remove it from the queue?");
    button("Delete files",() => act("trash")).className = "danger"; $("#close").focus();
  }).className = "danger";
}
function settings() {
  if (!current) return;
  const draft = {...current.settings};
  dialog("Settings");
  panel.classList.add("settings");
  $("#close").textContent = "Cancel";
  content.append($("#preferences").content.cloneNode(true));
  const theme = $("#theme"), limit = $("#peer-limit"), opacity = $("#opacity");
  theme.value = draft.theme;
  limit.value = String(draft.peer_limit);
  opacity.value = String(draft.opacity);
  $("#auto-seed").checked = draft.seed;
  $("#notify").checked = draft.notify;
  $("#chosen").textContent = draft.folder;
  function preview() {
    draft.theme = theme.value;
    draft.opacity = opacity.valueAsNumber;
    $("#glass").hidden = draft.theme !== "liquidglass";
    $("#glass output").value = draft.opacity + "%";
    opacity.setAttribute("aria-valuetext", draft.opacity + "%");
    appearance(draft);
  }
  theme.onchange = opacity.oninput = preview;
  preview();
  limit.onchange = () => $("#peer-warning").hidden = limit.value !== "128";
  limit.onchange();
  $("#choose").onclick = () => run(async () => {
    const path = await window.__TAURI__.dialog.open({directory:true});
    if (path && theme.isConnected) { draft.folder = path; $("#chosen").textContent = path; }
  });
  button("Save",async () => {
    draft.peer_limit = Number(limit.value);
    draft.seed = $("#auto-seed").checked;
    draft.notify = $("#notify").checked;
    await invoke("save_settings",{settings:draft});
    current.settings = draft;
    panel.close();
    await refresh();
  },$(".dialog-actions")).className = "primary";
  content.scrollTop = 0;
  theme.focus();
}
panel.addEventListener("close", () => {
  if (!panel.open && current) appearance(current.settings);
});
function scheduleHint() {
  clearTimeout(hintTimer);
  const canRotate = () => !document.hidden && !motion.matches && !$("#hint").matches(":hover,:focus");
  if (canRotate()) hintTimer = setTimeout(() => { if (canRotate()) nextHint(); },15000);
}
function nextHint() {
  hintIndex = (hintIndex + 1) % hints().length; $("#hint span").textContent = hints()[hintIndex]; scheduleHint();
}
$("#hint").onclick = nextHint;
for (const name of ["mouseenter","mouseleave","focus","blur"]) $("#hint").addEventListener(name,() => queueMicrotask(scheduleHint));
motion.addEventListener("change",scheduleHint);
document.addEventListener("visibilitychange",() => { scheduleHint(); if (!document.hidden) run(refresh); });
$("#add").onclick = $("#drop").onclick = addDialog; $("#settings").onclick = settings;
$("#close").onclick = () => panel.close();
$("#about").onclick = () => {
  dialog("About Hardline"); text("Hardline " + current.version + " · BitTorrent desktop client");
  const a = document.createElement("a"); a.href = "https://icons8.com"; a.textContent = "Offline icons by Icons8";
  a.onclick = e => { e.preventDefault(); run(() => invoke("attribution")); }; content.append(a);
};
document.addEventListener("paste", e => {
  const value = e.clipboardData.getData("text").trim();
  if (!panel.open && value.startsWith("magnet:?")) { e.preventDefault(); run(() => add(value)); }
});
document.ondragover = e => { e.preventDefault(); document.body.classList.add("drag"); };
document.ondragleave = e => { if (!e.relatedTarget) document.body.classList.remove("drag"); };
document.ondrop = e => {
  e.preventDefault(); document.body.classList.remove("drag");
  const files = Array.from(e.dataTransfer.files);
  const link = (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain")).trim();
  run(async () => {
    if (!files.length) { if (!link.startsWith("magnet:?")) throw Error("Drop a .torrent file or magnet link."); return add(link); }
    for (const f of files) {
      if (!f.name.toLowerCase().endsWith(".torrent") || f.size > 64*1024*1024) throw Error("Choose a .torrent file under 64 MiB.");
      if (await invoke("drop_file",await f.arrayBuffer()) === "duplicate") toast("Already downloading this");
    }
    await refresh();
  });
};
run(refresh); scheduleHint();
setInterval(() => { if (!document.hidden) run(refresh); },1000);
