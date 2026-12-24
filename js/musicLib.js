// 星钻圣诞树 · 背景音乐曲库
// 曲目只保存在访问者本机浏览器（IndexedDB），不上传任何服务器；
// 版权曲目由访问者自备音频文件绑定，避免在仓库里分发受版权保护的音乐。

const DB_NAME = 'dtree-music';
const DB_STORE = 'tracks';
const DB_VER = 1;

// 推荐曲目槽位：点击后选择本地音频文件即可绑定，下次打开自动记住
const PRESETS = [
  { id: 'preset-last-christmas-mr-lawrence', name: 'Merry Christmas Mr. Lawrence', sub: '圣诞快乐，劳伦斯先生' },
  { id: 'preset-christmas-knot', name: '圣诞结', sub: '陈奕迅' },
  { id: 'preset-last-christmas', name: 'Last Christmas', sub: 'Wham!' },
];

let dbPromise = null;
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function readAll() {
  const db = await openDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function put(track) {
  const db = await openDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(track);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function remove(id) {
  const db = await openDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

const state = {
  tracks: [],        // 已入库曲目
  playingId: null,
  opts: null,
  pendingPreset: null,
};

function el(id) { return document.getElementById(id); }

function fmtSize(bytes) {
  if (!bytes) return '';
  const mb = bytes / 1048576;
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

function render() {
  const list = el('musicList');
  if (!list) return;
  list.innerHTML = '';
  const boundPresets = new Set(state.tracks.map((t) => t.id));

  PRESETS.forEach((p) => {
    if (boundPresets.has(p.id)) return;
    const row = document.createElement('button');
    row.className = 'music-row music-row-preset';
    row.innerHTML = `<span class="music-row-icon">＋</span>
      <span class="music-row-text"><b>${p.name}</b><i>${p.sub || ''} · 点此绑定本地音频</i></span>`;
    row.addEventListener('click', () => {
      state.pendingPreset = p;
      el('musicLibInput')?.click();
    });
    list.appendChild(row);
  });

  state.tracks.forEach((t) => {
    const row = document.createElement('div');
    const isPlaying = state.playingId === t.id;
    row.className = `music-row${isPlaying ? ' playing' : ''}`;
    row.innerHTML = `<button class="music-play" title="播放 / 暂停">${isPlaying ? '❙❙' : '▶'}</button>
      <span class="music-row-text"><b>${t.name}</b><i>${isPlaying ? '正在播放' : fmtSize(t.blob?.size) || '本地音乐'}</i></span>
      <button class="music-del" title="从曲库移除">✕</button>`;
    row.querySelector('.music-play').addEventListener('click', () => toggleTrack(t));
    row.querySelector('.music-del').addEventListener('click', async (e) => {
      e.stopPropagation();
      await remove(t.id);
      if (state.playingId === t.id) state.opts.onStop?.();
      state.playingId = null;
      state.tracks = state.tracks.filter((x) => x.id !== t.id);
      render();
    });
    list.appendChild(row);
  });

  if (!list.children.length) {
    const empty = document.createElement('p');
    empty.className = 'music-empty';
    empty.textContent = '曲库还是空的，点下方按钮添加几首圣诞歌吧';
    list.appendChild(empty);
  }
  const tip = el('musicNowPlaying');
  if (tip) {
    const cur = state.tracks.find((t) => t.id === state.playingId);
    tip.textContent = cur ? `♪ ${cur.name}` : '♪ 未播放（银河海浪会随音乐起伏）';
  }
}

async function toggleTrack(track) {
  if (state.playingId === track.id) {
    state.opts.onStop?.();
    state.playingId = null;
    render();
    return;
  }
  try {
    await state.opts.onPlay(track);
    state.playingId = track.id;
    render();
  } catch {
    state.opts.onToast('这个音频浏览器没法解码，换 mp3 / m4a 试试');
  }
}

function step(delta) {
  if (!state.tracks.length) return;
  const idx = state.tracks.findIndex((t) => t.id === state.playingId);
  const next = state.tracks[(idx + delta + state.tracks.length) % state.tracks.length];
  toggleTrack(next);
}

async function addFiles(files) {
  const list = Array.from(files || []).filter((f) => f.type.startsWith('audio/') || /\.(mp3|m4a|aac|ogg|wav|flac)$/i.test(f.name));
  if (!list.length) return;
  const preset = state.pendingPreset;
  for (let i = 0; i < list.length; i++) {
    const file = list[i];
    let id, name;
    if (preset && i === 0) {
      id = preset.id;
      name = preset.name;
    } else {
      id = `user-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`;
      name = file.name.replace(/\.[^.]+$/, '');
    }
    const track = { id, name, blob: file, size: file.size, addedAt: Date.now() };
    await put(track);
    state.tracks = state.tracks.filter((t) => t.id !== id).concat(track);
  }
  state.pendingPreset = null;
  state.opts.onToast(`已加入曲库 ${list.length} 首，只保存在本机浏览器 ♪`);
  render();
  if (preset) toggleTrack(state.tracks.find((t) => t.id === preset.id));
}

export const musicLib = {
  async init({ onPlay, onStop, onToast }) {
    state.opts = { onPlay, onStop, onToast };
    state.tracks = (await readAll()).sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
    render();
    const input = el('musicLibInput');
    input?.addEventListener('change', async (e) => {
      await addFiles(e.target.files);
      e.target.value = '';
    });
    el('musicPrevBtn')?.addEventListener('click', () => step(-1));
    el('musicNextBtn')?.addEventListener('click', () => step(1));
  },
  markStopped() {
    if (state.playingId) { state.playingId = null; render(); }
  },
  next() { step(1); },
};
