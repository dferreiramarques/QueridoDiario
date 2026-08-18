import * as auth from "./auth.js";
import { createEntry, listEntries, getEntryDetail, getMediaBlob, deleteEntry } from "./entries.js";
import { exportBackup, downloadBackup, importBackup } from "./backup.js";
import { AudioRecorder } from "./audio.js";

const MOODS = ["😄", "🙂", "😐", "🙁", "😢", "😡", "😰", "🥱", "🥰", "😴", "🤒", "🎉"];

const state = {
  groupMode: "month",
  selectedMood: "",
  pendingAudio: [], // { blob, mime, url }
  pendingMedia: [], // { type, mime, blob, url }
  detailUrls: [],
  currentDetailId: null,
};

const recorder = new AudioRecorder();
let recordTimer = null;
let recordSeconds = 0;

// ---------- small utils ----------

function $(id) { return document.getElementById(id); }

function showScreen(id) {
  document.querySelectorAll(".screen").forEach((el) => el.classList.remove("active"));
  $(id).classList.add("active");
}

let toastTimer = null;
function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function showConfirm({ title, message, confirmLabel = "Confirmar", cancelLabel = "Cancelar", danger = false }) {
  return new Promise((resolve) => {
    const root = $("modal-root");
    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-sheet">
          <h2>${escapeHtml(title)}</h2>
          <p class="muted">${escapeHtml(message)}</p>
          <div class="modal-actions">
            <button class="btn btn-ghost" id="modal-cancel">${escapeHtml(cancelLabel)}</button>
            <button class="btn btn-primary${danger ? " btn-danger-solid" : ""}" id="modal-confirm">${escapeHtml(confirmLabel)}</button>
          </div>
        </div>
      </div>`;
    root.querySelector("#modal-cancel").onclick = () => { root.innerHTML = ""; resolve(false); };
    root.querySelector("#modal-confirm").onclick = () => { root.innerHTML = ""; resolve(true); };
  });
}

function fmtDateTime(iso) {
  return new Intl.DateTimeFormat("pt-PT", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(new Date(iso));
}

function fmtCardDate(iso) {
  return new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

// ---------- ISO week helpers ----------

function isoWeekInfo(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return { isoYear: d.getUTCFullYear(), week };
}

function groupKeyFor(date, mode) {
  if (mode === "year") return `${date.getFullYear()}`;
  if (mode === "month") return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  const { isoYear, week } = isoWeekInfo(date);
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

function groupLabelFor(date, mode) {
  if (mode === "year") {
    return new Intl.DateTimeFormat("pt-PT", { year: "numeric" }).format(date);
  }
  if (mode === "month") {
    const label = new Intl.DateTimeFormat("pt-PT", { month: "long", year: "numeric" }).format(date);
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  const { isoYear, week } = isoWeekInfo(date);
  return `Semana ${week} · ${isoYear}`;
}

// ---------- AUTH SCREEN ----------

async function renderAuthScreen() {
  const hasAccount = await auth.hasAccount();
  $("form-register").classList.toggle("hidden", hasAccount);
  $("form-login").classList.toggle("hidden", !hasAccount);
  $("form-import-restore").classList.add("hidden");
  $("btn-show-restore").classList.remove("hidden");
  $("auth-subtitle").textContent = hasAccount
    ? "Introduz a tua password para abrir o diário."
    : "Cria um utilizador e password para proteger o teu diário. Ficam guardados só neste telemóvel.";
  showScreen("screen-auth");
}

$("form-register").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = $("reg-username").value.trim();
  const password = $("reg-password").value;
  const password2 = $("reg-password2").value;
  if (password !== password2) return toast("As passwords não coincidem.");
  try {
    await auth.register(username, password);
    toast("Diário criado 🎉");
    await enterApp();
  } catch (err) {
    toast(err.message);
  }
});

$("form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = $("login-username").value.trim();
  const password = $("login-password").value;
  try {
    await auth.login(username, password);
    await enterApp();
  } catch (err) {
    toast(err.message);
  }
});

$("btn-reset-account").addEventListener("click", async () => {
  const ok = await showConfirm({
    title: "Apagar o diário?",
    message: "Isto apaga permanentemente todas as entradas guardadas neste telemóvel. Só faz isto se não tiveres um backup para restaurar depois.",
    confirmLabel: "Apagar tudo",
    danger: true,
  });
  if (!ok) return;
  await auth.wipeEverything();
  toast("Diário apagado.");
  await renderAuthScreen();
});

$("btn-show-restore").addEventListener("click", () => {
  $("form-register").classList.add("hidden");
  $("form-login").classList.add("hidden");
  $("form-import-restore").classList.remove("hidden");
  $("btn-show-restore").classList.add("hidden");
});

$("form-import-restore").addEventListener("submit", async (e) => {
  e.preventDefault();
  const file = $("restore-file").files[0];
  if (!file) return toast("Escolhe um ficheiro de backup.");
  const hasAccount = await auth.hasAccount();
  if (hasAccount) {
    const ok = await showConfirm({
      title: "Substituir diário existente?",
      message: "Já existe um diário neste telemóvel. Restaurar este backup vai substituir todas as entradas atuais.",
      confirmLabel: "Substituir",
      danger: true,
    });
    if (!ok) return;
  }
  try {
    const result = await importBackup(file, { replaceExisting: hasAccount });
    toast(`Diário restaurado: ${result.entryCount} entradas.`);
    await renderAuthScreen();
    $("login-username").value = result.username;
  } catch (err) {
    toast(err.message || "Não foi possível ler este backup.");
  }
});

async function enterApp() {
  state.groupMode = "month";
  document.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c.dataset.group === "month"));
  showScreen("screen-book");
  await renderEntriesList();
}

// ---------- BOOK SCREEN ----------

async function renderEntriesList() {
  const listEl = $("entries-list");
  const emptyEl = $("empty-state");
  let summaries;
  try {
    summaries = await listEntries();
  } catch (err) {
    toast(err.message);
    return;
  }
  listEl.innerHTML = "";

  if (summaries.length === 0) {
    emptyEl.classList.remove("hidden");
    return;
  }
  emptyEl.classList.add("hidden");

  const groups = [];
  const groupIndex = new Map();
  for (const item of summaries) {
    const date = new Date(item.createdAt);
    const key = groupKeyFor(date, state.groupMode);
    if (!groupIndex.has(key)) {
      const group = { label: groupLabelFor(date, state.groupMode), items: [] };
      groupIndex.set(key, group);
      groups.push(group);
    }
    groupIndex.get(key).items.push(item);
  }

  const frag = document.createDocumentFragment();
  for (const group of groups) {
    const header = document.createElement("div");
    header.className = "group-header";
    header.textContent = group.label;
    frag.appendChild(header);
    for (const item of group.items) frag.appendChild(renderEntryCard(item));
  }
  listEl.appendChild(frag);
}

function renderEntryCard(item) {
  const card = document.createElement("div");
  card.className = "entry-card";

  const audioCount = item.mediaMeta.filter((m) => m.type === "audio").length;
  const photoCount = item.mediaMeta.filter((m) => m.type === "photo").length;
  const videoCount = item.mediaMeta.filter((m) => m.type === "video").length;

  const metaBits = [];
  if (audioCount) metaBits.push(`🎙️ ${audioCount}`);
  if (photoCount) metaBits.push(`📷 ${photoCount}`);
  if (videoCount) metaBits.push(`🎬 ${videoCount}`);

  card.innerHTML = `
    <div class="entry-card-top">
      <span class="entry-mood">${item.mood || "📝"}</span>
      <span class="entry-date">${fmtCardDate(item.createdAt)}</span>
    </div>
    ${item.excerpt ? `<p class="entry-excerpt">${escapeHtml(item.excerpt)}</p>` : ""}
    ${metaBits.length ? `<div class="entry-meta-row">${metaBits.map((b) => `<span>${b}</span>`).join("")}</div>` : ""}
  `;
  card.addEventListener("click", () => openEntryDetail(item.id));
  return card;
}

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", async () => {
    document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    state.groupMode = chip.dataset.group;
    await renderEntriesList();
  });
});

$("btn-settings").addEventListener("click", async () => {
  $("settings-username").textContent = `👤 ${(await auth.getUsername()) || ""}`;
  showScreen("screen-settings");
});

// ---------- NEW ENTRY SCREEN ----------

function resetEntryForm() {
  state.selectedMood = "";
  state.pendingAudio.forEach((a) => URL.revokeObjectURL(a.url));
  state.pendingMedia.forEach((m) => URL.revokeObjectURL(m.url));
  state.pendingAudio = [];
  state.pendingMedia = [];
  $("entry-text").value = "";
  $("audio-list").innerHTML = "";
  $("media-grid").innerHTML = "";
  renderMoodGrid();
  $("entry-timestamp").textContent = fmtDateTime(new Date().toISOString());
  $("input-photo").value = "";
  $("input-video").value = "";
  $("input-gallery").value = "";
  setRecordingUI(false);
}

function renderMoodGrid() {
  const grid = $("mood-grid");
  grid.innerHTML = "";
  for (const emoji of MOODS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mood-opt" + (state.selectedMood === emoji ? " selected" : "");
    btn.textContent = emoji;
    btn.addEventListener("click", () => {
      state.selectedMood = state.selectedMood === emoji ? "" : emoji;
      renderMoodGrid();
    });
    grid.appendChild(btn);
  }
}

$("btn-new-entry").addEventListener("click", () => {
  resetEntryForm();
  showScreen("screen-entry-form");
});

function hasFormContent() {
  return !!($("entry-text").value.trim() || state.selectedMood || state.pendingAudio.length || state.pendingMedia.length);
}

$("btn-cancel-entry").addEventListener("click", async () => {
  if (hasFormContent()) {
    const ok = await showConfirm({ title: "Descartar entrada?", message: "Vais perder o que escreveste nesta entrada.", confirmLabel: "Descartar", danger: true });
    if (!ok) return;
  }
  showScreen("screen-book");
});

$("btn-save-entry").addEventListener("click", async () => {
  if (!hasFormContent()) return toast("Escreve algo, grava um áudio ou adiciona um ficheiro antes de guardar.");
  $("btn-save-entry").disabled = true;
  try {
    const mediaFiles = [];
    for (const a of state.pendingAudio) {
      mediaFiles.push({ type: "audio", mime: a.mime, arrayBuffer: await a.blob.arrayBuffer() });
    }
    for (const m of state.pendingMedia) {
      mediaFiles.push({ type: m.type, mime: m.mime, arrayBuffer: await m.blob.arrayBuffer() });
    }
    await createEntry({ text: $("entry-text").value.trim(), mood: state.selectedMood, mediaFiles });
    toast("Entrada guardada 📔");
    showScreen("screen-book");
    await renderEntriesList();
  } catch (err) {
    toast(err.message || "Não foi possível guardar a entrada.");
  } finally {
    $("btn-save-entry").disabled = false;
  }
});

// -- audio recording --

function setRecordingUI(active) {
  $("btn-record").classList.toggle("recording", active);
  if (!active) {
    $("record-status").textContent = "Toca para gravar";
    clearInterval(recordTimer);
  }
}

$("btn-record").addEventListener("click", async () => {
  if (!recorder.mediaRecorder) {
    try {
      await recorder.start();
    } catch (err) {
      return toast(err.message || "Não foi possível aceder ao microfone.");
    }
    recordSeconds = 0;
    setRecordingUI(true);
    recordTimer = setInterval(() => {
      recordSeconds++;
      const m = Math.floor(recordSeconds / 60), s = recordSeconds % 60;
      $("record-status").textContent = `A gravar… ${m}:${String(s).padStart(2, "0")}`;
    }, 1000);
  } else {
    try {
      const { blob, mime } = await recorder.stop();
      setRecordingUI(false);
      const url = URL.createObjectURL(blob);
      state.pendingAudio.push({ blob, mime, url });
      renderAudioList();
    } catch (err) {
      setRecordingUI(false);
      toast(err.message || "Erro ao gravar áudio.");
    }
  }
});

function renderAudioList() {
  const list = $("audio-list");
  list.innerHTML = "";
  state.pendingAudio.forEach((a, idx) => {
    const item = document.createElement("div");
    item.className = "attachment-item";
    item.innerHTML = `<audio controls src="${a.url}"></audio><button type="button" class="remove-btn" aria-label="Remover">✕</button>`;
    item.querySelector(".remove-btn").addEventListener("click", () => {
      URL.revokeObjectURL(a.url);
      state.pendingAudio.splice(idx, 1);
      renderAudioList();
    });
    list.appendChild(item);
  });
}

// -- photo / video --

async function addMediaFiles(fileList, forcedType) {
  for (const file of Array.from(fileList)) {
    const type = forcedType || (file.type.startsWith("video") ? "video" : "photo");
    const url = URL.createObjectURL(file);
    state.pendingMedia.push({ type, mime: file.type || (type === "video" ? "video/mp4" : "image/jpeg"), blob: file, url });
  }
  renderMediaGrid();
}

$("input-photo").addEventListener("change", (e) => addMediaFiles(e.target.files, "photo").then(() => (e.target.value = "")));
$("input-video").addEventListener("change", (e) => addMediaFiles(e.target.files, "video").then(() => (e.target.value = "")));
$("input-gallery").addEventListener("change", (e) => addMediaFiles(e.target.files).then(() => (e.target.value = "")));

function renderMediaGrid() {
  const grid = $("media-grid");
  grid.innerHTML = "";
  state.pendingMedia.forEach((m, idx) => {
    const thumb = document.createElement("div");
    thumb.className = "media-thumb";
    const inner = m.type === "video"
      ? `<video src="${m.url}" muted></video><span class="badge">🎬</span>`
      : `<img src="${m.url}" alt="">`;
    thumb.innerHTML = `${inner}<button type="button" class="remove-btn" aria-label="Remover">✕</button>`;
    thumb.querySelector(".remove-btn").addEventListener("click", () => {
      URL.revokeObjectURL(m.url);
      state.pendingMedia.splice(idx, 1);
      renderMediaGrid();
    });
    grid.appendChild(thumb);
  });
}

// ---------- ENTRY DETAIL SCREEN ----------

function clearDetailUrls() {
  state.detailUrls.forEach((u) => URL.revokeObjectURL(u));
  state.detailUrls = [];
}

async function openEntryDetail(id) {
  clearDetailUrls();
  state.currentDetailId = id;
  const body = $("detail-body");
  body.innerHTML = `<p class="muted">A abrir…</p>`;
  showScreen("screen-entry-detail");

  let entry;
  try {
    entry = await getEntryDetail(id);
  } catch (err) {
    toast(err.message);
    showScreen("screen-book");
    return;
  }

  const audioItems = entry.mediaMeta.filter((m) => m.type === "audio");
  const photoVideoItems = entry.mediaMeta.filter((m) => m.type !== "audio");

  body.innerHTML = `
    <p class="timestamp">${fmtDateTime(entry.createdAt)}</p>
    ${entry.mood ? `<div class="detail-mood">${entry.mood}</div>` : ""}
    ${entry.text ? `<p class="detail-text">${escapeHtml(entry.text)}</p>` : `<p class="muted">Sem texto nesta entrada.</p>`}
    <div id="detail-audio-holder"></div>
    <div id="detail-media-holder" class="detail-media-grid"></div>
  `;

  const audioHolder = $("detail-audio-holder");
  for (const m of audioItems) {
    try {
      const blob = await getMediaBlob(m.id);
      const url = URL.createObjectURL(blob);
      state.detailUrls.push(url);
      const div = document.createElement("div");
      div.className = "detail-audio";
      div.innerHTML = `<audio controls src="${url}"></audio>`;
      audioHolder.appendChild(div);
    } catch { /* skip broken media */ }
  }

  const mediaHolder = $("detail-media-holder");
  for (const m of photoVideoItems) {
    try {
      const blob = await getMediaBlob(m.id);
      const url = URL.createObjectURL(blob);
      state.detailUrls.push(url);
      const el = document.createElement(m.type === "video" ? "video" : "img");
      el.src = url;
      if (m.type === "video") el.controls = true;
      mediaHolder.appendChild(el);
    } catch { /* skip broken media */ }
  }
}

$("btn-back-detail").addEventListener("click", () => {
  clearDetailUrls();
  showScreen("screen-book");
});

$("btn-delete-entry").addEventListener("click", async () => {
  const ok = await showConfirm({
    title: "Apagar esta entrada?",
    message: "Esta ação não pode ser desfeita.",
    confirmLabel: "Apagar",
    danger: true,
  });
  if (!ok) return;
  try {
    await deleteEntry(state.currentDetailId);
    clearDetailUrls();
    toast("Entrada apagada.");
    showScreen("screen-book");
    await renderEntriesList();
  } catch (err) {
    toast(err.message);
  }
});

// ---------- SETTINGS SCREEN ----------

$("btn-back-settings").addEventListener("click", () => showScreen("screen-book"));

$("btn-export").addEventListener("click", async () => {
  try {
    const blob = await exportBackup();
    downloadBackup(blob);
    toast("Backup exportado.");
  } catch (err) {
    toast(err.message);
  }
});

$("settings-restore-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  const ok = await showConfirm({
    title: "Substituir diário atual?",
    message: "Restaurar este backup vai substituir todas as entradas guardadas neste telemóvel pelas do ficheiro.",
    confirmLabel: "Substituir",
    danger: true,
  });
  if (!ok) return;
  try {
    const result = await importBackup(file, { replaceExisting: true });
    auth.logout();
    toast(`Diário restaurado. Entra novamente para continuar.`);
    await renderAuthScreen();
    $("login-username").value = result.username;
  } catch (err) {
    toast(err.message || "Não foi possível ler este backup.");
  }
});

$("btn-logout").addEventListener("click", async () => {
  auth.logout();
  await renderAuthScreen();
});

$("btn-wipe").addEventListener("click", async () => {
  const ok = await showConfirm({
    title: "Apagar todos os dados?",
    message: "Isto apaga permanentemente o diário deste telemóvel, incluindo fotos, vídeos e áudios. Exporta um backup primeiro se quiseres manter as entradas.",
    confirmLabel: "Apagar tudo",
    danger: true,
  });
  if (!ok) return;
  await auth.wipeEverything();
  toast("Todos os dados foram apagados.");
  await renderAuthScreen();
});

// ---------- INSTALL PROMPT ----------

const INSTALL_DISMISS_KEY = "diario-install-dismissed";
let deferredInstallPrompt = null;

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
}

function showInstallBanner({ nativePrompt }) {
  if (isStandalone() || localStorage.getItem(INSTALL_DISMISS_KEY)) return;
  $("btn-install").classList.toggle("hidden", !nativePrompt);
  $("install-desc").textContent = nativePrompt
    ? "Adiciona ao ecrã principal para abrir como app, mesmo offline."
    : 'Toca em Partilhar ⬆️ e depois em "Adicionar ao Ecrã Principal".';
  $("install-banner").classList.remove("hidden");
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  showInstallBanner({ nativePrompt: true });
});

window.addEventListener("appinstalled", () => {
  $("install-banner").classList.add("hidden");
  localStorage.setItem(INSTALL_DISMISS_KEY, "1");
  deferredInstallPrompt = null;
});

$("btn-install").addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  $("install-banner").classList.add("hidden");
});

$("btn-install-dismiss").addEventListener("click", () => {
  localStorage.setItem(INSTALL_DISMISS_KEY, "1");
  $("install-banner").classList.add("hidden");
});

// ---------- INIT ----------

async function init() {
  renderMoodGrid();
  await renderAuthScreen();

  if (isIos()) {
    showInstallBanner({ nativePrompt: false });
  }

  if ("serviceWorker" in navigator) {
    try {
      await navigator.serviceWorker.register("sw.js");
    } catch {
      // offline shell just won't be available; app still works online.
    }
  }
}

init();
