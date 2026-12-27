"use strict";
const $ = selector => document.querySelector(selector);
const invoke = (name, args) => window.__TAURI__.core.invoke(name, args);
const panel = $("#panel");
const content = $("#content");
const rows = new Map();
const icon = {Unknown:"document", Folder:"folder", Archive:"package", Video:"video_file", "Disc image":"dvd_logo", Game:"puzzle"};
let current, refreshing = false, messageTimer, messageExitTimer, hintTimer, hintIndex = 0, pickerId;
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
  clearTimeout(messageTimer);
  clearTimeout(messageExitTimer);
  if (banner.hidden) {
    banner.classList.remove("visible","exiting");
    banner.hidden = false;
    requestAnimationFrame(() => {
      if (!banner.hidden && !banner.classList.contains("exiting")) banner.classList.add("visible");
    });
  } else if (banner.classList.contains("exiting")) {
    banner.classList.remove("exiting");
    banner.classList.add("visible");
  }
  messageTimer = setTimeout(() => {
    banner.classList.remove("visible");
    banner.classList.add("exiting");
    messageExitTimer = setTimeout(() => finishToast(banner),160);
  },8000);
}
function finishToast(banner) {
  if (!banner.classList.contains("exiting")) return;
  clearTimeout(messageExitTimer);
  banner.hidden = true;
  banner.classList.remove("visible","exiting");
}
$("#message").addEventListener("transitionend", event => {
  if (event.propertyName === "opacity") finishToast(event.currentTarget);
});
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
  panel.classList.remove("settings","transfer","picker");
  $(".dialog-actions").replaceChildren($("#close"));
  $("#close").replaceChildren(glyph("close"),"Close");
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
function footerAction(key,label,fn) {
  const item = button(label,fn,$(".dialog-actions"));
  item.className = key==="trash" ? "danger" : "primary";
  item.prepend(glyph(key));
  return item;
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
function rate(direction,n) {
  const span = document.createElement("span");
  span.className = direction;
  span.textContent = (direction==="download" ? "↓" : "↑") + "\u00a0" + speed(n);
  return span;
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
  if (panel.open && panel.classList.contains("picker") && !s.items.some(t=>t.id===pickerId && t.choosing)) panel.close();
  queueControls(s);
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
  $("#rates").replaceChildren(rate("download",down),"  ",rate("upload",up));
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
        if (e.key === "Enter") { e.preventDefault(); actions(t.id); return; }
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
    const details = row.querySelector(".details");
    details.textContent = t.kind + " · " + transfer;
    if (!s.suspended && !t.choosing && !t.done && !t.paused && !t.error && t.status !== "Queued") {
      details.append(" · ",rate("download",t.down));
    }
    if (!t.error && (t.up > 0 || (t.done && t.seed))) details.append(" · ",rate("upload",t.up));
    details.append(eta(t));
    const failed = Boolean(t.error) && t.status !== "Removal pending";
    const more = row.querySelector(".more");
    if (t.choosing && !more.firstElementChild) more.replaceChildren(glyph("choose"));
    if (!t.choosing && more.firstElementChild) more.textContent = "•••";
    row.dataset.status = failed ? "failed" : t.done ? "complete" : t.paused || t.status === "Queued" ? "paused" : "active";
    const failure = row.querySelector(".failure");
    failure.hidden = !failed;
    const retryButton = failure.querySelector("button");
    retryButton.textContent = t.error?.recheck ? "Review…" : "Retry";
    failure.querySelector("span").textContent = t.error?.summary || "";
    retryButton.setAttribute("aria-label", retryButton.textContent + " " + t.name);
    row.querySelector(".track").hidden = failed && !t.total;
    const percent = t.done ? 100 : t.total ? Math.min(99,Math.floor(100 * t.bytes/t.total)) : 0;
    const label = row.querySelector(".track small");
    let state = t.status;
    if (failed) state = "Needs attention";
    else if (t.done) state = t.seed ? "↑ Seeding" : "Complete";
    else if (t.paused) state = "Ⅱ Paused";
    else if (t.status === "Queued") state = "Queued";
    else if (t.choosing) state = "Choosing files";
    else if (t.total) state = `↓ ${percent}%`;
    label.textContent = state;
    const bar = row.querySelector("progress");
    bar.setAttribute("aria-label", (t.done && t.seed ? "Seeding progress" : "Download progress") + " for " + t.name);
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
async function add(source,trigger) {
  const outcome = await invoke("add",{source});
  if (panel.open && trigger?.isConnected) panel.close();
  if (outcome === "duplicate") toast("Already downloading this");
  await refresh();
}
function addDialog() {
  dialog("Add torrent");
  const form = document.createElement("form");
  form.innerHTML = '<label>Magnet link<input type="text" required placeholder="magnet:?xt=…" autocomplete="off"></label>';
  content.append(form);
  const submit = footerAction("add","Add magnet",async()=>{
    if (form.reportValidity()) await add(form.querySelector("input").value.trim(),form);
  });
  form.onsubmit = e => { e.preventDefault(); submit.click(); };
  button("Choose .torrent…",async () => {
    const path = await window.__TAURI__.dialog.open({filters:[{name:"Torrent",extensions:["torrent"]}]});
    if (path && form.isConnected) await add(path,form);
  }).prepend(glyph("reveal"));
  form.querySelector("input").focus();
}
const symbols = {
  close:"M6 6l12 12M18 6 6 18", add:"M12 4v16M4 12h16", save:"M4 12l5 5L20 6",
  pause:"M8 5v14M16 5v14", resume:"M6 4l13 8-13 8Z",
  retry:"M4 10a8 8 0 1 1 2 8M4 4v6h6",
  seed:"M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  unseed:"M6 6h12v12H6Z",
  now:"M12 3v13m-5-5 5 5 5-5M4 20h16",
  up:"M12 20V4m-6 6 6-6 6 6", down:"M12 4v16m-6-6 6 6 6-6",
  reveal:"M3 6a1 1 0 0 1 1-1h6l2 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1ZM3 10h18",
  forget:"M4 5h16M4 12h10M4 19h7m4-3h6",
  trash:"M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7",
  choose:"M4 4h16v16H4ZM8 12l3 3 5-6",
  recheck:"M17 17l4 4M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0M8 11l2 2 4-4",
  slow:"M4 18a9 9 0 1 1 16 0ZM8 10l4 5M12 7v1m6 2-1 1"
};
function glyph(key) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 24 24");
  svg.setAttribute("aria-hidden","true");
  svg.classList.add("glyph");
  const path = document.createElementNS(svg.namespaceURI,"path");
  path.setAttribute("d",symbols[key]);
  svg.append(path);
  return svg;
}

const pauseAll = $("#controls"), slowMode = $("#slow");
function queueControls(s) {
  function update(el,active,key,label,help) {
    const state = el === pauseAll ? "Paused" : "Slow";
    const name = active ? state+" · "+label : label;
    if (el.getAttribute("aria-label") === name) return;
    el.disabled = false;
    el.setAttribute("aria-label",name);
    el.classList.toggle("active",Boolean(active));
    el.title = label+" · "+help;
    el.replaceChildren(glyph(key));
    if (active) el.append(state);
  }
  update(pauseAll,s.suspended,s.suspended ? "resume":"pause",s.suspended ? "Resume all":"Pause all",
    "Individually paused transfers stay paused when the queue resumes");
  update(slowMode,s.settings.slow,"slow",s.settings.slow ? "Turn off slow mode":"Turn on slow mode",
    "Until restart · ↓ 512 KiB/s · ↑ 128 KiB/s · Lower limits still apply");
}
for (const el of [pauseAll,slowMode]) {
  el.onclick = () => run(async()=>{
    if (el.getAttribute("aria-busy")==="true") return;
    el.setAttribute("aria-busy","true");
    try {
      await invoke("control",{action:el===slowMode ? "slow" : current.suspended ? "resume_all":"pause_all"});
      await refresh();
    } finally { el.removeAttribute("aria-busy"); }
  });
}
function canPrioritize(t) {
  return !current.suspended && !t.done && !t.choosing && !t.error && (t.status==="Queued" || t.status==="Paused");
}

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
    if (canPrioritize(t)) command("Download now","now");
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
  pickerId = id;
  panel.classList.add("picker");
  content.append($("#file-picker").content.cloneNode(true));
  const list = $("#file-list"), filter = $("#file-filter"), summary = $("#selection");
  const folders = new Map();
  const rows = files.map(file=>{
    const parts = file.path.split(/[\\/]/);
    const name = parts.pop(), folder = parts.join("/");
    let group = folders.get(folder);
    if (folder && !group) {
      group = document.createElement("details");
      group.open = true;
      const heading = document.createElement("summary");
      heading.textContent = folder;
      group.append(heading);
      folders.set(folder,group);
      list.append(group);
    }
    const label = document.createElement("label");
    label.className = "check file-choice";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = true;
    const size = document.createElement("small");
    size.textContent = bytes(file.bytes);
    label.append(box,name,size);
    (group || list).append(label);
    return {file,box,label};
  });
  function update() {
    let count = 0, total = 0;
    for (const {file,box} of rows) if (box.checked) { count++; total+=file.bytes; }
    summary.textContent = count+" of "+files.length+" selected · "+bytes(total);
    $("#selection-error").hidden = count>0;
  }
  filter.oninput = () => {
    const query = filter.value.trim().toLowerCase();
    let matches = 0;
    for (const {file,label} of rows) {
      label.hidden = !file.path.toLowerCase().includes(query);
      if (!label.hidden) matches++;
    }
    for (const group of folders.values()) {
      group.hidden = !group.querySelector("label:not([hidden])");
      if (query) group.open = true;
    }
    $("#no-files").hidden = matches>0;
    $("#select-all").textContent = query ? "Select matches" : "Select all";
    $("#clear-files").textContent = query ? "Clear matches" : "Clear";
    list.scrollTop = 0;
  };
  for (const key of ["select-all","clear-files"]) {
    $("#"+key).onclick = ()=>{
      for (const {label,box} of rows) if (!label.hidden) box.checked = key==="select-all";
      update();
    };
  }
  list.onchange = update;
  update();
  footerAction("now","Download selected",async()=>{
    const selection = rows.filter(r=>r.box.checked).map(r=>r.file.index);
    if (!selection.length) { $("#select-all").focus(); return; }
    await invoke("choose",{id,selection});
    panel.close();
    await refresh();
  });
  filter.focus();
}

function actions(id) {
  const t = current.items.find(x => x.id === id);
  if (!t) return;
  dialog(t.name);
  panel.classList.add("transfer");
  text(t.error?.summary || t.status).className = t.error ? "notice" : "transfer-status";
  if (t.error && t.error.details !== t.error.summary) text(t.error.details).className = "technical";
  if (t.root) {
    const details = document.createElement("details");
    const heading = document.createElement("summary");
    heading.textContent = "Transfer details";
    const stats = document.createElement("dl");
    function stat(key,value) {
      const term = document.createElement("dt"), data = document.createElement("dd");
      term.textContent = key;
      data.textContent = value;
      stats.append(term,data);
    }
    stat("Peers",t.peers);
    stat("Connected seeds",t.seeders);
    if (!t.done) stat("Availability",t.seeders ? "Full copy online" : "Unknown");
    stat("Share ratio",t.total ? (t.uploaded/t.total).toFixed(2) : "—");
    stat("Uploaded",bytes(t.uploaded));
    if (t.added) stat("Added",new Date(t.added*1000).toLocaleString());
    stat("Destination",t.root);
    details.append(heading,stats);
    content.append(details);
  }
  async function act(action) { await invoke("action",{id,action}); panel.close(); await refresh(); }
  function command(key,label,fn) {
    const item = button(label,fn || (()=>act(key)));
    item.prepend(glyph(key));
    return item;
  }
  const divider = ()=>content.append(document.createElement("hr"));
  const pending = t.status==="Removal pending";
  divider();
  if (!pending) {
    if (t.choosing) {
      const choose = command("choose","Choose files…",()=>selectFiles(id,choose));
      choose.focus();
    } else if (t.error?.recheck) {
      text("Confirm this is the original drive and folder. Hardline will recheck all files in this torrent and may overwrite mismatched or incomplete data. Files with changed identities stay protected from Trash.");
      footerAction("recheck","Recheck and resume",()=>act("recheck"));
      $("#close").focus();
    } else if (!t.done) {
      if (t.error) command("retry","Retry",()=>act("resume"));
      else command(t.paused ? "resume":"pause",t.paused ? "Resume":"Pause");
    }
    if (canPrioritize(t)) command("now","Download now");
    command(t.seed ? "unseed":"seed",t.done ? (t.seed ? "Stop seeding":"Start seeding") :
      (t.seed ? "Disable seeding after completion":"Seed after completion"));
    if (!t.choosing) command("reveal",current.mac ? "Reveal in Finder":"Reveal in Explorer");
    const index = current.items.indexOf(t);
    if (current.items.length>1) {
      divider();
      if (index>0) command("up","Move up");
      if (index<current.items.length-1) command("down","Move down");
    }
    divider();
  }
  command("forget","Remove from list");
  if (!t.choosing) command("trash","Remove and delete files…",()=>{
    dialog("Delete downloaded files?");
    text("Move files owned by “" + t.name + "” to " + (current.mac ? "Trash" : "the Recycle Bin") + " and remove it from the queue?");
    footerAction("trash","Delete files",()=>act("trash"));
    $("#close").focus();
  }).className="danger";
}
function settings() {
  if (!current) return;
  const draft = {...current.settings};
  dialog("Settings");
  panel.classList.add("settings");
  $("#close").replaceChildren(glyph("close"),"Cancel");
  content.append($("#preferences").content.cloneNode(true));
  $("#choose").prepend(glyph("reveal"));
  const theme = $("#theme"), limit = $("#peer-limit"), opacity = $("#opacity");
  const limits = ["down_limit","up_limit","seed_minutes","ratio_limit"];
  for (const key of limits) {
    const input = $("#"+key);
    input.value = draft[key] || "";
    input.placeholder = "Unlimited";
    const error = document.createElement("small");
    error.id = key+"-error";
    error.className = "limit-error";
    error.hidden = true;
    input.setAttribute("aria-describedby",error.id);
    input.parentElement.after(error);
    input.oninput = () => {
      const n = input.valueAsNumber;
      const tooLow = (key==="down_limit" || key==="up_limit") && n>0 && n<16;
      input.setCustomValidity(tooLow ? "Use at least 16 KiB/s or leave blank for unlimited." : "");
      error.textContent = input.validationMessage;
      error.hidden = input.validity.valid;
      input.setAttribute("aria-invalid",String(!input.validity.valid));
    };
    input.onblur = () => { if (input.valueAsNumber===0) input.value=""; };
  }
  theme.value = draft.theme;
  limit.value = String(draft.peer_limit);
  $("#downloads").value = String(draft.downloads ?? 3);
  opacity.value = String(draft.opacity);
  $("#auto-select-all").checked = draft.auto_select_all;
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
  footerAction("save","Save",async () => {
    for (const key of limits) {
      const input = $("#"+key);
      if (!input.validity.valid) { input.focus(); input.scrollIntoView({block:"center"}); return; }
      draft[key] = Number(input.value);
    }
    draft.downloads = Number($("#downloads").value);
    draft.peer_limit = Number(limit.value);
    draft.auto_select_all = $("#auto-select-all").checked;
    draft.seed = $("#auto-seed").checked;
    draft.notify = $("#notify").checked;
    await invoke("save_settings",{settings:draft});
    current.settings = draft;
    panel.close();
    await refresh();
  });
  content.scrollTop = 0;
  theme.focus();
}
panel.addEventListener("close", () => {
  pickerId = null;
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
    if (source.startsWith("magnet:?")) {
      const params = new URLSearchParams(source.slice(8));
      const name = params.get("dn")?.trim();
      text(name || "Magnet link").className = "source-name";
      const hash = params.get("xt")?.replace(/^urn:btih:/i,"");
      if (hash) text(hash).className = "technical source-hash";
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "Magnet details";
      const raw = document.createElement("p");
      raw.className = "technical";
      raw.textContent = source;
      details.append(summary,raw);
      content.append(details);
    } else {
      text(source).className = "technical";
    }
    const confirm = footerAction("add","Add torrent",()=>add(source,confirm));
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
