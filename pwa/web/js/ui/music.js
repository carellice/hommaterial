// The music of the home server, a page of the bottom bar (ui/Music.kt): songs, albums, artists and
// folders of the folder of the account, a player that keeps playing from page to page, and the upload.
import { html, useState, useEffect, useRef } from '../lib.js';
import { Icon, IconButton, Spinner, Dialog, Menu, useBack } from './common.js';
import * as store from '../store.js';
import { get, post } from '../net.js';
import { str, plural } from '/shared/i18n.js';

// ——— The library and the player, kept while the app is open ———

const model = { tracks: null, loading: false, failed: false, queue: [], index: -1, playing: false, position: 0, duration: 0, shuffle: false, repeat: false, upload: null, book: null, booksFolder: null, boost: 100 };
const listeners = new Set();
const set = (change) => {
  Object.assign(model, change);
  listeners.forEach((l) => l());
};

function useModel() {
  const [, tick] = useState(0);
  useEffect(() => {
    const listener = () => tick((n) => n + 1);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);
  return model;
}

export async function reloadMusic() {
  if (model.loading) return;
  set({ loading: true });
  try {
    const { tracks, audiobooks } = await get('/api/music');
    set({ tracks: sortTracks(tracks), booksFolder: audiobooks ?? null, failed: false });
  } catch (e) {
    set({ failed: true });
    store.say(e.message);
  } finally {
    set({ loading: false });
  }
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const sortTracks = (tracks) => [...tracks].sort((a, b) =>
  collator.compare(a.artist, b.artist) || collator.compare(a.album, b.album) || a.disc - b.disc || a.number - b.number || collator.compare(a.title, b.title));

export const fileUrl = (t) => '/api/music/file?path=' + encodeURIComponent(t.path);
export const coverUrl = (t) => '/api/music/cover?path=' + encodeURIComponent(t.path);

const audio = new Audio();
audio.preload = 'auto';
const current = () => model.queue[model.index] ?? null;

// The volume of the audiobooks can go up to 200%, through Web Audio: set up only once a boost is first
// wanted, since from then on the sound passes there.
const BOOST = 'hm.audiobooks.boost';
export const BOOST_LEVELS = [100, 150, 200];
const boostLevel = () => (BOOST_LEVELS.includes(Number(localStorage.getItem(BOOST))) ? Number(localStorage.getItem(BOOST)) : 100);
let gain = null;
function applyBoost() {
  const level = model.book ? boostLevel() : 100;
  if (!gain) {
    if (level === 100 || !window.AudioContext) return;
    const context = new AudioContext();
    gain = context.createGain();
    context.createMediaElementSource(audio).connect(gain).connect(context.destination);
  }
  if (gain.context.state === 'suspended') gain.context.resume().catch(() => {});
  gain.gain.value = level / 100;
}
/** The next volume of the audiobooks: 100%, 150%, 200% and again. */
export function cycleBoost() {
  localStorage.setItem(BOOST, String(BOOST_LEVELS[(BOOST_LEVELS.indexOf(boostLevel()) + 1) % BOOST_LEVELS.length]));
  applyBoost();
  set({ boost: boostLevel() });
}

function load(index, autoplay = true, at = 0) {
  const track = model.queue[index];
  if (!track) return;
  set({ index, position: at, duration: track.duration / 1000 });
  audio.src = fileUrl(track);
  if (at) audio.addEventListener('loadedmetadata', () => { audio.currentTime = at; }, { once: true });
  applyBoost();
  set({ boost: boostLevel() });
  if (autoplay) audio.play().catch(() => set({ playing: false }));
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title, artist: track.artist, album: track.album,
      artwork: [{ src: coverUrl(track), sizes: '512x512' }],
    });
  }
}

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Plays [tracks] from the one at [start], or all mixed. */
export function play(tracks, start = 0, shuffle = false) {
  if (!tracks.length) return;
  keepPlace();
  const queue = shuffle ? shuffled(tracks) : tracks;
  set({ queue, shuffle, book: null });
  load(shuffle ? 0 : start);
}

// ——— Audiobooks (music/Music.kt): the songs under a folder named Audiolibri or Audiobooks at the top
// of the music. Each folder in it is a book, its files the chapters; a file there alone is a book by itself.

const BOOKS_FOLDER = 'Audiolibri/';
export const isBook = (t) => /^(audiolibri|audiobooks)$/i.test(t.folder.split('/')[0]);
const bookKey = (t) => { const parts = t.folder.split('/'); return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : t.path; };
const bookTitle = (t) => t.folder.split('/')[1] ?? t.title;
const bookChapters = (tracks, key) => tracks.filter((t) => isBook(t) && bookKey(t) === key)
  .sort((a, b) => collator.compare(a.folder, b.folder) || a.disc - b.disc || a.number - b.number || collator.compare(a.title, b.title));

// Where each book was left: its chapter and the seconds into it, kept in the browser.
const PLACES = 'hm.audiobooks';
const places = () => { try { return JSON.parse(localStorage.getItem(PLACES) || '{}') || {}; } catch { return {}; } };
// [at]: when the place was written, to keep the latest among the devices of the account.
function setPlace(key, place, share = true) {
  const all = places();
  const at = place?.at ?? Date.now();
  if (place) all[key] = { ...place, at };
  else delete all[key];
  localStorage.setItem(PLACES, JSON.stringify(all));
  // The other devices of the account go on from here: the server keeps the latest place of each book.
  if (share) post('/api/audiobooks/place', { book: key, path: place?.path ?? null, time: place?.time ?? 0, at }).catch(() => {});
}
/** Takes the places and chapters listened to of the other devices, where they are later than the ones of here. */
export async function pullPlaces() {
  let state;
  try { state = await get('/api/audiobooks'); } catch { return; }
  const mine = places();
  for (const [key, place] of Object.entries(state.places ?? {})) {
    if ((mine[key]?.at ?? 0) < place.at) setPlace(key, place, false);
  }
  for (const [key, at] of Object.entries(state.cleared ?? {})) {
    if (mine[key] && (mine[key].at ?? 0) < at) setPlace(key, null, false);
  }
  const done = listened();
  for (const [key, paths] of Object.entries(state.done ?? {})) done[key] = [...new Set([...(done[key] ?? []), ...paths])];
  localStorage.setItem(DONE, JSON.stringify(done));
  set({});
}
// The chapters of each book listened to their end, by their path.
const DONE = 'hm.audiobooks.done';
const listened = () => { try { return JSON.parse(localStorage.getItem(DONE) || '{}') || {}; } catch { return {}; } };
function markListened(key, path) {
  const all = listened();
  all[key] = [...new Set([...(all[key] ?? []), path])];
  localStorage.setItem(DONE, JSON.stringify(all));
  post('/api/audiobooks/done', { book: key, path }).catch(() => {});
}
function keepPlace() {
  const track = current();
  if (model.book && track) setPlace(model.book, { path: track.path, time: audio.currentTime });
}

/** Plays the audiobook [key] of [chapters]: from the chapter at [start] when given, else from where it was left. */
export async function playBook(key, chapters, start) {
  if (!chapters.length) return;
  keepPlace();
  // Where another device of the account left it, when that is later.
  if (start == null) await Promise.race([pullPlaces(), new Promise((r) => setTimeout(r, 3000))]);
  const saved = start == null ? places()[key] : null;
  const index = saved ? chapters.findIndex((t) => t.path === saved.path) : -1;
  set({ queue: chapters, shuffle: false, repeat: false, book: key });
  load(index >= 0 ? index : start ?? 0, true, index >= 0 ? saved.time : 0);
}

export const toggle = () => (audio.paused ? audio.play().catch(() => {}) : audio.pause());
export function next() {
  if (model.index + 1 < model.queue.length) load(model.index + 1);
  else if (model.repeat && model.queue.length) load(0);
}
export function previous() {
  if (audio.currentTime > 3 || model.index === 0) audio.currentTime = 0;
  else load(model.index - 1);
}
export const seek = (seconds) => { audio.currentTime = seconds; };
/** Moves [seconds] forward in the track that plays, or back when negative. */
const skip = (seconds) => seek(Math.max(0, Math.min(audio.currentTime + seconds, audio.duration || Infinity)));

/**
 * Puts [track] in the queue: right after the one that plays when [next], at its end otherwise.
 * With nothing in the queue it plays at once. In shuffle the queue is already in its mixed order.
 */
export function enqueue(track, next) {
  if (!current()) {
    play([track]);
    return;
  }
  const queue = [...model.queue];
  queue.splice(next ? model.index + 1 : queue.length, 0, track);
  set({ queue });
}
/** Jumps to the song at [index] of the queue. */
export const playAt = (index) => load(index);
/** Takes the song at [index], one after the one that plays, out of the queue. */
export const removeAt = (index) => set({ queue: model.queue.filter((_, i) => i !== index) });
export function stop() {
  keepPlace();
  set({ book: null });
  audio.pause();
  audio.removeAttribute('src');
  set({ queue: [], index: -1, playing: false });
}

audio.addEventListener('play', () => { if (gain) applyBoost(); set({ playing: true }); });
audio.addEventListener('pause', () => { keepPlace(); set({ playing: false }); });
audio.addEventListener('ended', () => {
  if (model.book && current()) markListened(model.book, current().path);
  // A book listened to the end starts again from the beginning.
  if (model.book && model.index + 1 >= model.queue.length) setPlace(model.book, null);
  next();
});
audio.addEventListener('loadedmetadata', () => Number.isFinite(audio.duration) && set({ duration: audio.duration }));
let lastTick = 0;
audio.addEventListener('timeupdate', () => {
  // Four times a second is enough for the bar, and spares the rest of the page.
  if (Math.abs(audio.currentTime - lastTick) < 0.25) return;
  if (Math.floor(audio.currentTime / 10) !== Math.floor(lastTick / 10)) keepPlace();
  lastTick = audio.currentTime;
  set({ position: audio.currentTime });
});
if ('mediaSession' in navigator) {
  const actions = { play: toggle, pause: toggle, nexttrack: next, previoustrack: previous, seekto: (d) => seek(d.seekTime) };
  for (const [action, handler] of Object.entries(actions)) {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // Not every browser knows every action.
    }
  }
}

// ——— Upload ———

const AUDIO = /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav)$/i;

/** Sends the audio files among [files] to the folder of the account, or its folder [under], keeping the folders they come in. */
export async function upload(files, under = '') {
  const songs = [...files].filter((f) => AUDIO.test(f.name));
  if (!songs.length) {
    store.say(str('music_upload_none'));
    return;
  }
  let done = 0;
  const failed = [];
  for (const file of songs) {
    set({ upload: { done, total: songs.length } });
    const path = under + (file.webkitRelativePath || file.name);
    try {
      const response = await fetch('/api/music/file?path=' + encodeURIComponent(path), { method: 'PUT', body: file, credentials: 'same-origin' });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || String(response.status));
      done++;
    } catch {
      failed.push(file.name);
    }
  }
  set({ upload: null });
  store.say(failed.length ? str('music_upload_failed', failed.length, songs.length) : str('music_uploaded', done));
  await reloadMusic();
}

function pick(folder, under = '') {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = 'audio/*,.flac,.opus,.m4a';
  if (folder) input.webkitdirectory = true;
  input.onchange = () => input.files?.length && upload(input.files, under);
  input.click();
}

/** The button of the top bar that uploads songs or a whole folder; on the page of the audiobooks, into their folder. */
export function UploadButton({ books }) {
  const m = useModel();
  const [asking, setAsking] = useState(false);
  if (m.upload) return html`<span class="icon-btn" aria-busy="true" title=${str('music_uploading', m.upload.done + 1, m.upload.total)}><${Spinner} /></span>`;
  return html`
    <${IconButton} icon="upload" label=${str('music_upload')} onClick=${() => setAsking(true)} />
    ${asking && html`
      <${Dialog} title=${str('music_upload')} onDismiss=${() => setAsking(false)} actions=${html`
        <button class="text-btn" onClick=${() => setAsking(false)}>${str('cancel')}</button>`}>
        ${books ? html`
          <div class="body-medium faint" style="margin-bottom:12px">${str('audiobooks_upload_text')}</div>
          <button class="list-item" onClick=${() => { setAsking(false); pick(false, BOOKS_FOLDER); }}><${Icon} name="audio_file" cls="lead" /><span class="texts">${str('audiobooks_upload_files')}</span></button>
          <button class="list-item" onClick=${() => { setAsking(false); pick(true, BOOKS_FOLDER); }}><${Icon} name="menu_book" cls="lead" /><span class="texts">${str('audiobooks_upload_folder')}</span></button>` : html`
          <div class="body-medium faint" style="margin-bottom:12px">${str('music_upload_text')}</div>
          <button class="list-item" onClick=${() => { setAsking(false); pick(false); }}><${Icon} name="audio_file" cls="lead" /><span class="texts">${str('music_upload_files')}</span></button>
          <button class="list-item" onClick=${() => { setAsking(false); pick(true); }}><${Icon} name="folder" cls="lead" /><span class="texts">${str('music_upload_folder')}</span></button>`}
      <//>`}`;
}

// ——— The page ———

const VIEWS = [['songs', 'music_songs'], ['recent', 'music_recent'], ['albums', 'music_albums'], ['artists', 'music_artists'], ['folders', 'music_folders']];
/** How many of the songs added last the page of the recent ones shows. */
const RECENT_SHOWN = 100;
const recent = (tracks) => [...tracks].sort((a, b) => b.modified - a.modified).slice(0, RECENT_SHOWN);
const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
// 5:07, or from an hour on 10:43:05: long audiobooks read in hours, not in hundreds of minutes.
const time = (s) => {
  if (!Number.isFinite(s)) return '0:00';
  const two = (n) => String(Math.floor(n)).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two((s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};

function groups(tracks, view) {
  const by = new Map();
  for (const t of tracks) {
    const key = view === 'albums' ? t.albumKey : view === 'artists' ? t.artist || str('music_unknown_artist') : t.folder || '/';
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(t);
  }
  return [...by.entries()].map(([key, list]) => ({
    key, tracks: list,
    title: view === 'albums' ? list[0].album || str('music_unknown_album') : key,
    sub: view === 'albums' ? list[0].artist || str('music_unknown_artist') : plural('music_tracks', list.length),
  })).sort((a, b) => collator.compare(a.title, b.title));
}

/** What a folder holds, as on the phone: its subfolders, then its own songs; [inside] is everything in it, subfolders too. */
function folderContents(tracks, path) {
  const prefix = path ? `${path}/` : '';
  const inside = tracks.filter((t) => t.folder === path || t.folder.startsWith(prefix))
    .sort((a, b) => collator.compare(a.folder, b.folder) || a.disc - b.disc || a.number - b.number || collator.compare(a.title, b.title));
  const by = new Map();
  for (const t of inside) {
    if (t.folder === path) continue;
    const key = prefix + t.folder.slice(prefix.length).split('/')[0];
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(t);
  }
  const folders = [...by.entries()].map(([key, list]) => ({ key, title: key.slice(key.lastIndexOf('/') + 1), sub: plural('music_tracks', list.length) }))
    .sort((a, b) => collator.compare(a.title, b.title));
  return { inside, folders, tracks: inside.filter((t) => t.folder === path) };
}

const parentOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

export function MusicPage() {
  const m = useModel();
  const [view, setView] = useState('songs');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(null);
  // The folder shown on the page of the folders, '' for the folder of the account.
  const [path, setPath] = useState('');
  useEffect(() => {
    if (!m.tracks) reloadMusic();
  }, []);
  useBack(() => setOpen(null), open != null);
  // The path itself, not just true: each folder deeper puts its own step back on the back gesture.
  useBack(() => setPath(parentOf(path)), view === 'folders' && !open && !query.trim() && path);
  const waiting = Loading(m);
  if (waiting) return waiting;
  // The audiobooks have a page of their own, away from the music.
  const music = m.tracks.filter((t) => !isBook(t));
  if (!music.length) return EmptyLibrary('library_music', 'music_server_empty', 'music_upload_text');
  const q = fold(query.trim());
  const matches = (t) => fold(`${t.title} ${t.artist} ${t.album} ${t.folder}`).includes(q);
  const chips = html`
    <input class="music-search" type="search" placeholder=${str('music_search_hint')} value=${query} onInput=${(e) => setQuery(e.target.value)} />
    <div class="chips">${VIEWS.map(([key, label]) => html`
      <button key=${key} class=${`chip ${view === key ? 'selected' : ''}`} onClick=${() => { setView(key); setOpen(null); }}>${str(label)}</button>`)}
    </div>`;
  const tracks = q ? music.filter(matches) : music;
  const group = open && groups(music, open.view).find((g) => g.key === open.key);
  const browsing = !group && view === 'folders' && !q;
  const here = browsing && folderContents(music, path);
  const list = group ? group.tracks : browsing ? here.inside : view === 'recent' ? recent(tracks) : tracks;
  const openFolder = (key) => { setPath(key); setQuery(''); };
  return html`
    <div class="music-page">
      ${group ? html`
        <div class="music-head">
          <${IconButton} icon="arrow_back" label=${str('music_back')} onClick=${() => setOpen(null)} />
          <div class="grow"><div class="title-medium">${group.title}</div><div class="body-small faint">${group.sub}</div></div>
        </div>` : html`
        ${chips}
        ${browsing && path && html`
          <div class="music-head">
            <${IconButton} icon="arrow_back" label=${str('music_back')} onClick=${() => setPath(parentOf(path))} />
            <div class="grow"><div class="title-medium">${path.slice(path.lastIndexOf('/') + 1)}</div><div class="body-small faint">${plural('music_tracks', list.length)}</div></div>
          </div>`}`}
      <div class="music-actions">
        <button class="filled-btn" onClick=${() => play(list, 0)}><${Icon} name="play_arrow" />${str('music_play')}</button>
        <button class="tonal-btn" onClick=${() => play(list, 0, true)}><${Icon} name="shuffle" />${str('music_shuffle')}</button>
      </div>
      ${group || view === 'songs' || view === 'recent'
        ? list.map((t, i) => html`<${TrackRow} key=${t.path} track=${t} playing=${current()?.path === t.path} onPlay=${() => play(list, i)} />`)
        : browsing ? html`
          ${here.folders.map((g) => html`
            <button key=${g.key} class="list-item" onClick=${() => setPath(g.key)}>
              <span class="music-cover icon-cover"><${Icon} name="folder" /></span>
              <span class="texts"><span class="body-large">${g.title}</span><span class="supporting">${g.sub}</span></span>
            </button>`)}
          ${here.tracks.map((t, i) => html`<${TrackRow} key=${t.path} track=${t} playing=${current()?.path === t.path} onPlay=${() => play(here.tracks, i)} />`)}`
        : groups(tracks, view).map((g) => html`
          <button key=${g.key} class="list-item" onClick=${() => (view === 'folders' ? openFolder(g.key === '/' ? '' : g.key) : setOpen({ view, key: g.key }))}>
            ${view === 'albums' ? html`<${Cover} track=${g.tracks[0]} />` : html`<span class="music-cover icon-cover"><${Icon} name=${view === 'artists' ? 'person' : 'folder'} /></span>`}
            <span class="texts"><span class="body-large">${g.title}</span><span class="supporting">${g.sub}</span></span>
          </button>`)}
      ${!list.length && html`<div class="body-medium faint" style="padding:24px;text-align:center">${str('music_no_results')}</div>`}
    </div>`;
}

/** The spinner while the songs are read, or the button to read them again; null once they are there. */
function Loading(m) {
  if (m.tracks) return null;
  return html`<div class="lists-center">${m.failed && !m.loading
    ? html`<button class="tonal-btn" onClick=${reloadMusic}>${str('music_retry')}</button>`
    : html`<${Spinner} big />`}</div>`;
}

function EmptyLibrary(icon, title, text) {
  return html`
    <div class="list-empty">
      <span class="list-empty-icon"><${Icon} name=${icon} /></span>
      <div class="title-medium" style="margin-top:16px">${str(title)}</div>
      <div class="body-medium faint" style="margin-top:4px">${str(text)}</div>
    </div>`;
}

/** The page of the audiobooks (music/Music.kt AudiobooksPage): the books, a touch opens the chapters of one. */
export function AudiobooksPage() {
  const m = useModel();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(null);
  useEffect(() => {
    if (!m.tracks) reloadMusic();
  }, []);
  useBack(() => setOpen(null), open != null);
  const waiting = Loading(m);
  if (waiting) return waiting;
  const books = m.tracks.filter(isBook);
  const q = fold(query.trim());
  const shown = q ? books.filter((t) => fold(`${bookTitle(t)} ${t.title} ${t.artist}`).includes(q)) : books;
  return html`
    <div class="music-page">
      ${!open && html`<input class="music-search" type="search" placeholder=${str('books_search_hint')} value=${query} onInput=${(e) => setQuery(e.target.value)} />`}
      <${Books} books=${books} shown=${shown} open=${open} onOpen=${setOpen} onBack=${() => setOpen(null)} />
    </div>`;
}

/** Where the book was left, or how many chapters it has when it was not started yet. */
function bookDetail(key, chapters) {
  const saved = places()[key];
  const index = saved ? chapters.findIndex((t) => t.path === saved.path) : -1;
  return index >= 0 ? str('audiobook_at', index + 1, time(saved.time)) : plural('audiobook_chapters', chapters.length);
}

/** The audiobooks, or the chapters of the one [open] with a button that goes on from where it was left. */
function Books({ books, shown, open, onOpen, onBack }) {
  // Drawn again as the place in the book moves.
  const m = useModel();
  // Where the other devices of the account got to.
  useEffect(() => { pullPlaces(); }, []);
  if (open) {
    const chapters = bookChapters(books, open);
    return html`
      <div class="music-head">
        <${IconButton} icon="arrow_back" label=${str('music_back')} onClick=${onBack} />
        <div class="grow"><div class="title-medium">${chapters[0] ? bookTitle(chapters[0]) : ''}</div><div class="body-small faint">${bookDetail(open, chapters)}</div></div>
      </div>
      ${chapters.length > 0 && html`
        <div class="music-actions">
          <button class="filled-btn" onClick=${() => playBook(open, chapters)}><${Icon} name="play_arrow" />${str(places()[open] ? 'audiobook_resume' : 'audiobook_listen')}</button>
        </div>`}
      ${chapters.map((t, i) => {
        const playing = current()?.path === t.path;
        const saved = places()[open];
        // How far into the chapter that plays, or the one where the book was left.
        const progress = playing ? (m.duration ? m.position / m.duration : 0)
          : saved?.path === t.path && t.duration ? saved.time / (t.duration / 1000) : null;
        return html`<${TrackRow} key=${t.path} track=${t} playing=${playing} progress=${progress}
          done=${listened()[open]?.includes(t.path)} onPlay=${() => playBook(open, chapters, i)} />`;
      })}`;
  }
  const by = new Map();
  for (const t of shown) {
    const key = bookKey(t);
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(t);
  }
  const list = [...by.keys()].map((key) => ({ key, chapters: bookChapters(books, key) }))
    .sort((a, b) => collator.compare(bookTitle(a.chapters[0]), bookTitle(b.chapters[0])));
  const count = new Set(books.map(bookKey)).size;
  // Where the books go, and whether that folder is there: the upload button of the top bar creates it.
  const status = html`
    <div class="body-medium faint" style="padding:8px 16px">
      ${str('audiobooks_help_server')}<br />
      <b>${count ? plural('audiobooks_found', count) : m.booksFolder ? str('audiobooks_found_empty') : str('audiobooks_missing_server')}</b>
      <button class="text-btn" onClick=${reloadMusic} disabled=${m.loading}>${str('audiobooks_check')}</button>
    </div>`;
  if (!list.length) return html`${status}${books.length > 0 && html`<div class="body-medium faint" style="padding:24px;text-align:center">${str('music_no_results')}</div>`}`;
  return html`${status}${list.map(({ key, chapters }) => html`
    <button key=${key} class="list-item" onClick=${() => onOpen(key)}>
      <${Cover} track=${chapters[0]} />
      <span class="texts"><span class="body-large">${bookTitle(chapters[0])}</span><span class="supporting">${bookDetail(key, chapters)}</span></span>
    </button>`)}`;
}

function Cover({ track, big }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [track.path]);
  return failed
    ? html`<span class=${`music-cover icon-cover ${big ? 'big' : ''}`}><${Icon} name="music_note" /></span>`
    : html`<img class=${`music-cover ${big ? 'big' : ''}`} src=${coverUrl(track)} alt="" loading="lazy" onError=${() => setFailed(true)} />`;
}

// A div with the role of a button: the menu at its end is a button of its own.
function TrackRow({ track, playing, onPlay, progress, done }) {
  const [anchor, setAnchor] = useState(null);
  return html`
    <div class=${`list-item clickable ${playing ? 'music-current' : ''}`} role="button" tabindex="0" onClick=${onPlay}
      onKeyDown=${(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPlay())}>
      <${Cover} track=${track} />
      <span class="texts"><span class="body-large">${track.title}</span><span class="supporting">${track.artist || str('music_unknown_artist')}${track.album ? ' · ' + track.album : ''}</span>
        ${progress != null && html`<span class="music-chapter-bar"><span style=${`width:${Math.min(100, progress * 100)}%`}></span></span>`}</span>
      ${done && html`<${Icon} name="check_circle" cls="music-listened" title=${str('audiobook_listened')} />`}
      <span class="supporting faint">${time(track.duration / 1000)}</span>
      <span class="trail" onClick=${(e) => e.stopPropagation()}>
        <${IconButton} icon="more_vert" label=${str('music_more')} onClick=${(e) => setAnchor(e.currentTarget.getBoundingClientRect())} />
      </span>
    </div>
    ${anchor && html`<${Menu} anchor=${anchor} onDismiss=${() => setAnchor(null)} items=${[
      [str('music_play_next'), () => { enqueue(track, true); store.say(str('music_queued_next', track.title)); }],
      [str('music_add_queue'), () => { enqueue(track, false); store.say(str('music_queued', track.title)); }],
    ]} />`}`;
}

/** The songs after the one that plays: a touch plays one, the cross takes it out. */
function QueueDialog({ onDismiss }) {
  const m = useModel();
  const upcoming = m.queue.map((track, index) => ({ track, index })).slice(m.index + 1);
  return html`
    <${Dialog} title=${str('music_queue')} flush onDismiss=${onDismiss} actions=${html`
      <button class="text-btn" onClick=${onDismiss}>${str('music_close')}</button>`}>
      ${upcoming.length ? upcoming.map(({ track, index }) => html`
        <div key=${index + track.path} class="list-item clickable" role="button" tabindex="0" onClick=${() => playAt(index)}
          onKeyDown=${(e) => e.target === e.currentTarget && e.key === 'Enter' && playAt(index)}>
          <${Cover} track=${track} />
          <span class="texts"><span class="body-large">${track.title}</span><span class="supporting">${track.artist || str('music_unknown_artist')}</span></span>
          <span class="trail" onClick=${(e) => e.stopPropagation()}>
            <${IconButton} icon="close" label=${str('music_remove')} onClick=${() => removeAt(index)} />
          </span>
        </div>`)
      : html`<div class="body-large faint" style="padding:24px 16px">${str('music_queue_empty')}</div>`}
    <//>`;
}

/** The song that plays, above the bottom bar; a touch opens the whole player. */
export function PlayerBar() {
  const m = useModel();
  const [full, setFull] = useState(false);
  const track = current();
  if (!track) return null;
  return html`
    <div class="music-bar" onClick=${() => setFull(true)}>
      <div class="music-progress" style=${`width:${m.duration ? (m.position / m.duration) * 100 : 0}%`}></div>
      <${Cover} track=${track} />
      <span class="texts grow"><span class="body-medium">${track.title}</span><span class="body-small faint">${track.artist}</span></span>
      <span onClick=${(e) => e.stopPropagation()} style="display:flex">
        <${IconButton} icon=${m.playing ? 'pause' : 'play_arrow'} label=${str(m.playing ? 'music_pause' : 'music_play')} onClick=${toggle} />
        <${IconButton} icon="skip_next" label=${str('music_next')} onClick=${next} />
      </span>
    </div>
    ${full && html`<${FullPlayer} onClose=${() => setFull(false)} />`}`;
}

function FullPlayer({ onClose }) {
  const m = useModel();
  const track = current();
  const [queueOpen, setQueueOpen] = useState(false);
  useBack(onClose);
  useEffect(() => {
    if (!track) onClose();
  }, [track]);
  if (!track) return null;
  return html`
    <div class="music-full" role="dialog" aria-modal="true" aria-label=${str('music_now_playing')}>
      <div class="music-full-top">
        <${IconButton} icon="expand_more" label=${str('music_close')} onClick=${onClose} />
        <span class="grow label-large" style="text-align:center">${str('music_now_playing')}</span>
        ${m.book && html`<${IconButton} icon="volume_up" label=${str('audiobook_boost_level', m.boost)} cls=${m.boost > 100 ? 'music-on' : ''} onClick=${cycleBoost} />`}
        ${m.book && m.boost > 100 && html`<span class="label-small music-on">${m.boost}%</span>`}
        <${IconButton} icon="queue_music" label=${str('music_queue')} onClick=${() => setQueueOpen(true)} />
        <${IconButton} icon="stop" label=${str('music_stop')} onClick=${stop} />
      </div>
      <${Cover} track=${track} big />
      <div class="music-full-texts"><div class="headline-small">${track.title}</div><div class="body-large faint">${track.artist}${track.album ? ' · ' + track.album : ''}</div></div>
      <input class="music-seek" type="range" min="0" max=${m.duration || 0} step="1" value=${m.position} onInput=${(e) => seek(Number(e.target.value))} aria-label=${str('music_now_playing')} />
      <div class="music-times body-small faint"><span>${time(m.position)}</span><span>${time(m.duration)}</span></div>
      <div class="music-controls">
        ${m.book
          // An audiobook is not mixed nor repeated: its side buttons move five seconds instead.
          ? html`<${IconButton} icon="replay_5" label=${str('music_back5')} onClick=${() => skip(-5)} />`
          : html`<${IconButton} icon="shuffle" label=${str('music_shuffle')} cls=${m.shuffle ? 'music-on' : ''}
          onClick=${() => (m.shuffle ? set({ shuffle: false }) : (set({ queue: [track, ...shuffled(m.queue.filter((t) => t !== track))], index: 0, shuffle: true })))} />`}
        <${IconButton} icon="skip_previous" label=${str('music_previous')} onClick=${previous} />
        <button class="music-play" onClick=${toggle} aria-label=${str(m.playing ? 'music_pause' : 'music_play')}><${Icon} name=${m.playing ? 'pause' : 'play_arrow'} filled /></button>
        <${IconButton} icon="skip_next" label=${str('music_next')} onClick=${next} />
        ${m.book
          ? html`<${IconButton} icon="forward_5" label=${str('music_forward5')} onClick=${() => skip(5)} />`
          : html`<${IconButton} icon="repeat" label=${str('music_repeat')} cls=${m.repeat ? 'music-on' : ''} onClick=${() => set({ repeat: !m.repeat })} />`}
      </div>
      ${queueOpen && html`<${QueueDialog} onDismiss=${() => setQueueOpen(false)} />`}
    </div>`;
}
