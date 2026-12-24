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
const averages = new Map();
function eta(t) {
  if (!t.down || t.paused || t.done || t.error || !t.total || t.status !== "Downloading") {
    averages.delete(t.id);
    return "";
  }
  const rate = (averages.get(t.id) ?? t.down) * .8 + t.down * .2;
  averages.set(t.id,rate);
  const minutes = Math.ceil((t.total-t.bytes)/(rate*1048576*60));
  return " · " + (minutes < 2 ? "<2 min" : minutes < 60 ? minutes+" min" : Math.floor(minutes/60)+"h "+minutes%60+"m") + " left";
}
const search = $("#search");
function filterRows() {
  const query = search.value.trim().toLowerCase();
  let matches = 0;
  for (const row of rows.values()) {
    row.hidden = !row.querySelector("strong").textContent.toLowerCase().includes(query);
    if (!row.hidden) matches++;
  }
  $("#empty").hidden = matches > 0;
  $("#empty").textContent = query ? "No matching transfers." : "No torrents yet.";
}
search.oninput = filterRows;
document.addEventListener("keydown", e => {
  if (panel.open || !current || e.isComposing) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
    e.preventDefault();
    search.hidden = false;
    search.focus();
    search.select();
    return;
  }
  if (e.key === "Escape" && !search.hidden) {
    search.hidden = true;
    search.value = "";
    filterRows();
    $("#drop").focus();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (["ArrowDown","ArrowUp"].includes(e.key) && (e.target === search || e.target.matches("article,body,#drop"))) {
    const visible = [...document.querySelectorAll("article:not([hidden])")];
    const index = visible.indexOf(e.target);
    e.preventDefault();
    visible[index < 0 ? 0 : index + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
  }
});
function render(s) {
  current = s;
  $("#controls").disabled = false;
  $("#controls").textContent = [s.suspended && "Paused",s.settings.slow && "Slow"].filter(Boolean).join(" · ") || "Controls…";
  $("#about").disabled = false;
  if (!panel.open || !panel.classList.contains("settings")) appearance(s.settings);
  document.body.dataset.platform = s.mac ? "mac" : "other";
  $("#folder").textContent = s.settings.folder;
  $("#shortcut").textContent = "or paste a magnet with " + (s.mac ? "⌘V" : "Ctrl+V");
  $("#hint span").textContent = hints()[hintIndex];
  $("#count").textContent = s.items.length + (s.items.length === 1 ? " torrent" : " torrents");
  const down = s.items.reduce((sum,t)=>sum+(t.down||0),0);
  const up = s.items.reduce((sum,t)=>sum+(t.up||0),0);
  $("#rates").hidden = !(down || up);
  $("#rates").textContent = "↓ " + speed(down) + "  ↑ " + speed(up);
  $("#hint").hidden = !$("#rates").hidden;
  const present = new Set(s.items.map(t => t.id));
  for (const [id,row] of rows) if (!present.has(id)) { row.remove(); rows.delete(id); averages.delete(id); }
  s.items.forEach((t,i) => {
    let row = rows.get(t.id);
    if (!row) {
      row = $("#row").content.firstElementChild.cloneNode(true);
      rows.set(t.id,row);
      row.tabIndex = 0;
      row.onkeydown = e => {
        if (e.target !== row || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === "Enter") actions(t.id);
        if (e.key !== " ") return;
        e.preventDefault();
        const item = current.items.find(x=>x.id===t.id);
        if (!item || item.choosing || item.done || item.error || item.status === "Removal pending") return;
        run(async () => {
          await invoke("action",{id:t.id,action:item.paused ? "resume":"pause"});
          await refresh();
        });
      };
      const retry = row.querySelector(".failure button");
      retry.onclick = () => run(async () => {
        if (current.items.find(item=>item.id===t.id)?.error?.recheck) return actions(t.id);
        retry.disabled = true;
        try {
          await invoke("action",{id:t.id,action:"resume"});
          await refresh();
          if (retry.parentElement.hidden) row.querySelector(".more").focus();
        } finally { retry.disabled = false; }
      });
      row.querySelector(".more").onclick = () => actions(t.id);
      row.oncontextmenu = event => {
        if (!window.__TAURI__.menu) return;
        event.preventDefault();
        run(() => contextMenu(t.id));
      };
      row.querySelector(".seed").onclick = () => run(async () => {
        const item = current.items.find(x => x.id === t.id);
        await invoke("action",{id:t.id,action:item.seed ? "unseed" : "seed"}); await refresh();
      });
    }
    if ($("#rows").children[i] !== row) $("#rows").insertBefore(row,$("#rows").children[i] || null);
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
    const downSpeed = !s.suspended && !t.choosing && !t.done && !t.paused && !t.error && t.status !== "Queued" ? " · ↓\u00a0" + speed(t.down) : "";
    const upload = !t.error && (t.up > 0 || (t.done && t.seed)) ? " · ↑\u00a0" + speed(t.up) : "";
    row.querySelector(".details").textContent = t.kind + " · " + transfer + downSpeed + upload + eta(t);
    const status = row.querySelector(".status");
    const failed = Boolean(t.error) && t.status !== "Removal pending";
    status.hidden = failed;
    const more = row.querySelector(".more");
    more.textContent = t.choosing ? "☑" : "•••";
    status.textContent = t.status;
    row.dataset.status = failed ? "failed" : t.done ? "complete" : t.paused || t.status === "Queued" ? "paused" : "active";
    const failure = row.querySelector(".failure");
    failure.hidden = !failed;
    const retryButton = failure.querySelector("button");
    retryButton.textContent = t.error?.recheck ? "Review…" : "Retry";
    failure.querySelector("span").textContent = t.error?.summary || "";
    retryButton.setAttribute("aria-label", retryButton.textContent + " " + t.name);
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
    row.querySelector(".more").setAttribute("aria-label",(t.choosing ? "Choose files for " : "Actions for ") + t.name);
  });
  filterRows();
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
$("#controls").onclick = () => {
  dialog("Transfer queue");
  async function control(action) {
    await invoke("control",{action});
    panel.close();
    await refresh();
  }
  text("Resume all keeps individually paused transfers on hold.");
  button(current.suspended ? "Resume all" : "Pause all", () => control(current.suspended ? "resume_all" : "pause_all"));
  text("Slow mode caps downloads at 512 KiB/s and uploads at 128 KiB/s until restart. Lower limits still apply.");
  button(current.settings.slow ? "Turn off slow mode" : "Turn on slow mode", () => control("slow"));
};

let menu;
async function contextMenu(id) {
  const t = current.items.find(x=>x.id===id);
  if (!t) return;
  const items = [{text:"Transfer details…",action:()=>actions(id)}];
  function command(text,action) {
    items.push({text,action:()=>run(async()=>{ await invoke("action",{id,action}); await refresh(); })});
  }
  if (!t.done && !t.error && !t.choosing && t.status !== "Removal pending") {
    command(t.paused ? "Resume" : "Pause",t.paused ? "resume" : "pause");
    if (!current.suspended) command("Download now","now");
  }
  if (!t.choosing) command(current.mac ? "Reveal in Finder" : "Reveal in Explorer","reveal");
  await menu?.close();
  menu = await window.__TAURI__.menu.Menu.new({items});
  await menu.popup();
}

async function selectFiles(id,trigger) {
  const files = await invoke("choices",{id});
  if (!panel.open || !trigger.isConnected || !files.length) return;
  dialog("Choose files");
  text("Skipped files can appear as placeholders or contain pieces shared with selected files.");
  const boxes = [];
  button("Select all",()=>boxes.forEach(b=>b.checked=true));
  button("Clear",()=>boxes.forEach(b=>b.checked=false));
  for (const file of files) {
    const label = document.createElement("label");
    label.className = "check file-choice";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = true;
    boxes.push(box);
    label.append(box,file.path+" · "+bytes(file.bytes));
    content.append(label);
  }
  button("Download selected",async()=>{
    const selection = files.filter((_,i)=>boxes[i].checked).map(f=>f.index);
    if (!selection.length) throw Error("Select at least one file.");
    await invoke("choose",{id,selection});
    panel.close();
    await refresh();
  },$(".dialog-actions")).className = "primary";
}

function actions(id) {
  const t = current.items.find(x => x.id === id);
  if (!t) return;
  dialog(t.name);
  text(t.error?.summary || t.status);
  if (t.error && t.error.details !== t.error.summary) text(t.error.details).className = "technical";
  async function act(action) { await invoke("action",{id,action}); panel.close(); await refresh(); }
  if (t.root) {
    text("Destination · "+t.root).className = "technical";
    const ratio = t.total ? (t.uploaded/t.total).toFixed(2) : "—";
    text(t.peers+" peers · "+t.seeders+" connected seeds · Ratio "+ratio+" · Uploaded "+bytes(t.uploaded));
    if (!t.done) text("Availability · "+(t.seeders ? "At least one complete copy connected" : "Unknown"));
    if (t.added) text("Added "+new Date(t.added*1000).toLocaleString());
  }
  if (t.choosing) {
    const choose = button("Choose files…",()=>selectFiles(id,choose));
    choose.className = "primary";
    choose.focus();
  } else if (t.error?.recheck && t.status !== "Removal pending") {
    text("Confirm this is the original drive and folder. Hardline will recheck all files in this torrent and may overwrite mismatched or incomplete data. Files with changed identities stay protected from Trash.");
    button("Recheck and resume", () => act("recheck")).className = "primary";
    $("#close").focus();
  } else if (!t.done && t.status !== "Removal pending") {
    const resume = t.paused || t.error;
    button(t.error ? "Retry" : resume ? "Resume" : "Pause",() => act(resume ? "resume" : "pause"));
  }
  if (t.status !== "Removal pending") button(t.seed ? "Disable seeding after completion" : "Seed after completion",() => act(t.seed ? "unseed":"seed"));
  if (t.status !== "Removal pending") {
    const index = current.items.indexOf(t);
    if (!t.done && !t.choosing && !t.error && !current.suspended) button("Download now",()=>act("now"));
    if (index > 0) button("Move up",()=>act("up"));
    if (index < current.items.length-1) button("Move down",()=>act("down"));
  }
  if (!t.choosing) button(current.mac ? "Reveal in Finder" : "Reveal in Explorer",() => act("reveal"));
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
  const limits = ["down_limit","up_limit","seed_minutes","ratio_limit"];
  for (const key of limits) $("#"+key).value = draft[key] ?? 0;
  theme.value = draft.theme;
  limit.value = String(draft.peer_limit);
  $("#downloads").value = String(draft.downloads ?? 3);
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
    for (const key of limits) {
      const input = $("#"+key);
      if (!input.reportValidity()) return;
      draft[key] = Number(input.value);
    }
    draft.downloads = Number($("#downloads").value);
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
    let added = 0, duplicates = 0, failed = 0;
    for (const f of files) {
      try {
        if (!f.name.toLowerCase().endsWith(".torrent") || f.size > 64*1024*1024) throw Error("Choose a .torrent file under 64 MiB.");
        if (await invoke("drop_file",await f.arrayBuffer()) === "duplicate") duplicates++;
        else added++;
      } catch (error) {
        if (files.length === 1) throw error;
        failed++;
      }
    }
    if (files.length > 1) toast(added+" added · "+duplicates+" duplicates · "+failed+" failed");
    else if (duplicates) toast("Already downloading this");
    await refresh();
  });
};
run(refresh); scheduleHint();
let idleTicks = 0;
setInterval(() => {
  if (document.hidden) return;
  const idle = current?.suspended || current?.items.every(t=>t.choosing || t.paused || t.error || (t.done && !t.seed));
  if (idle && ++idleTicks < 10) return;
  idleTicks = 0;
  run(refresh);
},1000);

if (window.__TAURI__.event) {
  const pending = [];
  function promptNext() {
    if (panel.open || !pending.length) return;
    const source = pending.shift();
    dialog("Add external torrent?");
    text(source).className = "technical";
    button("Add torrent", async()=>{ await add(source); panel.close(); });
    $("#close").focus();
  }
  async function receive() {
    pending.push(...await invoke("imports"));
    promptNext();
  }
  panel.addEventListener("close",promptNext);
  run(async()=>{
    await window.__TAURI__.event.listen("open-sources",()=>run(receive));
    await receive();
  });
}
