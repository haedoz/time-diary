"use strict";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const LS = {
  config: "timeDiary.githubConfig.v1",
  data: "timeDiary.data.v1",
  dirty: "timeDiary.dirty.v1",
  sha: "timeDiary.sha.v1",
  deviceId: "timeDiary.deviceId.v1",
  presenceOff: "timeDiary.presenceOff.v1"
};

const THEMES = [
  ["yellow", "Yellow", "#e8c87e"], ["blue", "Blue", "#6fb7ba"],
  ["ink-navy", "Ink Navy", "#2e4a73"], ["ink-red", "Ink Red", "#d43d3d"],
  ["tangerine", "Tangerine", "#ef8f4d"], ["snow", "Snow", "#9db4cc"],
  ["azure", "Azure", "#4b8fd6"], ["lilac", "Lilac", "#9a7bc8"],
  ["baby-peach", "Baby Peach", "#f0b27f"], ["peppermint", "Peppermint", "#4da87a"],
  ["soda", "Soda", "#79c4dc"], ["sakura", "Sakura", "#ef9fb2"],
  ["mustard", "Mustard", "#d9ba4e"], ["purple", "Purple", "#8d72c7"],
  ["paper", "Paper", "#c9ae83"], ["pistachio", "Pistachio", "#a9b86b"],
  ["slate-blue", "Slate Blue", "#728aa5"], ["new-york", "New York", "#e45d68"]
];

const STICKERS = [["⭐","참잘했어요"],["🐱","최고예요"],["💗","뿌듯해요"],["🍀","수고했어요"],["🐢","잘하고있어요"],["🌸","행복해요"],["🙏","감사해요"],["💪","힘내요"],["☕","쉬어가요"],["✨","설레요"],["😆","웃겨요"],["🫶","사랑해요"]];
const state = {
  view: "diary",
  grassYear: new Date().getFullYear(),
  selectedDate: dateKey(new Date()),
  calendarMonth: startOfMonth(new Date()),
  calendarExpanded: false,
  editingId: null,
  pendingPhotos: [],
  existingPhotos: [],
  stickers: [],
  stickerEntryId: null,
  selectedTag: "",
  syncing: false,
  lastSyncAt: null,
  photoUrls: new Map(),
  recognition: null,
  devices: [],
  lastPresenceAt: 0,
  listening: false
};

let config = loadJson(LS.config, { name: "", token: "", branch: "main", folder: "diary" });
let data = normalizeData(loadJson(LS.data, null));
let dirty = localStorage.getItem(LS.dirty) === "1";
let remoteSha = localStorage.getItem(LS.sha) || "";

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function normalizeData(input) {
  const base = {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: [],
    deleted: {},
    settings: { mode: "system", theme: "snow", font: "small", fontFamily: "sans", pattern: "grid", designVersion: 3 }
  };
  if (!input || typeof input !== "object") return base;
  const settings = { ...base.settings, ...(input.settings || {}) };
  if (!settings.designVersion || settings.designVersion < 3) {
    if (!settings.theme || settings.theme === "new-york") settings.theme = "snow";
    settings.designVersion = 3;
  }
  return {
    ...base,
    ...input,
    entries: Array.isArray(input.entries) ? input.entries.map(normalizeEntry).filter(Boolean) : [],
    deleted: input.deleted && typeof input.deleted === "object" ? input.deleted : {},
    settings
  };
}

function normalizeEntry(entry) {
  if (!entry || !entry.id) return null;
  const createdAt = entry.createdAt || entry.datetime || new Date().toISOString();
  return {
    id: String(entry.id),
    text: String(entry.text || ""),
    datetime: entry.datetime || createdAt,
    tags: Array.isArray(entry.tags) ? entry.tags.map(String) : [],
    photos: Array.isArray(entry.photos) ? entry.photos.map(String) : [],
    stickers: Array.isArray(entry.stickers) ? entry.stickers.map(String).slice(0, 12) : [],
    createdAt,
    updatedAt: entry.updatedAt || createdAt
  };
}

function saveLocal() {
  localStorage.setItem(LS.data, JSON.stringify(data));
  localStorage.setItem(LS.dirty, dirty ? "1" : "0");
  if (remoteSha) localStorage.setItem(LS.sha, remoteSha);
}

function saveConfig() {
  localStorage.setItem(LS.config, JSON.stringify(config));
}

function dateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function parseDateKey(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function entryDateKey(entry) {
  return dateKey(new Date(entry.datetime));
}

function formatDateTitle(key) {
  const date = parseDateKey(key);
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "long" }).format(date);
}

function formatTime(iso) {
  return new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
}

function confirmDialog(message, { title = "삭제할까요?", okLabel = "삭제" } = {}) {
  return new Promise((resolve) => {
    const backdrop = $("#confirmBackdrop");
    $("#confirmTitle").textContent = title;
    $("#confirmMessage").textContent = message;
    $("#confirmOk").textContent = okLabel;
    backdrop.hidden = false;
    const done = (value) => { backdrop.hidden = true; $("#confirmCancel").onclick = null; $("#confirmOk").onclick = null; backdrop.onclick = null; resolve(value); };
    $("#confirmCancel").onclick = () => done(false);
    $("#confirmOk").onclick = () => done(true);
    backdrop.onclick = (event) => { if (event.target === backdrop) done(false); };
  });
}

function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 2600);
}

function setSyncBadge(text) {
  $("#syncBadge").textContent = text;
}

function updateSyncBadge() {
  if (!isConfigured()) {
    setSyncBadge(dirty ? "로컬 저장됨" : "로컬 모드");
  } else if (state.syncing) {
    setSyncBadge("동기화 중…");
  } else if (dirty) {
    setSyncBadge("동기화 대기");
  } else if (state.lastSyncAt) {
    setSyncBadge(`동기화 ${formatTime(state.lastSyncAt)}`);
  } else {
    setSyncBadge("GitHub 연결됨");
  }
}

function isConfigured() {
  return Boolean(config.name && config.token);
}

function repoParts() {
  const fullName = config.repoFullName || (config.name.includes("/") ? config.name.trim() : "");
  const [owner, repo] = fullName.split("/");
  return { owner, repo };
}

async function ensureRepo() {
  if (repoParts().owner && repoParts().repo) return;
  const response = await fetch("https://api.github.com/user/repos?visibility=private&affiliation=owner&per_page=100", {
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${config.token.trim()}`,
      "X-GitHub-Api-Version": "2022-11-28"
    },
    cache: "no-store"
  });
  if (!response.ok) throw new Error(`GitHub 레포 확인 실패 (${response.status})`);
  const repos = await response.json();
  let candidates = Array.isArray(repos) ? repos.filter((repo) => repo.private) : [];
  if (candidates.length > 1) {
    const named = candidates.filter((repo) => /diary|time-diary|data/i.test(repo.name));
    if (named.length === 1) candidates = named;
  }
  if (candidates.length !== 1) {
    throw new Error("토큰을 일기 데이터 비공개 레포 하나에만 허용해줘.");
  }
  config.repoFullName = candidates[0].full_name;
  config.branch = candidates[0].default_branch || config.branch || "main";
  saveConfig();
}

function cleanFolder() {
  return (config.folder || "diary").trim().replace(/^\/+|\/+$/g, "") || "diary";
}

function userFolder() {
  return config.name.includes("/") ? cleanFolder() : `${cleanFolder()}/${config.name.trim()}`;
}

function dataPath() {
  return `${userFolder()}/diary.json`;
}

function encodePath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function base64ToUtf8(base64) {
  const binary = atob(base64.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBlob(base64, type = "application/octet-stream") {
  const binary = atob(base64.replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

async function githubRequest(path, options = {}) {
  await ensureRepo();
  const { owner, repo } = repoParts();
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodePath(path)}${options.query || ""}`;
  const response = await fetch(url, {
    method: options.method || "GET",
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${config.token.trim()}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.body ? { "Content-Type": "application/json" } : {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: "no-store"
  });

  if (response.status === 404 && options.allow404) return null;
  if (!response.ok) {
    let detail = "";
    try {
      const json = await response.json();
      detail = json.message || "";
    } catch { /* ignore */ }
    const error = new Error(detail || `GitHub 요청 실패 (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

async function fetchBlobBase64(sha) {
  await ensureRepo();
  const { owner, repo } = repoParts();
  const response = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${encodeURIComponent(sha)}`, {
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${config.token.trim()}`,
      "X-GitHub-Api-Version": "2022-11-28"
    },
    cache: "no-store"
  });
  if (!response.ok) throw new Error(`GitHub 파일 불러오기 실패 (${response.status})`);
  const blob = await response.json();
  return blob.content || "";
}

async function fetchRemoteData() {
  const branch = encodeURIComponent(config.branch || "main");
  const file = await githubRequest(dataPath(), { query: `?ref=${branch}`, allow404: true });
  if (!file) return { data: null, sha: "" };
  const content = file.content || await fetchBlobBase64(file.sha);
  return { data: normalizeData(JSON.parse(base64ToUtf8(content))), sha: file.sha };
}

function mergeData(local, remote) {
  if (!remote) return local;
  const deleted = { ...(remote.deleted || {}), ...(local.deleted || {}) };
  for (const [id, deletedAt] of Object.entries(remote.deleted || {})) {
    if (!deleted[id] || deletedAt > deleted[id]) deleted[id] = deletedAt;
  }
  const byId = new Map();
  for (const entry of [...remote.entries, ...local.entries]) {
    const existing = byId.get(entry.id);
    if (!existing || entry.updatedAt > existing.updatedAt) byId.set(entry.id, entry);
  }
  const entries = [...byId.values()].filter((entry) => {
    const deletedAt = deleted[entry.id];
    return !deletedAt || entry.updatedAt > deletedAt;
  }).sort((a, b) => new Date(a.datetime) - new Date(b.datetime));

  return normalizeData({
    version: 1,
    updatedAt: new Date().toISOString(),
    entries,
    deleted,
    settings: { ...remote.settings, ...local.settings }
  });
}

async function pullRemote({ quiet = false } = {}) {
  if (!isConfigured() || state.syncing) return false;
  state.syncing = true;
  updateSyncBadge();
  try {
    const remote = await fetchRemoteData();
    if (remote.data) {
      const before = JSON.stringify(data.entries);
      data = mergeData(data, remote.data);
      remoteSha = remote.sha;
      if (JSON.stringify(data.entries) !== before) renderAll();
      applySettings();
    } else if (!dirty && data.entries.length === 0) {
      remoteSha = "";
    }
    state.lastSyncAt = new Date().toISOString();
    saveLocal();
    if (!quiet) toast("최신 기록을 불러왔어.");
    return true;
  } catch (error) {
    if (!quiet) toast(syncErrorMessage(error));
    return false;
  } finally {
    state.syncing = false;
    updateSyncBadge();
  }
}

async function pushRemote({ quiet = false } = {}) {
  if (!isConfigured() || state.syncing) return false;
  state.syncing = true;
  updateSyncBadge();
  try {
    // 저장 직전에 원격 변경을 합쳐서 다른 기기의 기록을 덮지 않게 한다.
    const remote = await fetchRemoteData();
    if (remote.data) {
      data = mergeData(data, remote.data);
      remoteSha = remote.sha;
    }
    data.updatedAt = new Date().toISOString();
    const body = {
      message: `diary: update ${new Date().toISOString()}`,
      content: utf8ToBase64(JSON.stringify(data, null, 2)),
      branch: config.branch || "main"
    };
    if (remoteSha) body.sha = remoteSha;
    const result = await githubRequest(dataPath(), { method: "PUT", body });
    remoteSha = result.content.sha;
    dirty = false;
    state.lastSyncAt = new Date().toISOString();
    saveLocal();
    renderAll();
    if (!quiet) toast("GitHub에 동기화했어.");
    return true;
  } catch (error) {
    dirty = true;
    saveLocal();
    if (!quiet) toast(syncErrorMessage(error));
    return false;
  } finally {
    state.syncing = false;
    updateSyncBadge();
  }
}

async function syncNow(options = {}) {
  if (!isConfigured()) {
    toast("설정에서 이름과 토큰을 먼저 입력해줘.");
    switchView("settings");
    return false;
  }
  const ok = dirty ? await pushRemote(options) : await pullRemote(options);
  if (ok) refreshDevices();
  return ok;
}


function currentDeviceId() {
  let id = localStorage.getItem(LS.deviceId);
  if (!id) {
    id = uid();
    localStorage.setItem(LS.deviceId, id);
  }
  return id;
}

function currentDeviceInfo() {
  const ua = navigator.userAgent || "";
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  let name = "웹 브라우저";
  if (/iPhone/.test(ua)) name = "아이폰";
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) name = "아이패드";
  else if (/Macintosh|Mac OS/.test(ua)) name = "Mac";
  else if (/Android/.test(ua)) name = "안드로이드";
  else if (/Windows/.test(ua)) name = "Windows";
  return {
    id: currentDeviceId(),
    name,
    kind: standalone ? "홈화면 웹앱" : "웹 브라우저",
    lastSeen: new Date().toISOString()
  };
}

function devicesPath() {
  return `${userFolder()}/devices.json`;
}

async function fetchDevices() {
  const branch = encodeURIComponent(config.branch || "main");
  const file = await githubRequest(devicesPath(), { query: `?ref=${branch}`, allow404: true });
  if (!file) return { devices: [], sha: "" };
  const content = file.content || await fetchBlobBase64(file.sha);
  const parsed = JSON.parse(base64ToUtf8(content));
  return { devices: Array.isArray(parsed.devices) ? parsed.devices : [], sha: file.sha };
}

async function saveDevices(devices, sha) {
  const body = {
    message: `diary: update devices ${new Date().toISOString()}`,
    content: utf8ToBase64(JSON.stringify({ devices }, null, 2)),
    branch: config.branch || "main"
  };
  if (sha) body.sha = sha;
  await githubRequest(devicesPath(), { method: "PUT", body });
}

function relativeTime(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff) || diff < 180000) return "접속 중";
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  return `${Math.floor(hours / 24)}일 전`;
}

function renderDevices() {
  const list = $("#deviceList");
  if (!list) return;
  const devices = [...state.devices].sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen));
  $("#deviceCount").textContent = String(devices.length);
  if (!devices.length) {
    list.innerHTML = `<p class="device-empty">${isConfigured() ? "아직 등록된 기기가 없어." : "연결하면 이 기기가 여기에 보여."}</p>`;
    return;
  }
  const myId = currentDeviceId();
  list.innerHTML = devices.map((device) => {
    const online = Date.now() - new Date(device.lastSeen).getTime() < 180000;
    return `<div class="device-row">
      <span class="device-dot${online ? " online" : ""}"></span>
      <div class="device-main"><strong>${escapeHtml(device.name || "기기")}</strong>${device.id === myId ? `<span class="device-me">이 기기</span>` : ""}<small>${escapeHtml(device.kind || "웹 브라우저")} · ${relativeTime(device.lastSeen)}</small></div>
      <button type="button" class="device-delete" data-delete-device="${escapeHtml(device.id)}" aria-label="${escapeHtml(device.name || "기기")} 삭제">🗑</button>
    </div>`;
  }).join("");
}

async function refreshDevices({ force = false } = {}) {
  if (!isConfigured()) { state.devices = []; renderDevices(); return; }
  if (!force && Date.now() - state.lastPresenceAt < 45000) return;
  state.lastPresenceAt = Date.now();
  try {
    const remote = await fetchDevices();
    let devices = remote.devices;
    if (localStorage.getItem(LS.presenceOff) !== "1") {
      const me = currentDeviceInfo();
      devices = [me, ...devices.filter((device) => device.id !== me.id)];
      await saveDevices(devices, remote.sha);
    }
    state.devices = devices;
    renderDevices();
  } catch {
    // 기기 목록 실패가 일기 동기화를 막지 않게 한다.
  }
}

async function deleteDevice(id) {
  const device = state.devices.find((item) => item.id === id);
  if (!device) return;
  if (!await confirmDialog(`'${device.name || "기기"}'를 동기화 기기 목록에서 삭제할까요? 일기 기록은 지워지지 않아요.`)) return;
  try {
    const remote = await fetchDevices();
    const devices = remote.devices.filter((item) => item.id !== id);
    await saveDevices(devices, remote.sha);
    if (id === currentDeviceId()) localStorage.setItem(LS.presenceOff, "1");
    state.devices = devices;
    renderDevices();
    toast("기기 목록에서 삭제했어.");
  } catch (error) {
    toast(syncErrorMessage(error));
  }
}

function syncErrorMessage(error) {
  if (error.status === 401) return "토큰이 맞지 않거나 만료됐어.";
  if (error.status === 403) return "토큰 권한이 부족해. 해당 레포의 Contents 읽기/쓰기 권한을 확인해줘.";
  if (error.status === 404) return "레포를 찾지 못했어. 이름과 토큰 접근 범위를 확인해줘.";
  if (error.status === 409 || error.status === 422) return "다른 기기와 동시에 저장돼서 충돌했어. 다시 동기화해줘.";
  return `동기화 실패: ${error.message}`;
}

async function compressImage(file) {
  if (!file.type.startsWith("image/") || file.type === "image/gif" || file.size < 700000) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" });
  } catch { return file; }
}

async function uploadPhoto(originalFile, entryId, index) {
  const file = await compressImage(originalFile);
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const now = new Date();
  const path = `${userFolder()}/photos/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${entryId}-${index}-${uid()}.${ext}`;
  const content = arrayBufferToBase64(await file.arrayBuffer());
  await githubRequest(path, {
    method: "PUT",
    body: {
      message: `diary: add photo ${entryId}`,
      content,
      branch: config.branch || "main"
    }
  });
  return path;
}

async function deleteRemoteFile(path) {
  if (!isConfigured() || !path) return;
  try {
    const branch = encodeURIComponent(config.branch || "main");
    const file = await githubRequest(path, { query: `?ref=${branch}`, allow404: true });
    if (!file) return;
    await githubRequest(path, {
      method: "DELETE",
      body: {
        message: `diary: delete photo ${path}`,
        sha: file.sha,
        branch: config.branch || "main"
      }
    });
  } catch {
    // 사진 파일 삭제 실패가 일기 삭제를 막지 않게 한다.
  }
}

async function photoUrl(path) {
  if (state.photoUrls.has(path)) return state.photoUrls.get(path);
  try {
    const cache = await caches.open("time-diary-media-v1");
    const cached = await cache.match(`https://time-diary.local/${encodeURIComponent(path)}`);
    if (cached) {
      const url = URL.createObjectURL(await cached.blob());
      state.photoUrls.set(path, url);
      return url;
    }
  } catch {}
  if (!isConfigured()) return "";
  const branch = encodeURIComponent(config.branch || "main");
  const file = await githubRequest(path, { query: `?ref=${branch}`, allow404: true });
  if (!file) return "";
  const content = file.content || await fetchBlobBase64(file.sha);
  const ext = path.split(".").pop().toLowerCase();
  const types = { png:"image/png", gif:"image/gif", webp:"image/webp", jpg:"image/jpeg", jpeg:"image/jpeg", mp4:"video/mp4", mov:"video/quicktime", webm:"video/webm", m4v:"video/x-m4v", mp3:"audio/mpeg", m4a:"audio/mp4", wav:"audio/wav", ogg:"audio/ogg", aac:"audio/aac" };
  const type = types[ext] || "application/octet-stream";
  const blob = base64ToBlob(content, type);
  try {
    const cache = await caches.open("time-diary-media-v1");
    await cache.put(`https://time-diary.local/${encodeURIComponent(path)}`, new Response(blob, { headers: { "Content-Type": type } }));
  } catch {}
  const url = URL.createObjectURL(blob);
  state.photoUrls.set(path, url);
  return url;
}

function mediaKind(path) {
  const ext = path.split(".").pop().toLowerCase();
  if (["mp4","mov","webm","m4v"].includes(ext)) return "video";
  if (["mp3","m4a","wav","ogg","aac"].includes(ext)) return "audio";
  return "image";
}

function mediaTag(path) {
  const kind = mediaKind(path);
  const safe = escapeHtml(path);
  if (kind === "video") return `<div class="video-shell"><video data-video-path="${safe}" controls playsinline preload="none"></video><button type="button" class="video-load" data-video-load="${safe}" aria-label="동영상 재생">▶<span>동영상</span></button></div>`;
  if (kind === "audio") return `<audio data-photo-path="${safe}" controls preload="metadata"></audio>`;
  return `<img data-photo-path="${safe}" alt="일기 사진" loading="lazy">`;
}

async function hydratePhotos(root = document) {
  const items = [...root.querySelectorAll("[data-photo-path]")];
  await Promise.all(items.map(async (item) => {
    try {
      const url = await photoUrl(item.dataset.photoPath);
      if (url) {
        item.src = url;
        if (item.tagName === "AUDIO") item.addEventListener("loadedmetadata", () => { const label=item.closest(".entry-audio")?.querySelector(".audio-time"); if(label && Number.isFinite(item.duration)) label.textContent=`${Math.floor(item.duration/60)}:${String(Math.floor(item.duration%60)).padStart(2,"0")}`; }, { once: true });
        if (item.tagName === "VIDEO") item.addEventListener("loadedmetadata", () => { try { item.currentTime = Math.min(0.1, item.duration || 0.1); } catch {} }, { once: true });
      }
      else if (item.tagName === "IMG") item.alt = "미디어를 불러오지 못했어";
    } catch {
      if (item.tagName === "IMG") item.alt = "미디어를 불러오지 못했어";
    }
  }));
}

function sortedEntries(entries = data.entries) {
  return [...entries].sort((a, b) => new Date(a.datetime) - new Date(b.datetime));
}

function entriesForDate(key) {
  return sortedEntries(data.entries.filter((entry) => entryDateKey(entry) === key));
}

function entryCard(entry, { showDate = false } = {}) {
  const photos = entry.photos.length ? `
    <div class="photo-grid count-${Math.min(entry.photos.length, 4)}">
      ${entry.photos.map((path) => mediaKind(path) === "audio" ? `<div class="entry-audio"><button type="button" class="audio-play" aria-label="음성 재생">▶</button><div class="audio-main"><div class="audio-meta"><span class="audio-time">0:00</span><span>🎙 음성 기록</span></div><div class="audio-wave">${Array.from({length:56},(_,i)=>`<i style="height:${4+Math.abs(Math.sin(i*1.7))*18}px"></i>`).join("")}</div><input class="audio-seek" type="range" min="0" max="100" value="0" aria-label="음성 위치"></div>${mediaTag(path)}</div>` : mediaTag(path)).join("")}
    </div>` : "";
  const stickers = entry.stickers?.length ? `<div class="entry-stickers">${entry.stickers.map((sticker) => { const [icon, ...rest] = sticker.split(" "); return `<span class="stamp"><span class="stamp-icon">${escapeHtml(icon)}</span><span>${escapeHtml(rest.join(" ") || sticker)}</span></span>`; }).join("")}</div>` : "";
  const tags = entry.tags.length ? `
    <div class="entry-tags">${entry.tags.map((tag) => `<button class="tag-chip" type="button" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`).join("")}</div>` : "";
  const dateObj = new Date(entry.datetime);
  const dateText = showDate ? `${dateObj.getFullYear()}/${String(dateObj.getMonth() + 1).padStart(2, "0")}/${String(dateObj.getDate()).padStart(2, "0")} ${formatTime(entry.datetime)}` : "";
  return `
    <article class="entry-row" data-entry-id="${entry.id}">
      <div class="time-chip">${formatTime(entry.datetime)}</div>
      <div class="entry-card">
        
        ${entry.text ? `<div class="entry-text">${escapeHtml(entry.text)}</div>` : ""}
        ${photos}
        ${tags}
        ${showDate ? `<div class="entry-date">${dateText}</div>` : ""}
      </div>
    </article>`;
}

function renderTimeline(container, entries, options = {}) {
  container.innerHTML = entries.length
    ? entries.map((entry) => entryCard(entry, options)).join("")
    : `<div class="empty">${options.emptyText || "아직 기록이 없어."}</div>`;
  hydratePhotos(container);
}

function renderCalendar() {
  const month = state.calendarMonth;
  $("#monthTitleBtn").textContent = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long" }).format(month);
  $("#monthNav").hidden = !state.calendarExpanded;
  $("#toggleCalendarBtn").setAttribute("aria-label", state.calendarExpanded ? "월간 달력 접기" : "월간 달력 펼치기");

  const selected = parseDateKey(state.selectedDate);
  let start;
  let days;
  if (state.calendarExpanded) {
    start = new Date(month.getFullYear(), month.getMonth(), 1 - month.getDay());
    days = 42;
  } else {
    start = new Date(selected);
    start.setDate(selected.getDate() - selected.getDay());
    days = 7;
  }

  const counts = new Map();
  for (const entry of data.entries) counts.set(entryDateKey(entry), (counts.get(entryDateKey(entry)) || 0) + 1);
  const today = dateKey(new Date());
  let html = "";
  for (let i = 0; i < days; i += 1) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    const key = dateKey(date);
    const classes = ["day-btn"];
    if (key === state.selectedDate) classes.push("selected");
    if (key === today) classes.push("today");
    if (date.getMonth() !== month.getMonth()) classes.push("other-month");
    html += `<button type="button" class="${classes.join(" ")}" data-date="${key}" aria-label="${formatDateTitle(key)} 기록 ${counts.get(key) || 0}개">${date.getDate()}${counts.has(key) ? '<span class="dot"></span>' : ""}</button>`;
  }
  $("#calendarGrid").innerHTML = html;
}

function renderDiary() {
  const entries = entriesForDate(state.selectedDate);
  $("#selectedDateTitle").textContent = formatDateTitle(state.selectedDate);
  $("#selectedDateMeta").textContent = `${entries.length}개`;
  renderTimeline($("#timeline"), entries);
  renderCalendar();
}

function renderTags() {
  const counts = new Map();
  for (const entry of data.entries) {
    for (const tag of entry.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  const tags = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"));
  $("#tagList").innerHTML = `
    <button class="tag-pill ${!state.selectedTag ? "active" : ""}" type="button" data-tag-all="1">전체</button>
    ${tags.map(([tag, count]) => `<button class="tag-pill ${state.selectedTag === tag ? "active" : ""}" type="button" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}<small>${count}</small></button>`).join("")}`;
  const results = sortedEntries(state.selectedTag
    ? data.entries.filter((entry) => entry.tags.includes(state.selectedTag))
    : data.entries).reverse();
  renderTimeline($("#tagResults"), results, { showDate: true, emptyText: "아직 기록이 없어." });
}

function renderMedia() {
  const items = sortedEntries(data.entries)
    .flatMap((entry) => entry.photos.map((path) => ({ entry, path })))
    .reverse();
  $("#mediaMeta").textContent = `${items.length}개 항목 · 0 B`;
  $("#mediaGrid").innerHTML = items.length
    ? items.map(({ entry, path }) => `
      <figure>
        ${mediaKind(path) === "audio" ? `<div class="audio-preview"><span>🎙</span><small>음성 기록</small>${mediaTag(path)}</div>` : mediaTag(path)}
        <figcaption>${entryDateKey(entry).slice(5)} ${formatTime(entry.datetime)}</figcaption>
      </figure>`).join("")
    : `<div class="media-empty"><span class="media-empty-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m5 17 5-5 3 3 2.5-2.5L20 17"/></svg></span><span>아직 미디어가 없어요</span></div>`;
  hydratePhotos($("#mediaGrid"));
}

function renderSearch() {
  const query = $("#searchInput").value.trim().toLowerCase();
  const counts = new Map();
  for (const entry of data.entries) {
    for (const tag of entry.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  const tags = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  $("#searchTags").innerHTML = !query && tags.length ? `
    <p class="search-tags-label">태그로 찾기</p>
    <div class="search-tag-list">${tags.map(([tag, count]) => `<button class="tag-pill" type="button" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}<small>${count}</small></button>`).join("")}</div>` : "";
  if (!query) {
    $("#searchResults").innerHTML = "";
    return;
  }
  const results = sortedEntries(data.entries.filter((entry) =>
    entry.text.toLowerCase().includes(query) ||
    entry.tags.some((tag) => tag.toLowerCase().includes(query.replace(/^#/, "")))
  )).reverse();
  renderTimeline($("#searchResults"), results, { showDate: true, emptyText: "찾은 기록이 없어." });
}

function renderThemeGrid() {
  const current = data.settings.theme || "snow";
  $("#themeGrid").innerHTML = THEMES.map(([value, label, color]) => `
    <button class="theme-btn ${current === value ? "active" : ""}" type="button" data-theme-value="${value}">
      <span class="theme-swatch" style="--swatch:${color}"></span><span>${label}</span>
    </button>`).join("");
  $("#themeName").textContent = THEMES.find(([value]) => value === current)?.[1] || "New York";
}

function renderAnalysis() {
  const entries = data.entries;
  const days = new Set(entries.map(entryDateKey));
  const now = new Date();
  const thisMonth = entries.filter((entry) => {
    const date = new Date(entry.datetime);
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
  }).length;
  let streak = 0;
  const cursor = new Date();
  if (!days.has(dateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(dateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  const hours = new Map();
  for (const entry of entries) {
    const hour = new Date(entry.datetime).getHours();
    hours.set(hour, (hours.get(hour) || 0) + 1);
  }
  const activeHour = [...hours.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const photoCount = entries.reduce((sum, entry) => sum + entry.photos.length, 0);
  const rows = [
    ["전체 기록", `${entries.length}개`],
    ["기록한 날", `${days.size}일`],
    ["연속 기록", `${streak}일째`],
    ["이번 달", `${thisMonth}개`],
    ["가장 활발한 시간", activeHour === undefined ? "-" : `${activeHour}시쯤`],
    ["미디어", `${photoCount}개 · 0 B`]
  ];
  $("#analysisCard").innerHTML = rows.map(([label, value]) => `<div class="list-row"><span>${label}</span><small>${value}</small></div>`).join("");
  $("#statsSummary").innerHTML = rows.slice(0, 4).map(([label, value]) => `<div class="stat-tile"><small>${label}</small><strong>${value}</strong></div>`).join("");
  renderStatsCharts(entries);
}

function barChartHtml(items) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return items.map((item) => `
    <div class="bar-col" title="${item.label} ${item.value}개">
      <span class="bar-value">${item.value || ""}</span>
      <div class="bar-track"><div class="bar-fill${item.highlight ? " highlight" : ""}" style="height:${item.value ? Math.max(8, Math.round(item.value / max * 100)) : 0}%"></div></div>
      <span class="bar-label">${item.label}</span>
    </div>`).join("");
}

function renderStatsCharts(entries) {
  const countByDate = new Map();
  for (const entry of entries) {
    const date = new Date(entry.datetime);
    if (Number.isNaN(date.getTime())) continue;
    const key = dateKey(date);
    countByDate.set(key, (countByDate.get(key) || 0) + 1);
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const years = new Set([today.getFullYear()]);
  for (const entry of entries) {
    const date = new Date(entry.datetime);
    if (!Number.isNaN(date.getTime())) years.add(date.getFullYear());
  }
  if (!years.has(state.grassYear)) state.grassYear = today.getFullYear();
  $("#grassYears").innerHTML = [...years].sort((a, b) => b - a).map((year) => `<button type="button" class="grass-year${year === state.grassYear ? " active" : ""}" data-year="${year}">${year}년</button>`).join("");
  $$("#grassYears .grass-year").forEach((button) => {
    button.addEventListener("click", () => {
      state.grassYear = Number(button.dataset.year);
      renderAnalysis();
      requestAnimationFrame(() => {
        const scroller = $("#grassScroll");
        if (scroller) scroller.scrollLeft = state.grassYear === today.getFullYear() ? scroller.scrollWidth : 0;
      });
    });
  });
  const yearStart = new Date(state.grassYear, 0, 1);
  const yearEnd = new Date(state.grassYear, 11, 31);
  const start = new Date(yearStart);
  start.setDate(start.getDate() - start.getDay());
  const end = new Date(yearEnd);
  end.setDate(end.getDate() + (6 - end.getDay()));
  const weekCount = Math.round((end - start) / (7 * 24 * 60 * 60 * 1000)) + 1;
  const cells = [];
  const monthLabels = [];
  let total = 0;
  let activeDays = 0;
  for (let week = 0; week < weekCount; week += 1) {
    const weekStart = new Date(start);
    weekStart.setDate(start.getDate() + week * 7);
    const labelDate = new Date(weekStart);
    labelDate.setDate(labelDate.getDate() + 3);
    monthLabels.push(labelDate.getDate() <= 7 ? `${labelDate.getMonth() + 1}월` : "");
    for (let day = 0; day < 7; day += 1) {
      const date = new Date(start);
      date.setDate(start.getDate() + week * 7 + day);
      const key = dateKey(date);
      const inYear = date.getFullYear() === state.grassYear;
      const count = !inYear || date > today ? 0 : (countByDate.get(key) || 0);
      if (inYear && date <= today && count > 0) { total += count; activeDays += 1; }
      const level = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4;
      cells.push(`<button type="button" class="grass-cell level-${level}${!inYear || date > today ? " future" : ""}${key === dateKey(today) ? " today" : ""}" data-date="${key}" data-count="${count}" title="${key} · ${count}개" aria-label="${key} 기록 ${count}개"></button>`);
    }
  }
  $("#grassGrid").style.gridTemplateColumns = `repeat(${weekCount},13px)`;
  $("#grassMonths").style.gridTemplateColumns = `repeat(${weekCount},13px)`;
  $("#grassGrid").innerHTML = cells.join("");
  $("#grassMonths").innerHTML = monthLabels.map((label) => `<span>${label}</span>`).join("");
  $("#grassTitle").textContent = `${state.grassYear}년 기록 잔디`;
  $("#grassMeta").textContent = `${total}개 · ${activeDays}일`;
  $("#grassDetail").textContent = "칸을 누르면 그날 기록 수를 보여줘.";
  $$("#grassGrid .grass-cell").forEach((cell) => {
    cell.addEventListener("click", () => {
      $$("#grassGrid .grass-cell.selected").forEach((el) => el.classList.remove("selected"));
      cell.classList.add("selected");
      const date = parseDateKey(cell.dataset.date);
      $("#grassDetail").textContent = `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일 · 기록 ${cell.dataset.count}개`;
    });
  });
  requestAnimationFrame(() => {
    const scroller = $("#grassScroll");
    scroller.scrollLeft = scroller.scrollWidth;
  });
}

async function loadCustomFont() {
  const saved = localStorage.getItem("timeDiary.customFont.v1");
  const name = localStorage.getItem("timeDiary.customFontName.v1") || "";
  const label = $("#fontFileName");
  if (label) label.textContent = name ? `적용 중: ${name}` : "다운로드한 폰트 파일을 고르면 바로 적용돼.";
  if (!saved) return;
  try {
    const face = new FontFace("TimeDiaryCustom", `url(${saved})`);
    await face.load();
    document.fonts.add(face);
  } catch {}
}

function applySettings() {
  const settings = data.settings || {};
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const mode = settings.mode === "system" ? (prefersDark ? "dark" : "light") : settings.mode;
  document.documentElement.dataset.mode = mode;
  document.documentElement.dataset.theme = settings.theme || "snow";
  document.documentElement.dataset.font = settings.font || "small";
  document.documentElement.dataset.fontfamily = settings.fontFamily || "sans";
  document.documentElement.dataset.titlefont = settings.titleFont || "normal";
  document.documentElement.dataset.pattern = settings.pattern || "grid";
  $$("[data-setting]").forEach((button) => {
    button.classList.toggle("active", settings[button.dataset.setting] === button.dataset.value);
  });
  renderThemeGrid();
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#f1f4f8";
}

function renderAll() {
  const todayLabel = $("#todayLabel"); if (todayLabel) todayLabel.textContent = formatDateTitle(dateKey(new Date()));
  renderDiary();
  renderTags();
  renderMedia();
  renderSearch();
  renderAnalysis();
  updateSyncBadge();
}

function switchView(view) {
  state.view = view;
  try { sessionStorage.setItem("timeDiary.view", view); } catch {}
  $$(".view").forEach((el) => el.classList.toggle("active", el.id === `view-${view}`));
  $$(".bottom-nav button").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  $("#addBtn").style.display = view === "diary" ? "block" : "none";
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (view === "stats") {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const scroller = $("#grassScroll");
      if (scroller) scroller.scrollLeft = scroller.scrollWidth;
    }));
  }
}

function toLocalInputValue(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function openComposer(entry = null) {
  const deleteBtn = $("#deleteEntryBtn"); if (deleteBtn) deleteBtn.hidden = !entry;
  state.editingId = entry?.id || null;
  state.pendingPhotos = [];
  state.existingPhotos = entry ? [...entry.photos] : [];
  state.stickers = entry ? [...(entry.stickers || [])] : [];

  const baseDate = entry ? new Date(entry.datetime) : new Date();
  if (!entry && state.selectedDate !== dateKey(new Date())) {
    const selected = parseDateKey(state.selectedDate);
    selected.setHours(baseDate.getHours(), baseDate.getMinutes(), 0, 0);
    baseDate.setTime(selected.getTime());
  }

  $("#entryText").value = entry?.text || "";
  $("#entryDateTime").value = toLocalInputValue(baseDate);
  $("#tagInput").value = entry?.tags?.length ? entry.tags.map((tag) => `#${tag}`).join(" ") : "";
  $("#composerMessage").textContent = entry ? "기록 수정 중" : "";
  renderPhotoPreview();
  $("#composerBackdrop").hidden = false;
  adjustComposerForKeyboard();
  setTimeout(() => $("#entryText").focus({ preventScroll: true }), 60);
}

function closeComposer() {
  stopVoice();
  $("#composerBackdrop").hidden = true;
  state.editingId = null;
  state.pendingPhotos = [];
  state.existingPhotos = [];
  state.stickers = [];
}

function renderPhotoPreview() {
  const existing = state.existingPhotos.map((path, index) => `
    <div class="preview-item">
      ${mediaKind(path) === "audio" ? `<div class="audio-preview"><span>🎙</span><small>음성 기록</small>${mediaTag(path)}</div>` : mediaTag(path)}
      <button type="button" data-remove-existing="${index}" aria-label="사진 삭제">×</button>
    </div>`).join("");
  const pending = state.pendingPhotos.map((item, index) => `
    <div class="preview-item">
      ${item.file.type.startsWith("video/") ? `<video src="${item.url}" controls playsinline muted preload="metadata"></video>` : item.file.type.startsWith("audio/") ? `<div class="audio-preview"><span>🎙</span><small>음성 기록</small><audio src="${item.url}" controls preload="metadata"></audio></div>` : `<img src="${item.url}" alt="첨부할 사진">`}
      <button type="button" data-remove-pending="${index}" aria-label="사진 삭제">×</button>
    </div>`).join("");
  $("#photoPreview").innerHTML = existing + pending;
  $$("#photoPreview video").forEach((video) => video.addEventListener("loadedmetadata", () => { try { video.currentTime = Math.min(0.1, video.duration || 0.1); } catch {} }, { once: true }));
  hydratePhotos($("#photoPreview"));
}

function renderStickers() {
  $("#stickerSelected").innerHTML = state.stickers.map((sticker, index) => {
    const [icon, ...rest] = sticker.split(" ");
    return `<button class="stamp" type="button" data-remove-sticker="${index}" title="떼기"><span class="stamp-icon">${escapeHtml(icon)}</span><span>${escapeHtml(rest.join(" "))}</span></button>`;
  }).join("");
  $("#stickerPicker").innerHTML = STICKERS.map(([icon, label]) => `<button class="stamp" type="button" data-add-sticker="${icon} ${label}"><span class="stamp-icon">${icon}</span><span>${label}</span></button>`).join("");
}

async function saveStickers() {
  const entry = data.entries.find((item) => item.id === state.stickerEntryId);
  if (!entry) return;
  entry.stickers = [...state.stickers];
  entry.updatedAt = new Date().toISOString();
  data.updatedAt = entry.updatedAt;
  dirty = true;
  saveLocal();
  renderAll();
  renderStickers();
  if (isConfigured()) await pushRemote({ quiet: true });
}

function parseTags(value) {
  return [...new Set(
    value.split(/[\s,]+/)
      .map((tag) => tag.trim().replace(/^#/, ""))
      .filter(Boolean)
  )];
}

async function saveEntry() {
  const text = $("#entryText").value.trim();
  const datetimeValue = $("#entryDateTime").value;
  if (!text && state.pendingPhotos.length === 0 && state.existingPhotos.length === 0 && state.stickers.length === 0) {
    toast("글이나 미디어, 스티커를 먼저 넣어줘.");
    return;
  }
  if (!datetimeValue) {
    toast("날짜와 시간을 확인해줘.");
    return;
  }

  const saveBtn = $("#saveEntryBtn");
  saveBtn.disabled = true;
  $("#composerMessage").textContent = "저장 중…";

  try {
    const id = state.editingId || uid();
    const oldEntry = data.entries.find((entry) => entry.id === id);
    const removedPhotos = oldEntry
      ? oldEntry.photos.filter((path) => !state.existingPhotos.includes(path))
      : [];

    let uploadedPaths = [];
    if (state.pendingPhotos.length) {
      if (!isConfigured()) {
        throw new Error("미디어는 GitHub 연결 후 저장할 수 있어. 설정에서 이름과 토큰을 입력해줘.");
      }
      $("#composerMessage").textContent = `미디어 ${state.pendingPhotos.length}개 업로드 중…`;
      uploadedPaths = await Promise.all(state.pendingPhotos.map((item, i) => uploadPhoto(item.file, id, i + 1)));
    }

    const now = new Date().toISOString();
    const entry = normalizeEntry({
      id,
      text,
      datetime: new Date(datetimeValue).toISOString(),
      tags: parseTags($("#tagInput").value),
      photos: [...state.existingPhotos, ...uploadedPaths],
      stickers: [...state.stickers],
      createdAt: oldEntry?.createdAt || now,
      updatedAt: now
    });

    const index = data.entries.findIndex((item) => item.id === id);
    if (index >= 0) data.entries[index] = entry;
    else data.entries.push(entry);
    delete data.deleted[id];
    data.updatedAt = now;
    dirty = true;
    state.selectedDate = entryDateKey(entry);
    state.calendarMonth = startOfMonth(parseDateKey(state.selectedDate));
    saveLocal();
    renderAll();
    closeComposer();

    if (isConfigured()) {
      const ok = await pushRemote({ quiet: true });
      toast(ok ? "저장하고 동기화했어." : "기기에 저장했어. 동기화는 다시 시도할게.");
      if (ok) {
        for (const path of removedPhotos) deleteRemoteFile(path);
      }
    } else {
      toast("이 기기에 저장했어.");
    }
  } catch (error) {
    $("#composerMessage").textContent = error.message;
    toast(error.message);
  } finally {
    saveBtn.disabled = false;
  }
}

async function deleteEntry(id) {
  const entry = data.entries.find((item) => item.id === id);
  if (!entry) return;
  const preview = (entry.text || "미디어 기록").slice(0, 40);
  if (!await confirmDialog(`"${preview}" 기록을 삭제하면 되돌릴 수 없어요.`)) return;
  data.entries = data.entries.filter((item) => item.id !== id);
  data.deleted[id] = new Date().toISOString();
  data.updatedAt = new Date().toISOString();
  dirty = true;
  saveLocal();
  renderAll();

  if (isConfigured()) {
    const ok = await pushRemote({ quiet: true });
    toast(ok ? "삭제하고 동기화했어." : "기기에서 삭제했어. 동기화는 다시 시도할게.");
    if (ok) {
      for (const path of entry.photos) deleteRemoteFile(path);
    }
  } else {
    toast("삭제했어.");
  }
}

function adjustComposerForKeyboard() {
  const backdrop = $("#composerBackdrop");
  if (backdrop.hidden || !window.visualViewport) return;
  const viewport = window.visualViewport;
  const keyboardHeight = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
  backdrop.style.paddingBottom = `${keyboardHeight + 8}px`;
  const composer = $("#composer");
  composer.style.height = `${Math.max(300, viewport.height - 16)}px`;
  composer.style.maxHeight = `${Math.max(300, viewport.height - 16)}px`;
}

function stopVoice() {
  if (state.recognition && state.listening) state.recognition.stop();
  state.listening = false;
  $("#recordBtn")?.classList.remove("listening");
}

function toggleVoice() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    toast("이 브라우저는 음성 인식을 지원하지 않아. 키보드의 마이크를 써줘.");
    return;
  }
  if (state.listening) {
    stopVoice();
    return;
  }
  const recognition = new Recognition();
  recognition.lang = "ko-KR";
  recognition.interimResults = false;
  recognition.continuous = false;
  state.recognition = recognition;
  recognition.onstart = () => {
    state.listening = true;
    $("#recordBtn")?.classList.add("listening");
    $("#composerMessage").textContent = "듣는 중…";
  };
  recognition.onresult = (event) => {
    const transcript = [...event.results].map((result) => result[0].transcript).join(" ").trim();
    if (transcript) {
      const textarea = $("#entryText");
      textarea.value = `${textarea.value}${textarea.value ? " " : ""}${transcript}`;
    }
  };
  recognition.onerror = () => toast("음성을 듣지 못했어.");
  recognition.onend = () => {
    state.listening = false;
    $("#recordBtn")?.classList.remove("listening");
    $("#composerMessage").textContent = "";
    adjustComposerForKeyboard();
  };
  recognition.start();
}

function download(filename, content, type = "application/json") {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportDayMarkdown() {
  const entries = entriesForDate(state.selectedDate);
  const lines = [`# ${formatDateTitle(state.selectedDate)}`, ""];
  for (const entry of entries) {
    lines.push(`## ${formatTime(entry.datetime)}`, "", entry.text || "", "");
    if (entry.tags.length) lines.push(entry.tags.map((tag) => `#${tag}`).join(" "), "");
    for (const path of entry.photos) lines.push(`- 미디어: ${path}`);
    if (entry.photos.length) lines.push("");
  }
  download(`diary-${state.selectedDate}.md`, lines.join("\n"), "text/markdown");
}

function fillSettingsForm() {
  $("#repoNameInput").value = config.name || "";
  $("#tokenInput").value = config.token || "";
}

function exportAllMarkdown() {
  const lines = ["# 시간별 일기", ""];
  let currentDate = "";
  for (const entry of sortedEntries()) {
    const key = entryDateKey(entry);
    if (key !== currentDate) {
      currentDate = key;
      lines.push(`## ${formatDateTitle(key)}`, "");
    }
    lines.push(`### ${formatTime(entry.datetime)}`, "", entry.text || "", "");
    if (entry.tags.length) lines.push(entry.tags.map((tag) => `#${tag}`).join(" "), "");
    for (const path of entry.photos) lines.push(`- 미디어: ${path}`);
    if (entry.photos.length) lines.push("");
  }
  download(`time-diary-${dateKey(new Date())}.md`, lines.join("\n"), "text/markdown");
}

function setupLightboxZoom(el) {
  if (!el) return;
  let scale = 1, startDist = 0, startScale = 1, tx = 0, ty = 0, startX = 0, startY = 0, dragging = false;
  const pointers = new Map();
  const apply = () => { el.style.transform = `translate(${tx}px,${ty}px) scale(${scale})`; };
  el.addEventListener("pointerdown", (e) => { pointers.set(e.pointerId, e); el.setPointerCapture(e.pointerId); if (pointers.size === 2) { const pts=[...pointers.values()]; startDist=Math.hypot(pts[0].clientX-pts[1].clientX, pts[0].clientY-pts[1].clientY); startScale=scale; } else { dragging=true; startX=e.clientX-tx; startY=e.clientY-ty; } });
  el.addEventListener("pointermove", (e) => { if (!pointers.has(e.pointerId)) return; pointers.set(e.pointerId, e); if (pointers.size === 2) { const pts=[...pointers.values()]; const dist=Math.hypot(pts[0].clientX-pts[1].clientX, pts[0].clientY-pts[1].clientY); scale=Math.min(5, Math.max(1, startScale * dist / Math.max(startDist,1))); if (scale===1){tx=0;ty=0;} apply(); } else if (dragging && scale > 1) { tx=e.clientX-startX; ty=e.clientY-startY; apply(); } });
  const end = (e) => { pointers.delete(e.pointerId); dragging=false; if (scale <= 1.02) { scale=1; tx=0; ty=0; apply(); } };
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  el.addEventListener("dblclick", () => { scale = scale > 1 ? 1 : 2.2; tx=0; ty=0; apply(); });
}

function bindEvents() {
  $("#forceUpdateBtn")?.addEventListener("click", async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== "time-diary-media-v1").map((key) => caches.delete(key)));
      const registrations = await navigator.serviceWorker?.getRegistrations?.() || [];
      await Promise.all(registrations.map((registration) => registration.unregister()));
    } catch {}
    location.reload();
  });
  document.addEventListener("gesturestart", (event) => { if ($("#lightbox").hidden) event.preventDefault(); });
  $("#lightboxClose").addEventListener("click", () => { $("#lightbox").hidden = true; $("#lightboxStage").innerHTML = ""; });
  $("#lightbox").addEventListener("click", (event) => { if (event.target.id === "lightbox") { event.currentTarget.hidden = true; $("#lightboxStage").innerHTML = ""; } });
  document.addEventListener("input", (event) => {
    if (!event.target.classList.contains("audio-seek")) return;
    const audio = event.target.closest(".entry-audio")?.querySelector("audio");
    if (audio?.duration) audio.currentTime = audio.duration * Number(event.target.value) / 100;
  });
  document.addEventListener("click", (event) => {
    const videoLoad = event.target.closest("[data-video-load]");
    if (videoLoad) {
      const video = videoLoad.parentElement.querySelector("video");
      videoLoad.innerHTML = "<span class=\"video-spinner\"></span>";
      videoLoad.disabled = true;
      photoUrl(videoLoad.dataset.videoLoad).then((url) => {
        if (!url) { videoLoad.innerHTML = "▶"; videoLoad.disabled = false; return; }
        video.src = url;
        videoLoad.remove();
        video.play().catch(() => {});
      }).catch(() => { videoLoad.innerHTML = "▶"; videoLoad.disabled = false; });
      return;
    }
    const media = event.target.closest(".photo-grid img, .photo-grid video, .media-grid img, .media-grid video");
    if (media?.src) {
      const stage = $("#lightboxStage");
      stage.innerHTML = media.tagName === "VIDEO" ? `<video src="${media.src}" controls playsinline autoplay></video>` : `<img src="${media.src}" alt="확대 사진">`;
      $("#lightbox").hidden = false;
      setupLightboxZoom(stage.firstElementChild);
      return;
    }
    const play = event.target.closest(".audio-play");
    if (!play) return;
    const audio = play.closest(".entry-audio")?.querySelector("audio");
    if (!audio) return;
    if (audio.paused) { audio.play(); play.textContent = "❚❚"; }
    else { audio.pause(); play.textContent = "▶"; }
    audio.onended = () => { play.textContent = "▶"; };
    audio.ontimeupdate = () => {
      const bars = [...play.closest(".entry-audio").querySelectorAll(".audio-wave i")];
      const ratio = audio.duration ? audio.currentTime / audio.duration : 0;
      bars.forEach((bar, i) => bar.classList.toggle("played", i / bars.length <= ratio));
      const seek = play.closest(".entry-audio").querySelector(".audio-seek");
      if (seek && document.activeElement !== seek) seek.value = Math.round(ratio * 100);
    };
  });
  $$(".bottom-nav button").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.view));
  });

  $("#addBtn").addEventListener("click", () => openComposer());
  $("#tagWriteBtn").addEventListener("click", () => openComposer());
  $("#todayTopBtn")?.addEventListener("click", () => {
    state.selectedDate = dateKey(new Date());
    state.calendarMonth = startOfMonth(new Date());
    switchView("diary");
    renderDiary();
  });
  $("#searchBtn").addEventListener("click", () => {
    switchView("search");
    setTimeout(() => $("#searchInput").focus({ preventScroll: true }), 80);
  });
  $("#syncNowBtn").addEventListener("click", () => syncNow());
  $("#deviceList").addEventListener("click", (event) => {
    const button = event.target.closest("[data-delete-device]");
    if (button) deleteDevice(button.dataset.deleteDevice);
  });
  $("#todayBtn").addEventListener("click", () => {
    state.selectedDate = dateKey(new Date());
    state.calendarMonth = startOfMonth(new Date());
    renderDiary();
  });
  let calendarTouchX = null;
  const calendarArea = $("#calendarGrid")?.closest(".sheet-head") || $("#calendarGrid");
  calendarArea?.addEventListener("touchstart", (event) => { calendarTouchX = event.touches[0].clientX; }, { passive: true });
  calendarArea?.addEventListener("touchend", (event) => {
    if (calendarTouchX === null) return;
    const dx = event.changedTouches[0].clientX - calendarTouchX;
    calendarTouchX = null;
    if (Math.abs(dx) < 45) return;
    state.calendarMonth = new Date(state.calendarMonth.getFullYear(), state.calendarMonth.getMonth() + (dx < 0 ? 1 : -1), 1);
    state.calendarExpanded = true;
    renderCalendar();
  }, { passive: true });
  $("#prevMonthBtn").addEventListener("click", () => {
    state.calendarMonth = new Date(state.calendarMonth.getFullYear(), state.calendarMonth.getMonth() - 1, 1);
    state.calendarExpanded = true;
    renderCalendar();
  });
  $("#nextMonthBtn").addEventListener("click", () => {
    state.calendarMonth = new Date(state.calendarMonth.getFullYear(), state.calendarMonth.getMonth() + 1, 1);
    state.calendarExpanded = true;
    renderCalendar();
  });
  $("#monthTitleBtn").addEventListener("click", () => {
    state.calendarExpanded = !state.calendarExpanded;
    renderCalendar();
  });
  $("#toggleCalendarBtn").addEventListener("click", () => {
    state.calendarExpanded = !state.calendarExpanded;
    renderCalendar();
  });
  $("#calendarGrid").addEventListener("click", (event) => {
    const button = event.target.closest("[data-date]");
    if (!button) return;
    state.selectedDate = button.dataset.date;
    state.calendarMonth = startOfMonth(parseDateKey(state.selectedDate));
    renderDiary();
  });
  $("#exportDayBtn").addEventListener("click", exportDayMarkdown);

  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-tag-all]")) {
      state.selectedTag = "";
      renderTags();
      return;
    }
    const tagButton = event.target.closest("[data-tag]");
    if (tagButton) {
      state.selectedTag = tagButton.dataset.tag;
      switchView("tags");
      renderTags();
      return;
    }
    const entryCardEl = event.target.closest(".entry-card");
    if (entryCardEl && !event.target.closest("button,input,audio,video,.photo-grid,.entry-tags")) {
      const row = entryCardEl.closest("[data-entry-id]");
      const entry = data.entries.find((item) => item.id === row?.dataset.entryId);
      if (entry) openComposer(entry);
      return;
    }
    const actionButton = event.target.closest("[data-action]");
    if (!actionButton) return;
    const row = actionButton.closest("[data-entry-id]");
    const entry = data.entries.find((item) => item.id === row?.dataset.entryId);
    if (!entry) return;
    if (actionButton.dataset.action === "edit") openComposer(entry);
    if (actionButton.dataset.action === "delete") deleteEntry(entry.id);
  });

  $("#searchInput").addEventListener("input", renderSearch);

  $("#cancelEntryBtn").addEventListener("click", closeComposer);
  $("#saveEntryBtn").addEventListener("click", saveEntry);
  $("#deleteEntryBtn")?.addEventListener("click", () => { const id = state.editingId; if (id) { closeComposer(); deleteEntry(id); } });
  $("#nowBtn").addEventListener("click", () => {
    $("#entryDateTime").value = toLocalInputValue(new Date());
  });
  $("#tagFocusBtn").addEventListener("click", () => { const input = $("#tagInput"); input.style.display = "block"; input.focus(); });
    let recorder = null;
  let recordChunks = [];
  $("#recorderWave").innerHTML = Array.from({length:56},(_,i)=>`<i style="height:${5+Math.abs(Math.sin(i*1.35))*34}px"></i>`).join("");
  $("#recordBtn").addEventListener("click", () => { $("#recorderBackdrop").hidden = false; });
  $("#recorderClose").addEventListener("click", () => { if (recorder?.state === "recording") recorder.stop(); $("#recorderBackdrop").hidden = true; });
  $("#recorderBackdrop").addEventListener("click", (event) => { if (event.target === event.currentTarget && recorder?.state !== "recording") event.currentTarget.hidden = true; });
  let recordStarted = 0, recordTimer = null;
  $("#recorderToggle").addEventListener("click", async () => {
    if (recorder && recorder.state === "recording") { recorder.stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast("이 브라우저에서는 직접 녹음이 안 돼. 음성 파일을 첨부해줘.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/mp4", "audio/webm", "audio/ogg"].find((type) => MediaRecorder.isTypeSupported(type)) || "";
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recordChunks = [];
      recorder.addEventListener("dataavailable", (event) => { if (event.data.size) recordChunks.push(event.data); });
      recorder.addEventListener("stop", () => {
        stream.getTracks().forEach((track) => track.stop());
        $("#recordBtn").classList.remove("listening");
        $("#recorderToggle").classList.remove("recording");
        $("#recorderLabel").textContent = "오디오 녹음 시작";
        clearInterval(recordTimer);
        $("#recorderBackdrop").hidden = true;
        $("#composerMessage").textContent = "";
        const type = recorder.mimeType || "audio/mp4";
        const ext = type.includes("webm") ? "webm" : type.includes("ogg") ? "ogg" : "m4a";
        const file = new File(recordChunks, `voice-${Date.now()}.${ext}`, { type });
        if (state.existingPhotos.length + state.pendingPhotos.length >= 10) { toast("미디어는 기록 하나에 최대 10개까지야."); return; }
        state.pendingPhotos.push({ file, url: URL.createObjectURL(file) });
        renderPhotoPreview();
        toast("음성 기록을 첨부했어.");
      });
      recorder.start();
      recordStarted = Date.now();
      $("#recorderTime").textContent = "0:00";
      clearInterval(recordTimer);
      recordTimer = setInterval(() => { const sec=Math.floor((Date.now()-recordStarted)/1000); $("#recorderTime").textContent=`${Math.floor(sec/60)}:${String(sec%60).padStart(2,"0")}`; }, 250);
      $("#recordBtn").classList.add("listening");
      $("#recorderToggle").classList.add("recording");
      $("#recorderLabel").textContent = "녹음 중… 다시 누르면 멈춰";
      $("#composerMessage").textContent = "녹음 중…";
    } catch {
      toast("마이크 권한을 허용해줘.");
    }
  });
  $("#composerBackdrop").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closeComposer();
  });
  $("#photoInput").addEventListener("change", (event) => {
    const allFiles = [...event.target.files];
    const files = allFiles.filter((file) => file.size <= 25 * 1024 * 1024);
    if (files.length < allFiles.length) toast("25MB가 넘는 파일은 GitHub에 올리기 어려워서 제외했어.");
    const room = Math.max(0, 10 - state.existingPhotos.length - state.pendingPhotos.length);
    if (files.length > room) toast(`미디어는 기록 하나에 최대 10개까지야. ${room}개만 추가했어.`);
    for (const file of files.slice(0, room)) {
      state.pendingPhotos.push({ file, url: URL.createObjectURL(file) });
    }
    event.target.value = "";
    renderPhotoPreview();
  });
  $("#photoPreview").addEventListener("click", async (event) => {
    const existing = event.target.closest("[data-remove-existing]");
    const pending = event.target.closest("[data-remove-pending]");
    if (existing) {
      if (!await confirmDialog("이 미디어를 기록에서 삭제할까요? 저장하면 파일도 삭제돼요.")) return;
      state.existingPhotos.splice(Number(existing.dataset.removeExisting), 1);
    }
    if (pending) {
      if (!await confirmDialog("첨부한 이 미디어를 삭제할까요?")) return;
      const [removed] = state.pendingPhotos.splice(Number(pending.dataset.removePending), 1);
      if (removed) URL.revokeObjectURL(removed.url);
    }
    if (existing || pending) renderPhotoPreview();
  });

  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", adjustComposerForKeyboard);
    window.visualViewport.addEventListener("scroll", adjustComposerForKeyboard);
  }

  $("#connectBtn").addEventListener("click", async (event) => {
    event.preventDefault();
    config = {
      name: $("#repoNameInput").value.trim(),
      token: $("#tokenInput").value.trim(),
      branch: config.branch || "main",
      folder: config.folder || "diary"
    };
    if (!config.name || /\s/.test(config.name)) {
      $("#syncMessage").textContent = "사용할 이름을 공백 없이 입력해줘.";
      return;
    }
    if (!config.name.includes("/")) delete config.repoFullName;
    if (!config.token) {
      $("#syncMessage").textContent = "토큰을 입력해줘.";
      return;
    }
    saveConfig();
    localStorage.removeItem(LS.presenceOff);
    $("#syncMessage").textContent = "연결 확인 중…";
    const ok = dirty ? await pushRemote({ quiet: true }) : await pullRemote({ quiet: true });
    $("#syncMessage").textContent = ok
      ? "연결됐어. 다른 기기에서도 같은 이름과 토큰을 입력하면 동기화돼."
      : "연결하지 못했어. 이름과 토큰 권한을 확인해줘. 토큰은 일기 데이터 비공개 레포 하나에만 허용돼 있어야 해.";
    if (ok) { toast("GitHub 동기화가 연결됐어."); refreshDevices({ force: true }); }
    updateSyncBadge();
  });

  $("#disconnectBtn").addEventListener("click", async () => {
    if (!await confirmDialog("이 기기에서 토큰을 지울까요? 일기 데이터는 지워지지 않아요.", { title: "토큰을 지울까요?" })) return;
    config.token = "";
    saveConfig();
    fillSettingsForm();
    $("#syncMessage").textContent = "토큰을 지웠어. 지금은 로컬 모드야.";
    updateSyncBadge();
  });

  async function updateSetting(key, value) {
    data.settings[key] = value;
    data.updatedAt = new Date().toISOString();
    dirty = true;
    saveLocal();
    applySettings();
    updateSyncBadge();
    if (isConfigured()) pushRemote({ quiet: true });
  }
  $$("[data-setting]").forEach((button) => {
    button.addEventListener("click", () => updateSetting(button.dataset.setting, button.dataset.value));
  });
  $("#fontFileInput")?.addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) { toast("폰트 파일은 4MB 이하로 넣어줘."); return; }
    const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
    try { localStorage.setItem("timeDiary.customFont.v1", dataUrl); } catch { toast("폰트가 너무 커서 이 기기에 저장하지 못했어."); return; }
    localStorage.setItem("timeDiary.customFontName.v1", file.name);
    await loadCustomFont();
    await updateSetting("fontFamily", "custom");
    toast("내 폰트를 적용했어.");
    event.target.value = "";
  });
  $("#themeGrid").addEventListener("click", (event) => {
    const button = event.target.closest("[data-theme-value]");
    if (button) updateSetting("theme", button.dataset.themeValue);
  });

  $("#exportAllMdBtn").addEventListener("click", exportAllMarkdown);
  $("#deleteAllBtn").addEventListener("click", async () => {
    if (!data.entries.length) return toast("지울 기록이 없어.");
    if (!await confirmDialog(`모든 기록 ${data.entries.length}개를 지우면 되돌릴 수 없어요.`)) return;
    if (!await confirmDialog("정말로 모든 기록을 삭제할까요?")) return;
    const now = new Date().toISOString();
    for (const entry of data.entries) data.deleted[entry.id] = now;
    const photos = data.entries.flatMap((entry) => entry.photos);
    data.entries = [];
    data.updatedAt = now;
    dirty = true;
    saveLocal();
    renderAll();
    if (isConfigured()) {
      const ok = await pushRemote({ quiet: true });
      toast(ok ? "모든 기록을 지우고 동기화했어." : "기기에서 지웠어. 동기화는 다시 시도할게.");
      if (ok) for (const path of photos) deleteRemoteFile(path);
    } else {
      toast("모든 기록을 지웠어.");
    }
  });
  $("#exportJsonBtn").addEventListener("click", () => {
    download(`time-diary-backup-${dateKey(new Date())}.json`, JSON.stringify(data, null, 2));
  });
  $("#importJsonInput").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const imported = normalizeData(JSON.parse(await file.text()));
      if (!await confirmDialog(`백업 기록 ${imported.entries.length}개를 가져올까요? 현재 기록과 합쳐지고 동기화돼요.`, { title: "백업을 가져올까요?", okLabel: "가져오기" })) return;
      data = mergeData(data, imported);
      dirty = true;
      saveLocal();
      applySettings();
      renderAll();
      toast("백업을 가져왔어.");
      if (isConfigured()) pushRemote({ quiet: true });
    } catch {
      toast("가져오지 못했어. JSON 파일을 확인해줘.");
    } finally {
      event.target.value = "";
    }
  });

  window.addEventListener("online", () => syncNow({ quiet: true }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && isConfigured()) syncNow({ quiet: true });
  });
  window.addEventListener("focus", () => {
    if (isConfigured()) syncNow({ quiet: true });
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applySettings);
}

async function init() {
  const savedView = (() => { try { return sessionStorage.getItem("timeDiary.view"); } catch { return null; } })();
  fillSettingsForm();
  applySettings();
  bindEvents();
  renderAll();
  if (savedView && ["diary","tags","media","search","stats","settings"].includes(savedView)) switchView(savedView);

  if ("serviceWorker" in navigator) {
    // 새 버전이 적용돼도 화면을 강제로 새로고침하지 않는다 (설정 입력 중 홈으로 튕기는 문제 방지)
    navigator.serviceWorker.register("./sw.js?v=85", { updateViaCache: "none" })
      .then((registration) => registration.update())
      .catch(() => {});
  }

  if (isConfigured()) {
    await syncNow({ quiet: true });
    // 다른 기기에서 쓴 기록을 빠르게 가져오되, 화면이 보일 때만 확인한다.
    setInterval(() => {
      if (document.visibilityState === "visible" && !state.syncing) syncNow({ quiet: true });
    }, 20000);
  }
}

init();
