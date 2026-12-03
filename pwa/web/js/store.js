// The state of the app and everything that changes it: the view model of the Android app. What
// there runs outside the screens (timers, schedules, automations, alerts, the history of the
// sensors) here runs on the server of the home, which also speaks to SwitchBot, the TVs and the other services.
import { Prefs } from './prefs.js';
import { api, get, post, del, onSessionLost, OfflineError, SessionError } from './net.js';
import { str, plural, lang, clock, setLanguage as applyLanguage } from '/shared/i18n.js';
import { parseVoice, parseExtras, parsePhrase, parseStatus, parseWebSearch } from './voice.js';
import {
  LAYOUT_GRID, REST_ITEMS, FIRST_REST_ITEMS, emptyState, macroKey, remoteKey, placed, placeOf, allRooms, shownRemotes, remoteKind, isLg,
  standardCommands, commandLabel, describe, conditionText, ACTION_POWER, ACTION_REMOTE, ACTION_MACRO,
} from '/shared/model.js';
import { APP_VERSION } from './version.js';
import { defaultOf, TO_DO, SHOPPING } from '/shared/lists.js';
import { createBackup, parseBackup, selectBackup } from '/shared/backup.js';
import { enablePush, disablePush, pushState } from './push.js';

const settings = new Prefs('settings');

const BACKUP_APP = 'hommaterial';
const PIN_KEY = 'monitorPin';
const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
// How often what the server knows is asked again while the app is in sight.
const SYNC_MS = 30_000;
const LG_TYPE = 'LG webOS';

export const DEFAULT_MONITOR = {
  enabled: false,
  pages: null,
  only: {},
  tileSize: 1,
  clock: true,
  keepOn: true,
  fullscreen: true,
  refreshSeconds: 60,
  rest: true,
  restMinutes: 2,
  restItems: [...REST_ITEMS],
  restSensors: null,
  restBrightness: 15,
  night: false,
  nightFrom: 23,
  nightTo: 7,
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function monitorFromJson(o = {}) {
  const d = DEFAULT_MONITOR;
  const strings = (a) => (Array.isArray(a) ? a.map(String) : null);
  const only = {};
  for (const [page, ids] of Object.entries(o.only || {})) only[page] = strings(ids) || [];
  return {
    enabled: !!o.enabled,
    pages: strings(o.pages),
    only,
    tileSize: clamp(o.tileSize ?? d.tileSize, 0, 2),
    clock: o.clock ?? d.clock,
    keepOn: o.keepOn ?? d.keepOn,
    fullscreen: o.fullscreen ?? d.fullscreen,
    refreshSeconds: Math.max(30, o.refreshSeconds ?? d.refreshSeconds),
    rest: o.rest ?? d.rest,
    restMinutes: Math.max(1, o.restMinutes ?? d.restMinutes),
    restItems: strings(o.restItems)
      ? [...strings(o.restItems), ...REST_ITEMS.filter((i) => !(strings(o.restSeen) ?? FIRST_REST_ITEMS).includes(i) && !o.restItems.includes(i))]
      : d.restItems,
    restSensors: strings(o.restSensors),
    restBrightness: clamp(o.restBrightness ?? d.restBrightness, 0, 100),
    night: !!o.night,
    nightFrom: clamp(o.nightFrom ?? d.nightFrom, 0, 23),
    nightTo: clamp(o.nightTo ?? d.nightTo, 0, 23),
  };
}

// ——— What the server sends, and what the app shows of it ———

const EMPTY_DATA = {
  devices: [], states: {}, updatedAt: null, hidden: [], favorites: [], rooms: {}, roomList: [], roomAliases: {}, groups: [], order: {},
  tileSpans: {}, macros: [], shortcuts: null, widget: null, tiles: Array(10).fill(null), timers: {}, schedules: [],
  automations: [], alerts: {}, remotes: [], remoteButtons: {}, hiddenRemotes: [], acSettings: {}, lgTvs: [],
  assistantNotes: [], assistantHouse: '', assistantTaught: [], autoUpdate: true, haptics: true, hapticLevel: 70,
  listViews: { names: {}, merged: [] }, teamReminder: 0,
};

const EMPTY_STATUS = {
  switchBot: false,
  meross: { linked: false, account: '' },
  tuya: { linked: false, account: '' },
  assistant: { configured: false, accountId: '', model: '' },
  calendar: { client: false, linked: false, account: '' },
  notion: { linked: false, workspace: '' },
  webSearch: false,
};

/** The LG TVs among the remotes, next to those of SwitchBot, as the Android app lists them. */
const lgRemote = (tv) => ({ id: tv.id, name: tv.name, type: LG_TYPE });

/** The state of the app for what the server sent: [data] in the format of the Android app. */
function fromServer(data, status) {
  // The Notion lists and notes chosen are kept in the browser: applySnapshot takes the server's into it.
  // So is the favorite team, the same on every device.
  const { notionLists, notionNotes, team, weather, ...rest } = data;
  return {
    ...rest,
    switchBotRemotes: rest.remotes,
    remotes: [...data.remotes, ...data.lgTvs.map(lgRemote)],
    switchBot: status.switchBot,
    meross: { ...EMPTY_STATUS.meross, ...status.meross },
    tuya: { ...EMPTY_STATUS.tuya, ...status.tuya },
    calendar: { ...EMPTY_STATUS.calendar, ...status.calendar },
    notion: { ...EMPTY_STATUS.notion, ...status.notion },
    webSearch: status.webSearch === true,
    assistant: {
      ...status.assistant,
      notes: data.assistantNotes,
      house: data.assistantHouse,
      taught: data.assistantTaught,
    },
  };
}

function initialState() {
  return {
    // The account on the server: null until the session is checked, then a name or false.
    account: null,
    serverVersion: null,
    invite: false,
    onboarded: settings.get('onboarded', false),
    ...fromServer(EMPTY_DATA, EMPTY_STATUS),
    busy: [],
    showHidden: false,
    layout: settings.get('layout', LAYOUT_GRID),
    theme: settings.get('theme', 0),
    look: settings.get('look', 0),
    accent: settings.get('accent', 'auto'),
    language: settings.get('language', 'auto'),
    monitor: monitorFromJson(settings.get('monitor', {})),
    pin: settings.has(PIN_KEY),
    askBackupRestore: false,
    refreshing: false,
    voice: null,
    correcting: false,
    // What was last asked of the assistant and the answer, shown full screen until closed:
    // { id, from: 'ai', said, reply, waiting, actions to confirm }.
    reply: null,
    // Whether those answers are read aloud at once: this browser only.
    readAloud: settings.get('readAloud', false),
    // The calendars chosen in this browser, by id; null until the user chooses, showing those Google shows.
    calendarShown: settings.get('calendarShown', null),
    notionLists: settings.get('notionLists', []),
    notionNotes: settings.get('notionNotes', []),
    calendarDefault: settings.get('calendarDefault', null),
    calendarHome: settings.get('calendarHome', true),
    // The favorite team, what was last read of it and whether that failed.
    team: settings.get('team', null),
    // The weather at the top of the home: the place chosen, null for none, and what was read of it.
    weather: settings.get('weather', null),
    weatherInfo: null,
    weatherFailed: false,
    teamInfo: null,
    teamFailed: false,
    update: null,
    updatePrompt: false,
    push: pushState(),
    synced: false,
  };
}

applyLanguage(settings.get('language', 'auto'));
let state = initialState();
const listeners = new Set();
const messageListeners = new Set();

export const getState = () => state;

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function update(change) {
  state = { ...state, ...(typeof change === 'function' ? change(state) : change) };
  for (const listener of listeners) listener(state);
}

/** The short sentences the app says at the bottom of the screen. */
export function onMessage(listener) {
  messageListeners.add(listener);
  return () => messageListeners.delete(listener);
}

export function say(text) {
  for (const listener of messageListeners) listener(text);
}

const without = (list, item) => list.filter((it) => it !== item);
const withItem = (list, item) => (list.includes(item) ? list : [...list, item]);

// ——— The copy kept in the browser, by account, to open at once and without a network ———

let cache = null;
let revision = null;

function useAccount(username) {
  cache = new Prefs(`cache.${username.toLowerCase()}`);
  const saved = cache.get('snapshot', null);
  revision = null;
  if (saved?.data) update(fromServer({ ...EMPTY_DATA, ...saved.data, favorites: ownFavorites(saved.data.favorites) }, { ...EMPTY_STATUS, ...saved.status }));
}

/**
 * The favorites of this browser: each device keeps its own, so they are never sent to the server.
 * The first time they are those the account had, so that nothing is lost on the way.
 */
function ownFavorites(fromAccount) {
  if (!cache) return [];
  if (!cache.has('favorites')) cache.set('favorites', Array.isArray(fromAccount) ? fromAccount : []);
  return cache.get('favorites', []);
}

// Values written by the app and not yet confirmed by the server keep what the user just chose.
const pendingValues = new Map();

function applySnapshot(answer) {
  revision = answer.revision;
  const data = { ...EMPTY_DATA, ...answer.data };
  for (const [key, value] of pendingValues) data[key] = value;
  data.favorites = ownFavorites(answer.data?.favorites);
  const next = fromServer(data, { ...EMPTY_STATUS, ...answer.status });
  // Devices with a command in flight keep their optimistic state.
  const states = { ...next.states };
  for (const id of state.busy) if (state.states[id]) states[id] = state.states[id];
  // The lists and notes of Notion chosen travel with the account; the first device to sync gives its own.
  const notion = {};
  for (const key of ['notionLists', 'notionNotes']) {
    if (Array.isArray(answer.data?.[key]) && !pendingValues.has(key)) {
      settings.set(key, answer.data[key]);
      notion[key] = answer.data[key];
    } else if (answer.data && answer.data[key] == null && state[key].length) {
      post('/api/data', { values: { [key]: state[key] } }).catch(() => {});
    }
  }
  // The favorite team too: null on the server until a device chooses, false for none.
  const serverTeam = answer.data?.team;
  if (serverTeam != null && !pendingValues.has('team')) {
    const team = serverTeam || null;
    settings.set('team', team);
    notion.team = team;
    if (team?.id !== state.team?.id) Object.assign(notion, { teamInfo: null, teamFailed: false });
  } else if (answer.data && serverTeam == null && state.team) {
    post('/api/data', { values: { team: state.team } }).catch(() => {});
  }
  // The place of the weather the same way.
  const place = answer.data?.weather;
  if (place != null && !pendingValues.has('weather')) {
    const weather = place || null;
    settings.set('weather', weather);
    notion.weather = weather;
    if (weather?.lat !== state.weather?.lat || weather?.lon !== state.weather?.lon) Object.assign(notion, { weatherInfo: null, weatherFailed: false });
  } else if (answer.data && place == null && state.weather) {
    post('/api/data', { values: { weather: state.weather } }).catch(() => {});
  }
  const teamChanged = 'teamInfo' in notion && notion.team;
  const weatherChanged = 'weatherInfo' in notion && notion.weather;
  update({ ...next, ...notion, states, synced: true });
  if (teamChanged) loadTeam();
  if (weatherChanged) loadWeather();
  cache?.set('snapshot', { data: answer.data, status: answer.status });
}

let syncing = null;

/** Asks the server what changed since the last time; [force] asks for everything. */
export function sync(force = false) {
  if (!state.account) return Promise.resolve();
  if (syncing && !force) return syncing;
  const since = force || revision == null ? '' : `?since=${revision}`;
  const run = get(`/api/state${since}`).then((answer) => {
    if (!answer.unchanged) applySnapshot(answer);
  }).catch(() => {
    // Without the server the app shows what it saw last.
  }).finally(() => {
    if (syncing === run) syncing = null;
  });
  syncing = run;
  return run;
}

let writing = Promise.resolve();

/** Writes choices of the user on the server, showing them at once. */
function put(values) {
  for (const [key, value] of Object.entries(values)) pendingValues.set(key, value);
  update(values);
  writing = writing.then(async () => {
    try {
      await post('/api/data', { values });
    } catch (e) {
      if (!(e instanceof SessionError)) say(e instanceof OfflineError ? str('srv_not_saved') : e.message);
    } finally {
      for (const [key, value] of Object.entries(values)) if (pendingValues.get(key) === value) pendingValues.delete(key);
    }
  });
  return writing.then(() => sync());
}

// ——— Failures ———

/** Runs [block], turning failures into a message, unless [quiet]. */
async function guarded(block, quiet = false) {
  try {
    await block();
    return true;
  } catch (e) {
    if (e instanceof SessionError) return false;
    else if (!quiet) say(e instanceof OfflineError ? e.message || str('no_connection') : e.message || str('something_wrong'));
    return false;
  }
}

// ——— The account on the server ———

/** Looks at the session with the server: who is signed in, if anybody. */
export async function checkSession() {
  try {
    const answer = await get('/api/session');
    update({ serverVersion: answer.version, invite: answer.invite === true });
    if (answer.loggedIn) {
      if (state.account !== answer.username) useAccount(answer.username);
      update({ account: answer.username });
      sendLanguage();
      await sync(true);
    } else {
      update({ account: false });
    }
  } catch {
    // Offline: the last account opens with what the browser kept.
    const last = settings.get('lastAccount', null);
    if (last && state.account == null) {
      useAccount(last);
      update({ account: last });
    } else if (state.account == null) update({ account: false });
  }
}

onSessionLost(() => {
  if (state.account) update({ account: false });
});

/** Signs in to the server, or creates the account when [register]. Returns an error message or null. */
export async function signIn(username, password, register = false, invite = '') {
  try {
    const answer = await post(register ? '/api/register' : '/api/login', { username, password, invite });
    settings.set('lastAccount', answer.username);
    useAccount(answer.username);
    update({ account: answer.username });
    sendLanguage();
    await sync(true);
    refresh();
    return null;
  } catch (e) {
    return e.message || str('something_wrong');
  }
}

/** Leaves the account on this device: it stops getting its notifications first. */
export async function signOut() {
  await disablePush().catch(() => {});
  await post('/api/logout').catch(() => {});
  settings.remove('lastAccount');
  location.reload();
}

export async function changePassword(current, password) {
  try {
    await post('/api/account/password', { current, password });
    say(str('srv_password_changed'));
    return null;
  } catch (e) {
    return e.message;
  }
}

export async function deleteAccount(password) {
  try {
    await disablePush().catch(() => {});
    await post('/api/account/delete', { password });
    cache?.clear();
    settings.remove('lastAccount');
    location.reload();
    return null;
  } catch (e) {
    return e.message;
  }
}

/** Tells the server the language of the app, which its notifications speak. */
function sendLanguage() {
  post('/api/language', { language: lang() }).catch(() => {});
}

// ——— Notifications, sent by the server ———

export const notificationsSupported = () => pushState().supported;
export const notificationsEnabled = () => state.push.enabled;

/** Asks for the permission to notify, where the browser still has to ask, and tells the server where to send them. */
export async function askNotifications() {
  if (state.push.enabled) return;
  const error = await enablePush();
  update({ push: pushState() });
  if (error) say(error);
}

export async function stopNotifications() {
  await disablePush().catch(() => {});
  update({ push: pushState() });
}

export async function testNotification() {
  await guarded(() => post('/api/push/test'));
}

// ——— First run ———

export function acceptOnboarding() {
  settings.set('onboarded', true);
  update({ onboarded: true });
}

// ——— Devices and their states ———

let refreshing = null;

export function refresh() {
  if (!state.account || refreshing) return;
  // The remotes change rarely and have no state: they are fetched on the side, without a word.
  if (state.switchBot) guarded(() => post('/api/switchbot/remotes'), true).then(() => sync());
  update({ refreshing: true });
  refreshing = guarded(async () => {
    await post('/api/devices/refresh', { showHidden: state.showHidden });
    await sync();
  }).finally(() => {
    refreshing = null;
    update({ refreshing: false });
  });
}

/**
 * Fetches the states alone and says nothing when it cannot: for a screen that stays open and
 * asks again shortly. The list of devices rarely changes and waits for a real [refresh].
 */
export function poll() {
  if (!state.account || refreshing) return;
  if (!state.devices.length) return refresh();
  refreshing = guarded(async () => {
    await post('/api/devices/poll', {});
    await sync();
  }, true).finally(() => {
    refreshing = null;
  });
}

/** Applies [optimistic] right away and rolls it back if the device refuses the command. */
async function command(device, optimistic, body) {
  const id = device.applianceId;
  const before = state.states[id];
  update((s) => ({ states: { ...s.states, [id]: optimistic(before ?? emptyState()) }, busy: withItem(s.busy, id) }));
  const ok = await guarded(() => post('/api/devices/control', { applianceId: id, ...body }));
  update((s) => {
    let states = s.states;
    if (!ok) {
      states = { ...states };
      if (before) states[id] = before;
      else delete states[id];
    }
    return { states, busy: without(s.busy, id) };
  });
  sync();
  return ok;
}

export function setPower(device, on) {
  // A device switched off by hand no longer needs its timer: the server drops it.
  if (!on && device.applianceId in state.timers) {
    const timers = { ...state.timers };
    delete timers[device.applianceId];
    update({ timers });
  }
  return command(device, (st) => ({ ...st, power: on }), { action: 'power', on });
}

/** Sets a color or a shade of white, by its name in shared/model.js. Lamps switch on when asked for one. */
export function setColor(device, choice) {
  return command(device, (st) => ({ ...st, colorName: choice.alexaName, power: true }),
    { action: 'color', color: choice.alexaName, white: choice.white });
}

export function setBrightness(device, percent) {
  return command(device, (st) => ({ ...st, brightness: percent }), { action: 'brightness', brightness: percent });
}

/** Switches every device of a room or group that is not already in the requested state. */
export function setRoomPower(devices, on) {
  devices
    .filter((d) => d.hasPower && !state.busy.includes(d.applianceId) && state.states[d.applianceId]?.power !== on)
    .forEach((d) => setPower(d, on));
}

/** Switches a group off if any of its devices is on, on otherwise. */
export function toggleGroup(group) {
  const devices = state.devices.filter((d) => d.hasPower && group.devices.includes(d.applianceId) && !state.hidden.includes(d.applianceId));
  setRoomPower(devices, !devices.some((d) => state.states[d.applianceId]?.power === true));
}

export function setHidden(device, hidden) {
  put({ hidden: hidden ? withItem(state.hidden, device.applianceId) : without(state.hidden, device.applianceId) });
}

export function setTileSpan(key, columns) {
  put({ tileSpans: { ...state.tileSpans, [key]: columns === 2 ? 2 : 1 } });
}

/** Adds to the favorites, or takes away, a device by its applianceId, or a remote or custom device by its key. */
export function setFavorite(key, favorite) {
  const favorites = favorite ? withItem(state.favorites, key) : without(state.favorites, key);
  cache?.set('favorites', favorites);
  update({ favorites });
}

export function toggleShowHidden() {
  update({ showHidden: !state.showHidden });
  if (state.showHidden) refresh();
}

// ——— Timers, schedules, automations, alerts: the server carries them out ———

/** Switches [device] off in [minutes] minutes. */
export async function setTimer(device, minutes) {
  update({ timers: { ...state.timers, [device.applianceId]: Date.now() + minutes * 60_000 } });
  await guarded(() => post('/api/timers', { applianceId: device.applianceId, minutes }));
  sync();
}

export async function cancelTimer(applianceId) {
  if (!(applianceId in state.timers)) return;
  const timers = { ...state.timers };
  delete timers[applianceId];
  update({ timers });
  await guarded(() => del(`/api/timers/${encodeURIComponent(applianceId)}`));
  sync();
}

/** Sets [action] to be carried out [at] a moment, and again on each of the [days] if there are any. */
export async function addSchedule(action, label, at, days) {
  await guarded(() => post('/api/schedules', { action, label, at, days }));
  sync();
}

/** Sets [action] to happen once, in [minutes] minutes: the timer of what is not a device. */
export const addTimer = (action, label, minutes) => addSchedule(action, label, Date.now() + minutes * 60_000, []);

/** Switches a repeating schedule off, or on again from its next time. */
export async function setScheduleEnabled(schedule, enabled) {
  update({ schedules: state.schedules.map((it) => (it.id === schedule.id ? { ...it, enabled } : it)) });
  await guarded(() => post(`/api/schedules/${schedule.id}/enabled`, { enabled }));
  sync();
}

export async function deleteSchedule(id) {
  update({ schedules: state.schedules.filter((it) => it.id !== id) });
  await guarded(() => del(`/api/schedules/${id}`));
  sync();
}

/** Creates an automation: [action] when [device] gets to what [trigger] and [threshold] say. */
export async function addAutomation(device, trigger, threshold, action, title, label) {
  await guarded(() => post('/api/automations', { device: device.applianceId, trigger, threshold, action, title, label }));
  sync();
}

export async function setAutomationEnabled(automation, enabled) {
  update({ automations: state.automations.map((a) => (a.id === automation.id ? { ...a, enabled } : a)) });
  await guarded(() => post(`/api/automations/${automation.id}/enabled`, { enabled }));
  sync();
}

export async function deleteAutomation(id) {
  update({ automations: state.automations.filter((a) => a.id !== id) });
  await guarded(() => del(`/api/automations/${id}`));
  sync();
}

/** Sets the temperatures a sensor notifies about: {above, below}, each null for none. */
export async function setAlert(applianceId, alert) {
  const alerts = { ...state.alerts };
  if (alert.above == null && alert.below == null) delete alerts[applianceId];
  else alerts[applianceId] = alert;
  update({ alerts });
  await guarded(() => post(`/api/alerts/${encodeURIComponent(applianceId)}`, alert));
  sync();
}

export const clearAlert = (applianceId) => setAlert(applianceId, { above: null, below: null });

// ——— History ———

/** The readings of the last week of a sensor: {at, temperature, humidity}. */
export async function readings(applianceId) {
  try {
    return (await get(`/api/history/${encodeURIComponent(applianceId)}`)).readings;
  } catch {
    return [];
  }
}

export async function clearHistory() {
  if (await guarded(() => del('/api/history'))) say(str('history_cleared'));
}

// ——— The lists: those of Notion chosen, asked every time ———

/** Runs [block] for the lists screen, telling a failure as the rest of the app does; null when it failed. */
async function onList(block) {
  let result = null;
  const ok = await guarded(async () => {
    result = await block();
  });
  return ok ? result ?? true : null;
}

/** The lists of Notion chosen in the settings. */
export async function allLists() {
  if (!state.notion.linked) return [];
  return state.notionLists.map((it) => ({ id: `${NOTION_LIST}${it.kind}:${it.id}`, name: it.name, type: LIST_NOTION, active: null }));
}

// ——— Notion: to-do lists and notes, through the home server (server/src/notion.ts) ———

export const NOTION_LIST = 'notion:';
export const LIST_NOTION = 'NOTION';

/** The path of a list of Notion on the server. */
function notionPath(listId) {
  const rest = listId.slice(NOTION_LIST.length);
  return `/api/notion/lists/${rest.slice(0, rest.indexOf(':'))}/${encodeURIComponent(rest.slice(rest.indexOf(':') + 1))}`;
}

/** Tries the secret of the integration and keeps it on the server if Notion takes it; the error to show otherwise. */
export async function connectNotion(token) {
  try {
    await post('/api/notion/connect', { token });
  } catch (e) {
    return e instanceof OfflineError ? e.message || str('no_connection') : e.message || str('something_wrong');
  }
  await sync(true);
  say(str('notion_linked_ok'));
  return null;
}

export async function disconnectNotion() {
  await guarded(() => post('/api/notion/disconnect', {}));
  setNotionLists([]);
  setNotionNotes([]);
  await sync(true);
}

export const notionSources = () => onList(async () => (await get('/api/notion/sources')).sources);

export function setNotionLists(sources) {
  settings.set('notionLists', sources);
  put({ notionLists: sources });
}

/** Renames or joins lists in the app; the server gives it to the other devices (shared/lists.js). */
export const setListViews = (views) => put({ listViews: views });

export function setNotionNotes(sources) {
  settings.set('notionNotes', sources);
  put({ notionNotes: sources });
}

export const notionNotes = () => onList(async () => {
  if (!state.notionNotes.length) return [];
  const query = encodeURIComponent(state.notionNotes.map((it) => `${it.kind}:${it.id}`).join(','));
  return (await get(`/api/notion/notes?sources=${query}`)).notes;
});

export const notionNote = (id) => onList(async () => (await get(`/api/notion/notes/${encodeURIComponent(id)}`)).blocks);

// A note of Notion changes at once, as its lists (data/Notion.kt).

/** Changes the text of a block, or deletes it when the text is left empty. */
export async function editNoteBlock(block, text) {
  const path = `/api/notion/blocks/${encodeURIComponent(block.id)}`;
  return (await onList(() => (text.trim() ? api('PUT', path, { type: block.type, text }) : del(path)))) != null;
}

export async function tickNoteBlock(block, checked) {
  navigator.vibrate?.(12);
  return (await onList(() => api('PUT', `/api/notion/blocks/${encodeURIComponent(block.id)}`, { type: block.type, checked }))) != null;
}

export async function addToNote(id, text) {
  navigator.vibrate?.(12);
  return (await onList(() => post(`/api/notion/notes/${encodeURIComponent(id)}/blocks`, { text }))) != null;
}

export const listItems = (listId) => onList(async () => (await get(`${notionPath(listId)}/items`)).items);

export async function addListItem(listId, name) {
  navigator.vibrate?.(12);
  return (await onList(() => post(`${notionPath(listId)}/items`, { name }))) != null;
}

export const setListItemDone = async (listId, item, completed) =>
  (await onList(() => api('PUT', `${notionPath(listId)}/items/${encodeURIComponent(item.id)}`, { completed }))) != null;

export const renameListItem = async (listId, item, name) =>
  (await onList(() => api('PUT', `${notionPath(listId)}/items/${encodeURIComponent(item.id)}`, { name }))) != null;

export const deleteListItem = async (listId, item) =>
  (await onList(() => del(`${notionPath(listId)}/items/${encodeURIComponent(item.id)}`))) != null;

// ——— Rooms and groups ———

const omit = (map, key) => {
  const copy = { ...map };
  delete copy[key];
  return copy;
};

/** Moves a device to [room]: a name, an empty text for no room, or null to follow its service again. */
export function setRoom(device, room) {
  put({ rooms: room == null ? omit(state.rooms, device.applianceId) : { ...state.rooms, [device.applianceId]: room } });
}

/**
 * Creates the room [name] or edits the room [old]: gives it the name [name] and puts in it
 * exactly the devices in [members]. Those taken out go back to the room their service gives them.
 */
export function saveRoom(old, name, members, aliases = null) {
  const rooms = { ...state.rooms };
  // The other names go with the room, renamed or not.
  const seen = new Set([name.toLowerCase()]);
  const names = (aliases ?? state.roomAliases?.[old] ?? []).map((it) => it.trim())
    .filter((it) => it && !seen.has(it.toLowerCase()) && seen.add(it.toLowerCase()));
  const roomAliases = omit(state.roomAliases ?? {}, old ?? '');
  if (names.length) roomAliases[name] = names;
  for (const device of state.devices) {
    const id = device.applianceId;
    const wasIn = old != null && (id in rooms ? rooms[id] : device.room) === old;
    if (members.includes(id) && device.room === name) delete rooms[id];
    else if (members.includes(id)) rooms[id] = name;
    // Out of the room of its service a device can only go to no room at all.
    else if (wasIn && device.room === old) rooms[id] = '';
    else if (wasIn) delete rooms[id];
  }
  // Remotes and custom devices have no room of their own to go back to.
  for (const key of [...state.macros.map((m) => macroKey(m.id)), ...state.remotes.map((r) => remoteKey(r.id))]) {
    if (members.includes(key)) rooms[key] = name;
    else if (old != null && rooms[key] === old) delete rooms[key];
  }
  const roomList = [...new Set([...state.roomList.map((r) => (r === old ? name : r)), name])];
  put({ rooms, roomList, roomAliases });
}

/** Puts a remote or a custom device, by its key, in [room]; null or an empty text takes it out. */
export function setPlace(key, room) {
  put({ rooms: room ? { ...state.rooms, [key]: room } : omit(state.rooms, key) });
}

/** Removes a room created in the app; its devices go back to the room of their service. */
export function deleteRoom(room) {
  put({
    rooms: Object.fromEntries(Object.entries(state.rooms).filter(([, v]) => v !== room)),
    roomList: without(state.roomList, room),
    roomAliases: omit(state.roomAliases ?? {}, room),
  });
}

export const resetRooms = () => put({ rooms: {}, roomList: [], roomAliases: {} });

/** Creates a group, when [id] is null, or changes its name and devices. */
export function saveGroup(id, name, members) {
  const group = { id: id ?? crypto.randomUUID(), name, devices: members };
  put({ groups: id == null ? [...state.groups, group] : state.groups.map((g) => (g.id === id ? group : g)) });
}

export const deleteGroup = (id) => put({ groups: state.groups.filter((g) => g.id !== id) });

export const setOrder = (order) => put({ order });

// ——— Custom devices ———

/** Creates a custom device, when its id is empty, or replaces the one with the same id. */
export function saveMacro(macro) {
  put({ macros: macro.id ? state.macros.map((m) => (m.id === macro.id ? macro : m)) : [...state.macros, { ...macro, id: crypto.randomUUID() }] });
}

export function deleteMacro(id) {
  put({ rooms: omit(state.rooms, macroKey(id)), macros: state.macros.filter((m) => m.id !== id) });
}

/** Runs a custom device on the server, and says how it went. */
export async function runMacro(macro) {
  if (state.busy.includes(macro.id)) return;
  update((s) => ({ busy: withItem(s.busy, macro.id) }));
  let outcome = null;
  await guarded(async () => {
    outcome = await post(`/api/macros/${macro.id}/run`);
  });
  if (outcome) say(outcome.message);
  update((s) => ({ busy: without(s.busy, macro.id) }));
  sync();
}

// ——— Voice ———

const voiceDevices = () => placed(state).filter((d) => !state.hidden.includes(d.applianceId));

/** The names the chat with the assistant completes while they are typed, with the to-do [lists] (HomeViewModel.kt). */
export function completionWords(lists) {
  const devices = voiceDevices();
  return {
    power: [...devices.filter((d) => d.hasPower).map((d) => d.name), ...state.groups.map((g) => g.name),
      ...shownRemotes(state).filter((r) => remoteKind(r) !== 'CUSTOM').map((r) => r.name)],
    run: state.macros.map((m) => m.name),
    rooms: [...new Set(devices.map((d) => d.room).filter(Boolean))],
    lists,
    phrases: state.macros.flatMap((m) => m.phrases ?? []),
    verbs: str('assistant_verbs').split('|'),
  };
}

/** Says whether a device is on, or what is on in a room or at home, when [heard] asks it; false when it does not. */
function tellState(heard) {
  const query = parseStatus(heard, voiceDevices(), state.roomAliases);
  if (!query) return false;
  const on = query.devices.filter((d) => state.states[d.applianceId]?.power === true);
  const names = on.map((d) => d.name).join(', ');
  if (query.single) {
    const device = query.devices[0];
    const st = state.states[device.applianceId];
    if (!st || st.reachable === false || st.power == null) say(str('voice_state_unknown', device.name));
    else say(str(st.power ? 'voice_state_on' : 'voice_state_off', device.name, query.ending));
  } else if (query.room == null) say(on.length ? str('voice_state_home', names) : str('voice_state_home_none'));
  else say(on.length ? str('voice_state_room', query.room, names) : str('voice_state_room_none', query.room));
  return true;
}

/** Does what was [heard] when it is understood without doubt; false when it is not. */
function act(heard) {
  const result = parseVoice(heard, voiceDevices(), state.roomAliases);
  if (result.type === 'run') {
    runVoice(result.command, result.more);
    return true;
  }
  // What is not a device is tried when no device was clearly meant.
  // A remote learnt key by key has no power key to be told about.
  const remotes = shownRemotes(state).filter((r) => remoteKind(r) !== 'CUSTOM');
  const extra = parseExtras(heard, state.macros.map((m) => [m.id, m.name]), remotes.map((r) => [r.id, r.name]),
    state.groups.map((g) => [g.id, g.name]));
  if (extra?.type === 'run') {
    const macro = state.macros.find((m) => m.id === extra.macroId);
    say(str('schedule_run', macro.name));
    runMacro(macro);
    return true;
  }
  if (extra?.type === 'remote') {
    const remote = remotes.find((r) => r.id === extra.remoteId);
    say(str(extra.on ? 'voice_on' : 'voice_off', remote.name));
    sendRemote(remote, extra.on ? 'turnOn' : 'turnOff');
    return true;
  }
  if (extra?.type === 'group') {
    const group = state.groups.find((g) => g.id === extra.groupId);
    say(str(extra.on ? 'voice_on' : 'voice_off', group.name));
    setRoomPower(state.devices.filter((d) => group.devices.includes(d.applianceId) && !state.hidden.includes(d.applianceId)), extra.on);
    return true;
  }
  return false;
}

/** Tells what was understood only in part, or not at all. */
function answer(result) {
  if (result.type === 'ask') update({ voice: result });
  else if (result.type !== 'run') say(result.heard.trim() ? str('voice_not_understood', result.heard) : str('voice_nothing_heard'));
}

// ——— The calendar: Google Calendar through the home server (server/src/calendar.ts) ———

export const calendars = () => onList(async () => (await get('/api/calendar/calendars')).calendars);

export const calendarEvents = (ids, from, to) => onList(async () => {
  const query = new URLSearchParams({ calendars: ids.join(','), from, to });
  return (await get(`/api/calendar/events?${query}`)).events;
});

/** Creates an event in [calendar], when [event] is null, or changes it, moving it there if it was elsewhere. */
export async function saveEvent(event, calendar, input) {
  const done = await onList(() => (event
    ? api('PUT', `/api/calendar/events/${encodeURIComponent(event.calendar)}/${encodeURIComponent(event.id)}`,
      { event: input, moveTo: calendar !== event.calendar ? calendar : undefined })
    : post('/api/calendar/events', { calendar, event: input })));
  if (done) say(str('calendar_saved'));
  return done != null;
}

export async function deleteEvent(event) {
  const done = await onList(() => del(`/api/calendar/events/${encodeURIComponent(event.calendar)}/${encodeURIComponent(event.id)}`));
  if (done) say(str('calendar_deleted'));
  return done != null;
}

export function setCalendarShown(ids) {
  settings.set('calendarShown', ids);
  update({ calendarShown: ids });
}

export function setCalendarDefault(id) {
  settings.set('calendarDefault', id);
  update({ calendarDefault: id });
}

// ——— The favorite team, read by the server from ESPN (shared/football.js) ———

/** Chooses the favorite team, or none; what was read of the previous one goes. */
export function setTeam(team) {
  settings.set('team', team);
  // On the server "none" is false; here it is null.
  put({ team: team ?? false });
  update({ team, teamInfo: null, teamFailed: false });
  if (team) loadTeam();
}

/** How many minutes before every match of the team the server sends a reminder; 0 for none. */
export const setTeamReminder = (minutes) => put({ teamReminder: minutes });

/** A calendar file with the match, for the calendar of the device to add it. */
export function matchCalendarFile(match) {
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const escape = (text) => String(text).replace(/[\\;,]/g, (c) => `\\${c}`);
  const start = Date.parse(match.date);
  const day = (ms) => stamp(ms).slice(0, 8);
  const when = match.timeValid
    ? [`DTSTART:${stamp(start)}`, `DTEND:${stamp(start + 2 * 3_600_000)}`]
    : [`DTSTART;VALUE=DATE:${day(start)}`, `DTEND;VALUE=DATE:${day(start + 86_400_000)}`];
  const text = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Hommaterial//IT', 'BEGIN:VEVENT',
    `UID:match-${match.id}@hommaterial`, `DTSTAMP:${stamp(Date.now())}`, ...when,
    `SUMMARY:${escape(`${match.home.name} – ${match.away.name}`)}`,
    `DESCRIPTION:${escape(match.competition)}`,
    match.venue && `LOCATION:${escape(match.venue)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }));
  link.download = `${match.home.name}-${match.away.name}.ics`.replace(/[^\w.-]+/g, '_');
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

// ——— The weather at the top of the home: Open-Meteo, which asks for no key ———

/** Chooses the place of the weather, or none to hide it. */
export function setWeather(place) {
  settings.set('weather', place);
  // On the server "none" is false; here it is null.
  put({ weather: place ?? false });
  update({ weather: place, weatherInfo: null, weatherFailed: false });
  if (place) loadWeather();
}

let weatherLoading = false;

/** Reads the weather again, unless read less than fifteen minutes ago or [force]. */
export async function loadWeather(force = false) {
  const place = state.weather;
  if (!place || weatherLoading || (!force && state.weatherInfo && Date.now() - state.weatherInfo.readAt < 15 * 60_000)) return;
  weatherLoading = true;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}`
      + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m'
      + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=5';
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    const json = await response.json();
    if (state.weather?.lat !== place.lat) return;
    const d = json.daily ?? {};
    update({
      weatherInfo: {
        readAt: Date.now(),
        temperature: json.current.temperature_2m,
        feels: json.current.apparent_temperature,
        humidity: json.current.relative_humidity_2m,
        wind: json.current.wind_speed_10m,
        code: json.current.weather_code,
        day: json.current.is_day === 1,
        days: (d.time ?? []).map((date, i) => ({
          date, code: d.weather_code[i], max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], rain: d.precipitation_probability_max?.[i] ?? null,
        })),
      },
      weatherFailed: false,
    });
  } catch {
    if (state.weather?.lat === place.lat) update({ weatherFailed: true });
  } finally {
    weatherLoading = false;
  }
}

/** The towns called like [query], to choose the place of the weather; null when they cannot be read. */
export async function searchPlaces(query) {
  try {
    const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=8&language=${lang()}&format=json`);
    if (!response.ok) return null;
    return ((await response.json()).results ?? []).map((r) => ({
      name: r.name, detail: [r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude,
    }));
  } catch {
    return null;
  }
}

let teamLoading = false;

/** Reads the table and the matches of the team again, unless read less than five minutes ago or [force]. */
export async function loadTeam(force = false) {
  const team = state.team;
  if (!team || teamLoading || (!force && state.teamInfo && Date.now() - state.teamInfo.readAt < 5 * 60_000)) return;
  teamLoading = true;
  try {
    const info = await get(`/api/football/team/${team.league}/${team.id}`);
    if (state.team?.id === team.id) update({ teamInfo: { ...info, readAt: Date.now() }, teamFailed: false });
  } catch {
    if (state.team?.id === team.id) update({ teamFailed: true });
  } finally {
    teamLoading = false;
  }
}

/** The teams that can be chosen, by league; null when they cannot be read. */
export async function footballTeams() {
  try {
    return (await get('/api/football/teams')).leagues;
  } catch {
    return null;
  }
}

export function setCalendarHome(on) {
  settings.set('calendarHome', on);
  update({ calendarHome: on });
}

/** Keeps on the home server the keys of the OAuth client made in Google Cloud. */
export async function setGoogleClient(clientId, clientSecret) {
  const done = await guarded(() => post('/api/calendar/client', { clientId, clientSecret }));
  await sync(true);
  return done;
}

export const googleAuthUrl = () => onList(async () => (await get('/api/calendar/auth')).url);

/** Finishes the sign-in with the address the browser ended on. */
export async function linkGoogle(url) {
  const done = await guarded(() => post('/api/calendar/link', { url }));
  await sync(true);
  if (done) say(str('calendar_linked_ok'));
  return done;
}

export async function unlinkGoogle() {
  await guarded(() => post('/api/calendar/unlink', {}));
  await sync(true);
}

/**
 * Acts on what the speech recognizer [heard], its guesses best first. A voice phrase of a custom
 * device runs it; a device, group, custom device or remote of the app named without doubt is
 * switched here. Anything else goes to the assistant, when there is one, which acts on it or answers.
 */
export async function onSpeech(heard) {
  const phrase = parsePhrase(heard, state.macros.map((m) => [m.id, m.phrases ?? []]));
  if (phrase) {
    const macro = state.macros.find((m) => m.id === phrase);
    say(str('schedule_run', macro.name));
    return runMacro(macro);
  }
  const said = heard.find((it) => it.trim());
  if (!said) return answer({ type: 'unknown', heard: '' });
  const query = parseWebSearch(heard);
  if (query) return webSearch(query);
  // What the app knows without doubt is done here, without asking the assistant.
  // A question first: "is the lamp on?" holds "on" and must not switch it.
  if (tellState(heard)) return;
  if (act(heard)) return;
  if (state.assistant.configured) {
    if (heard.some((it) => BRIEF_SAID.test(it))) return askBrief();
    const others = heard.filter((it) => it.trim() && it !== said);
    const request = others.length ? `${said}
(Other guesses of the speech recognizer: ${others.join(' | ')})` : said;
    await askAssistant(request, { said });
    return;
  }
  answer(parseVoice(heard, voiceDevices(), state.roomAliases));
}

/** The command as a sentence, to offer it or to say it is being carried out. */
export function voiceLabel(command) {
  if (command.room != null) return str(command.on ? 'voice_room_on' : 'voice_room_off', command.room);
  return str(command.on ? 'voice_on' : 'voice_off', command.devices.map((d) => d.name).join(', '));
}

export function runVoice(command, more = []) {
  const all = [command, ...more];
  dismissVoice();
  say(all.map(voiceLabel).join('; '));
  for (const c of all) {
    if (c.room != null || c.devices.length > 1) setRoomPower(c.devices, c.on);
    else setPower(c.devices[0], c.on);
  }
}

export const dismissVoice = () => update({ voice: null });
export const speechUnavailable = () => say(str('voice_unavailable'));

// ——— The assistant acting on requests in words (server/src/assistant.ts, parseAgent) ———

const pad2 = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** A moment with the offset of the home, as Google Calendar wants it. */
function localMoment(d) {
  const offset = -d.getTimezoneOffset();
  const hours = pad2(Math.floor(Math.abs(offset) / 60));
  return `${localDate(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:00${offset >= 0 ? '+' : '-'}${hours}:${pad2(Math.abs(offset) % 60)}`;
}

/** The lists for the assistant, each with what is still to do in it (as listsContext in Assistant.kt). */
export function listsContext(lists) {
  const line = ({ name, items }) => `- "${name}": ${items == null ? '(could not be read)' : !items.length ? '(empty)'
    : items.slice(0, 50).join('; ') + (items.length > 50 ? `; and ${items.length - 50} more` : '')}`;
  return `Lists, with what is still to do in each:\n${lists.map(line).join('\n')}`;
}

/** What a list is called: by the name the user gave it, the to-do and shopping ones by their name in the app when they have none. */
export function listName(list) {
  if (list.type === 'TO_DO' && !list.name) return str('list_todo');
  if (list.type === 'SHOPPING_LIST' && !list.name) return str('list_shopping');
  return list.name || list.type;
}

/**
 * The list meant by [said]: the same name, else the same once case, accents, spaces and dashes are
 * left out, else the only one whose name holds the other (as closestList in Assistant.kt).
 */
export function closestList(lists, said) {
  const key = (text) => text.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
  const wanted = key(said);
  if (!wanted) return null;
  const holding = lists.filter((l) => { const n = key(listName(l)); return n && (n.includes(wanted) || wanted.includes(n)); });
  // The name shown in the app.
  return lists.find((l) => listName(l).trim().toLowerCase() === said.trim().toLowerCase())
    ?? lists.find((l) => key(listName(l)) === wanted)
    ?? (holding.length === 1 ? holding[0] : null);
}

/**
 * The list meant by [said]. The words for the to-do and shopping lists mean the ones chosen in the
 * settings (as listFor in HomeViewModel.kt).
 */
export function listFor(lists, said, views = state.listViews) {
  const found = closestList(lists, said);
  if (found && found.type !== TO_DO && found.type !== SHOPPING) return found;
  const type = found?.type ?? [[TO_DO, 'list_todo'], [SHOPPING, 'list_shopping']]
    .find(([, name]) => closestList([{ name: str(name) }], said))?.[0];
  return (type && defaultOf(lists, views, type)) ?? found;
}

/** The events read for the last request, null without a calendar: the agenda of the brief. */
let briefEvents = null;

/** What the assistant is told besides the home: the lists, the agenda of the next days, the timers. Each part may be missing. */
async function agentContext() {
  const quiet = (work) => work().catch(() => null);
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  const [lists, events] = await Promise.all([
    // Each list with what is left to do in it, read at once; a list that is slow or fails says so.
    quiet(async () => Promise.all(((await allLists()) ?? []).map(async (l) => ({
      list: l,
      name: listName(l),
      items: await Promise.race([
        listItems(l.id).then((items) => Array.isArray(items) ? items.filter((it) => !it.completed).map((it) => it.name) : null, () => null),
        new Promise((done) => setTimeout(() => done(null), 4000)),
      ]),
    })))),
    quiet(async () => {
      if (!state.calendar.linked) return null;
      const all = (await get('/api/calendar/calendars')).calendars;
      const shown = all.filter((c) => (state.calendarShown ? state.calendarShown.includes(c.id) : c.shown)).map((c) => c.id);
      const query = new URLSearchParams({ calendars: shown.join(','), from: localMoment(today), to: localMoment(new Date(today.getTime() + 3 * 86_400_000)) });
      return (await get(`/api/calendar/events?${query}`)).events;
    }),
  ]);
  const parts = [];
  if (lists?.length) {
    parts.push(listsContext(lists));
    // The lists chosen in the settings for what is to do and to buy, when the request names none.
    const all = lists.map((l) => l.list);
    const todo = defaultOf(all, state.listViews, TO_DO);
    const shopping = defaultOf(all, state.listViews, SHOPPING);
    const said = [todo && `things to do go to "${listName(todo)}"`, shopping && `things to buy go to "${listName(shopping)}"`].filter(Boolean);
    if (said.length) parts.push(`When no list is named, ${said.join(' and ')}.`);
  }
  briefEvents = events;
  if (events) parts.push(`Calendar, today and the next two days:\n${events.map((e) => `- ${e.start}${e.allDay ? ' (all day)' : ` to ${e.end}`}: ${e.title}`).join('\n') || '- nothing'}`);
  const timers = [
    ...Object.entries(state.timers).map(([id, at]) => `- ${state.devices.find((d) => d.applianceId === id)?.name ?? id} switches off at ${clock(at)}`),
    ...state.schedules.filter((it) => it.enabled).map((it) => `- ${it.label} at ${clock(it.at)}${it.days.length ? ' (repeats)' : ''}`),
  ];
  if (timers.length) parts.push(`Timers and schedules:\n${timers.join('\n')}`);
  // The weather of the place chosen in the settings: read again first when old, for four seconds at most.
  if (state.weather) {
    await Promise.race([loadWeather(), new Promise((done) => setTimeout(done, 4000))]);
    if (state.weatherInfo) parts.push(weatherContext(state.weather.name, state.weatherInfo));
  }
  return parts.join('\n');
}

/** What a WMO weather code means, in English for the assistant. The app: skyText in Weather.kt. */
function skyText(code) {
  if (code === 0) return 'clear';
  if (code === 1) return 'mostly clear';
  if (code === 2) return 'partly cloudy';
  if (code === 3) return 'overcast';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if (code >= 61 && code <= 67) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 80 && code <= 82) return 'showers';
  if (code >= 95) return 'thunderstorm';
  return 'cloudy';
}

/** The weather for the assistant: now and the next days. Kept alike to weatherContext in Weather.kt. */
function weatherContext(place, w) {
  const t = (v) => `${Math.round(v)}°C`;
  return `Weather outside in "${place}" (the forecast of the app; questions on the weather, on the degrees outside or on what to wear are answered from it, not from the sensors of the home):\n`
    + `- now: ${skyText(w.code)}, ${t(w.temperature)} (feels ${t(w.feels)}), humidity ${w.humidity}%, wind ${Math.round(w.wind)} km/h`
    + w.days.map((d) => `\n- ${d.date}: ${skyText(d.code)}, ${t(d.min)} to ${t(d.max)}${d.rain != null ? `, rain ${d.rain}%` : ''}`).join('');
}

const nowText = () => new Date().toLocaleString(lang(), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** What an action of the assistant does, as a sentence, for the list to confirm. */
export function agentLabel(a) {
  switch (a.do) {
    case 'power': return str(a.on ? 'voice_on' : 'voice_off', a.name);
    case 'run': return str('schedule_run', a.name);
    case 'later': return str(a.on ? 'ai_later_on' : 'ai_later_off', a.minutes, a.name);
    case 'automation': return str('ai_automation', conditionText(a.sensorName, a.when, a.threshold), str(a.key.startsWith('macro:') ? 'schedule_run' : a.on ? 'voice_on' : 'voice_off', a.name));
    case 'list': return str('ai_list', a.list, a.items.join(', '));
    default: return str('ai_event', a.title, a.date ?? a.start.replace('T', ' '));
  }
}

/** The actions of the app that switch or run what [key] stands for: a device, a group, a custom device, a remote. */
function actionsOf(key, on) {
  const value = on ? 'on' : 'off';
  if (key.startsWith('group:')) {
    const group = state.groups.find((g) => `group:${g.id}` === key);
    return state.devices.filter((d) => d.hasPower && group?.devices.includes(d.applianceId) && !state.hidden.includes(d.applianceId))
      .map((d) => ({ type: ACTION_POWER, target: d.applianceId, value }));
  }
  const macro = state.macros.find((m) => macroKey(m.id) === key);
  if (macro) return [{ type: ACTION_MACRO, target: macro.id, value: '' }];
  const remote = state.remotes.find((r) => remoteKey(r.id) === key);
  if (remote) return [{ type: ACTION_REMOTE, target: remote.id, value: on ? 'turnOn' : 'turnOff' }];
  return state.devices.some((d) => d.applianceId === key) ? [{ type: ACTION_POWER, target: key, value }] : [];
}

/** Does at once what is now: switching and running. */
function runNow(action) {
  if (action.type === ACTION_MACRO) {
    const macro = state.macros.find((m) => m.id === action.target);
    return macro && runMacro(macro);
  }
  if (action.type === ACTION_REMOTE) {
    const remote = state.remotes.find((r) => r.id === action.target);
    return remote && sendRemote(remote, action.value);
  }
  const device = state.devices.find((d) => d.applianceId === action.target);
  return device && setPower(device, action.value === 'on');
}

/** Does the actions the assistant chose; false when one of them could not be done. */
async function doAgent(actions) {
  let ok = true;
  for (const a of actions) {
    if (a.do === 'power' || a.do === 'run') {
      actionsOf(a.key, a.on !== false).forEach(runNow);
    } else if (a.do === 'later') {
      for (const action of actionsOf(a.key, a.on)) await addTimer(action, describe(action, state), a.minutes);
    } else if (a.do === 'automation') {
      const device = state.devices.find((d) => d.applianceId === a.sensor);
      const action = actionsOf(a.key, a.on)[0];
      if (device && action) await addAutomation(device, a.when, a.threshold, action, conditionText(device.name, a.when, a.threshold), describe(action, state));
      else ok = false;
    } else if (a.do === 'list') {
      const lists = await allLists();
      const list = listFor(lists ?? [], a.list);
      if (!list) ok = false;
      else for (const item of a.items) ok = (await addListItem(list.id, item)) && ok;
    } else if (a.do === 'event') {
      const all = (await calendars()) ?? [];
      const writable = all.filter((c) => c.writable);
      const calendar = writable.find((c) => c.id === state.calendarDefault) ?? writable.find((c) => c.primary) ?? writable[0];
      if (!calendar) {
        ok = false;
        continue;
      }
      let input;
      if (a.date) {
        const day = new Date(`${a.date}T00:00`);
        input = { title: a.title, location: '', notes: '', allDay: true, start: a.date, end: localDate(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) };
      } else {
        const start = new Date(a.start);
        input = { title: a.title, location: '', notes: '', allDay: false, start: localMoment(start), end: localMoment(new Date(start.getTime() + a.minutes * 60_000)) };
      }
      ok = (await saveEvent(null, calendar.id, input)) && ok;
    }
  }
  return ok;
}

/**
 * Has the assistant answer [request] and do what it asks, full screen. Switching one thing is done
 * at once; anything more waits for the user to confirm. [said] is what is shown as asked, [extra]
 * more to know (a note to sum up). Gives back what the assistant answered, null when it failed.
 */
/** The last questions and answers, for a request that follows on from them; forgotten after quiet minutes. As in HomeViewModel.kt. */
const talk = [];
let talkedAt = 0;
const TALK_KEPT = 4;
const TALK_KEPT_MS = 5 * 60_000;

function talkContext() {
  if (Date.now() - talkedAt > TALK_KEPT_MS) talk.length = 0;
  if (!talk.length) return '';
  return `Earlier in this conversation, most recent last (the request may follow on from it):\n${talk.map(([q, a]) => `- User: ${q}\n  You: ${a}`).join('\n')}`;
}

function keepTalk(said, reply) {
  talk.push([said, reply.slice(0, 600)]);
  while (talk.length > TALK_KEPT) talk.shift();
  talkedAt = Date.now();
}

export async function askAssistant(request, { said = request, extra = '', brief = false } = {}) {
  const asked = { id: Date.now(), from: 'ai', said, reply: null, waiting: true, actions: [], brief };
  update({ reply: asked });
  // Closed meanwhile, or replaced by a newer request: nothing to show.
  const show = (change) => update((s) => (s.reply?.id === asked.id ? { reply: { ...asked, waiting: false, ...change } } : {}));
  let plan;
  try {
    const context = [await agentContext(), extra, talkContext()].filter(Boolean).join('\n');
    plan = await post('/api/assistant/agent', { home: assistantHome(), request, context, now: nowText(), offset: new Date().getTimezoneOffset() });
  } catch (e) {
    show({ reply: e instanceof OfflineError ? str('no_connection') : e.message || str('something_wrong') });
    return null;
  }
  keepTalk(said, plan.reply);
  const confirm = plan.actions.length > 1 || plan.actions.some((a) => ['automation', 'list', 'event'].includes(a.do));
  // What was switched or run is shown too, with what the answer is about.
  const about = plan.show ?? [];
  const shown = [...new Set([...about, ...plan.actions.filter((a) => a.do === 'power' || a.do === 'run').map((a) => a.key)])];
  if (brief) {
    show({ reply: plan.reply, events: briefEvents });
  } else if (confirm) {
    show({ reply: plan.reply || str('ai_confirm_text'), actions: plan.actions, show: about, events: briefEvents });
  } else {
    const done = await doAgent(plan.actions);
    show({ reply: done ? plan.reply || str('ai_done') : str('ai_partly'), show: shown, events: briefEvents });
  }
  return plan;
}

/** Looks [query] up on the web through the server: a short answer and the pages, shown as the other answers. */
export async function webSearch(query) {
  if (!state.webSearch) {
    say(str('web_search_no_key'));
    return;
  }
  const asked = { id: Date.now(), from: 'ai', said: query, reply: null, waiting: true, actions: [], links: [] };
  update({ reply: asked });
  const show = (change) => update((s) => (s.reply?.id === asked.id ? { reply: { ...asked, waiting: false, ...change } } : {}));
  try {
    const found = await post('/api/websearch', { query });
    show({ reply: found.reply, links: found.links ?? [] });
  } catch (e) {
    show({ reply: e instanceof OfflineError ? str('no_connection') : e.message || str('something_wrong') });
  }
}

/** The key of Tavily of the account, kept on the server for every device; empty switches the search off. */
export async function setWebSearchKey(key) {
  try {
    await post('/api/websearch/key', { key });
    update({ webSearch: key.trim() !== '' });
  } catch (e) {
    say(e.message || str('something_wrong'));
  }
}

/** Does what the assistant offered, once the user confirms it. */
export async function confirmAgent() {
  const shown = state.reply;
  if (!shown?.actions?.length) return;
  update({ reply: { ...shown, actions: [], waiting: true } });
  const done = await doAgent(shown.actions);
  update((s) => (s.reply?.id === shown.id ? { reply: { ...s.reply, waiting: false, reply: done ? str('ai_done') : str('ai_partly') } } : {}));
}

/** Tells what the home looks like today: the brief of the assistant. */
export const askBrief = () => askAssistant(str('ai_brief_request'), { said: str('ai_brief'), brief: true });

/** A spoken request for the brief of the day, shown in cards like the one of the menu. As BRIEF_SAID in HomeViewModel.kt. */
const BRIEF_SAID = /\briepilogo\b.*\b(giornata|oggi|giorno)\b|\bbrief of (the|my) day\b/i;

/** Sums up a note of Notion, given as its [title] and its [text]. */
export const summarizeNote = (title, text) =>
  askAssistant(str('ai_summary_request'), { said: str('ai_summary_of', title), extra: `The note "${title}":\n${text.slice(0, 20_000)}` });

export const dismissReply = () => update({ reply: null });

/** Another request at once, which may follow on from the answer: the answer goes and the microphone listens. */
export const askAgain = () => update({ reply: null, listenAt: Date.now() });

/** Opens or closes the chat with the assistant: while open, answers are written there and never read aloud. */
export const setChatting = (on) => update({ chatting: on, ...(on ? {} : { reply: null }) });

/** Whether every answer shown full screen is read aloud at once: this browser only. */
export function setReadAloud(on) {
  settings.set('readAloud', on);
  update({ readAloud: on });
}

// ——— Remotes: SwitchBot and the LG TVs ———

/** Links the SwitchBot account, keeping the keys only if SwitchBot accepts them. */
export async function connectSwitchBot(token, secret) {
  await guarded(async () => {
    const { count } = await post('/api/switchbot/connect', { token: token.trim(), secret: secret.trim() });
    await sync();
    say(plural('remotes_found', count));
  });
}

export async function disconnectSwitchBot() {
  await guarded(() => post('/api/switchbot/disconnect'));
  sync();
}

// ——— Meross and Tuya / Smart Life (ui/services.js): the server keeps their keys ———

/** The words of a failure, to show in the dialog that caused it. */
const failure = (e) => (e instanceof OfflineError ? e.message || str('no_connection') : e.message || str('something_wrong'));

/** Signs in to Meross on the server; null when it went, the reason otherwise. */
export async function connectMeross(email, password, mfa) {
  try {
    await post('/api/meross/connect', { email: email.trim(), password, mfa: mfa.trim() });
  } catch (e) {
    return failure(e);
  }
  await sync(true);
  say(str('meross_linked_ok'));
  return null;
}

export async function disconnectMeross() {
  await guarded(() => post('/api/meross/disconnect'));
  await sync(true);
}

/** The QR code of a new sign-in to Tuya, as rows of modules; the reason as text when it failed. */
export async function tuyaQr(userCode) {
  try {
    return (await post('/api/tuya/qr', { userCode: userCode.trim() })).rows;
  } catch (e) {
    return failure(e);
  }
}

/** Whether the QR code was scanned and accepted in the Smart Life app. */
export async function tuyaPoll() {
  let linked = false;
  await guarded(async () => {
    ({ linked } = await post('/api/tuya/poll'));
  });
  if (linked) {
    await sync(true);
    say(str('tuya_linked_ok'));
  }
  return linked;
}

export async function disconnectTuya() {
  await guarded(() => post('/api/tuya/disconnect'));
  await sync(true);
}

/** Presses a button of [remote]. Nothing comes back from an appliance: only a failure is told. */
export async function sendRemote(remote, command, parameter = 'default', custom = false) {
  update((s) => ({ busy: withItem(s.busy, remote.id) }));
  const sent = await guarded(() => post('/api/remotes/send', { id: remote.id, command, parameter, custom }));
  if (!sent) navigator.vibrate?.([30, 60, 30]);
  update((s) => ({ busy: without(s.busy, remote.id) }));
  return sent;
}

/** Sends an air conditioner everything at once, as its remote would, and remembers it. */
export function sendAc(remote, setting, on) {
  setAc(remote, setting);
  return sendRemote(remote, 'setAll', `${setting.temperature},${setting.mode},${setting.fan},${on ? 'on' : 'off'}`);
}

export function setAc(remote, setting) {
  put({ acSettings: { ...state.acSettings, [remote.id]: setting } });
}

export function setRemoteHidden(remote, hidden) {
  put({ hiddenRemotes: hidden ? withItem(state.hiddenRemotes, remote.id) : without(state.hiddenRemotes, remote.id) });
}

export function setRemoteButtons(remote, names) {
  put({ remoteButtons: { ...state.remoteButtons, [remote.id]: names } });
}

/** Looks for LG TVs on the network of the server. */
export async function searchLgTvs() {
  try {
    return (await post('/api/lg/discover')).found;
  } catch {
    return [];
  }
}

/**
 * Pairs the TV at [host], which asks the user on its screen. [onAsking] is called once the TV
 * shows the request; the promise ends true when paired.
 */
export async function pairLgTv(host, name, onAsking) {
  if (!await guarded(() => post('/api/lg/pair', { host, name }))) return false;
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    let pairing;
    try {
      pairing = await get('/api/lg/pair');
    } catch {
      continue;
    }
    if (!pairing) return false;
    if (pairing.asking) onAsking();
    if (pairing.error) {
      say(pairing.error);
      return false;
    }
    if (pairing.done) {
      say(str('lgtv_paired', pairing.name));
      await sync();
      return true;
    }
  }
}

export const cancelLgPairing = () => del('/api/lg/pair').catch(() => {});

/** Gives the LG TV [id] the [name] it goes by in the app; the TV itself keeps its own. */
export async function renameLgTv(id, name) {
  if (!name.trim()) return;
  await guarded(() => post(`/api/lg/${encodeURIComponent(id)}/rename`, { name }));
  sync();
}

export async function forgetLgTv(id) {
  await guarded(() => del(`/api/lg/${encodeURIComponent(id)}`));
  sync();
}

/** Asks [remote], an LG TV, for its apps and its sources, to offer them as buttons and to switch. */
export async function refreshLgApps(remote) {
  update((s) => ({ busy: withItem(s.busy, remote.id) }));
  await guarded(() => post(`/api/lg/${encodeURIComponent(remote.id)}/apps`), true);
  await sync();
  update((s) => ({ busy: without(s.busy, remote.id) }));
}

/** Writes in the text field open on the TV, turning what was [sent] into [typed]; false when it did not take it. */
export const typeOnLgTv = (remote, sent, typed, quiet = false) =>
  guarded(() => post(`/api/lg/${encodeURIComponent(remote.id)}/type`, { sent, typed }), quiet);

export const enterOnLgTv = (remote) => guarded(() => post(`/api/lg/${encodeURIComponent(remote.id)}/enter`));

/** Shows a message on the TV, to see that it answers. */
export async function testLgTv(id) {
  update((s) => ({ busy: withItem(s.busy, id) }));
  await guarded(() => post(`/api/lg/${encodeURIComponent(id)}/test`));
  update((s) => ({ busy: without(s.busy, id) }));
}

// ——— The assistant ———

/** Phrases the assistant suggests for the custom device being edited; it throws what to show when it fails. */
export async function suggestPhrases({ name, does, condition, otherwise, phrases, macroId }) {
  const taken = state.macros.filter((m) => m.id !== macroId).flatMap((m) => m.phrases ?? []);
  try {
    return await post('/api/assistant/phrases', { name, does, condition, otherwise, phrases, taken });
  } catch (e) {
    throw e instanceof OfflineError ? new Error(e.message || str('no_connection')) : e;
  }
}

/** Other names for [room], which holds [devices], suggested by the assistant; it throws what to show when it fails. */
export async function suggestRoomNames(room, devices, names) {
  const others = allRooms(state).filter((r) => r !== room);
  try {
    return await post('/api/assistant/room-names', { room, devices, names, others });
  } catch (e) {
    throw e instanceof OfflineError ? new Error(e.message || str('no_connection')) : e;
  }
}

/** The keys of a remote as the assistant sees them: what is sent, whether the user added it, how it is called. */
function assistantKeys(remote) {
  const keys = standardCommands(remote).map((command) => ({ command, label: commandLabel(command) }));
  for (const name of state.remoteButtons[remote.id] || []) keys.push({ command: name, label: name });
  return keys;
}

/** Everything the assistant may act on, as it is now: the hidden things are left out. */
function assistantHome() {
  const devices = voiceDevices();
  return {
    devices,
    states: state.states,
    groups: state.groups,
    macros: state.macros.map((m) => ({ key: macroKey(m.id), name: m.name, room: placeOf(state, macroKey(m.id)) })),
    remotes: shownRemotes(state).map((r) => ({
      id: r.id, key: remoteKey(r.id), name: r.name, type: r.type, room: placeOf(state, remoteKey(r.id)), keys: assistantKeys(r),
    })),
  };
}

/** Tries the keys typed in the guide and keeps them if Cloudflare takes them; null when it went well. */
export async function connectAssistant(accountId, token) {
  try {
    await post('/api/assistant/connect', { accountId, token });
    await sync();
    say(str('assistant_test_ok'));
    return null;
  } catch (e) {
    return e instanceof OfflineError ? str('no_connection') : e.message;
  }
}

export async function disconnectAssistant() {
  await guarded(() => post('/api/assistant/disconnect'));
  sync();
}

export async function setAssistantModel(model) {
  await guarded(() => post('/api/assistant/model', { model }));
  sync();
}

export function saveAssistantNotes(house, notes) {
  put({ assistantHouse: house.trim(), assistantNotes: notes.map((n) => ({ ...n, answer: n.answer.trim() })) });
}

/** Has the assistant look at the home and ask about what it does not understand: {questions, seen} or {error}. */
export async function assistantQuestions() {
  try {
    return await post('/api/assistant/questions', { home: assistantHome() });
  } catch (e) {
    return { error: e instanceof OfflineError ? str('no_connection') : e.message || str('something_wrong') };
  }
}

/** Keeps the answer to a question about [target]. */
export function addAssistantNote(target, question, answer) {
  put({ assistantNotes: [...state.assistant.notes, { target, question, answer: answer.trim() }] });
}

/** Notes that the assistant has seen these things, so that it asks only about what is new. */
export function markTaught(keys) {
  put({ assistantTaught: [...new Set([...state.assistant.taught, ...keys])] });
}

// ——— Settings of this device ———

export function setAutoUpdate(on) {
  put({ autoUpdate: on });
}

export function setLayout(layout) {
  settings.set('layout', layout);
  update({ layout });
}

export function setTheme(theme) {
  settings.set('theme', theme);
  update({ theme });
}

export function setLook(look) {
  settings.set('look', look);
  update({ look });
}

export function setAccent(accent) {
  settings.set('accent', accent);
  update({ accent });
}

export function setLanguage(language) {
  settings.set('language', language);
  applyLanguage(language);
  update({ language });
  sendLanguage();
}

export function setMonitor(monitor) {
  // What the rest screen could show when this was saved: what comes later starts shown.
  settings.set('monitor', { ...monitor, restSeen: REST_ITEMS });
  update({ monitor });
}

async function hash(salt, pin) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + pin));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Sets the PIN of the monitor mode, or removes it with null. It keeps guests and children out
 * of the settings; it is not meant to resist someone who can read the storage of the browser.
 */
export async function setPin(pin) {
  if (pin == null) settings.remove(PIN_KEY);
  else {
    const salt = crypto.randomUUID();
    settings.set(PIN_KEY, `${salt}:${await hash(salt, pin)}`);
  }
  update({ pin: pin != null });
}

export async function checkPin(pin) {
  const [salt, hashed] = (settings.get(PIN_KEY, '') || '').split(':');
  if (!salt || !hashed) return true;
  return (await hash(salt, pin)) === hashed;
}

// ——— Backup, in the format of the Android app: a file goes from one to the other ———

/** Everything the backup holds, as now: the choices here, the keys from the server. */
async function currentBackup() {
  const keys = await get('/api/backup/keys');
  const s = state;
  return createBackup({
    ...s,
    remotes: s.switchBotRemotes,
    lgTvs: keys.lgTvs,
    assistant: { notes: s.assistant.notes, house: s.assistant.house, taught: s.assistant.taught },
  }, keys.switchBot, keys.assistantKeys);
}

export async function exportBackup() {
  await guarded(async () => {
    const backup = await currentBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `hommaterial-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    say(str('backup_exported'));
  });
}

let pendingBackup = null;

/** Replaces the choices made in the app with those of a file written by [exportBackup]. */
export async function importBackup(file) {
  let backup = null;
  try {
    backup = parseBackup(await file.text());
  } catch {
    // Told below.
  }
  if (!backup || backup.app !== BACKUP_APP) {
    say(str(backup ? 'backup_invalid' : 'backup_failed'));
    return;
  }
  pendingBackup = backup;
  update({ askBackupRestore: true });
}

export async function finishImport(selected) {
  const imported = pendingBackup;
  pendingBackup = null;
  update({ askBackupRestore: false });
  if (!imported || !selected?.length) return;
  await guarded(async () => {
    const backup = selectBackup(await currentBackup(), imported, selected);
    await restore(backup, selected);
  });
}

async function restore(backup, selected) {
  const list = (v) => (Array.isArray(v) ? v.map(String) : []);
  const alerts = {};
  for (const [id, a] of Object.entries(backup.alerts || {})) alerts[id] = { above: a.above ?? null, below: a.below ?? null };
  if (selected.includes('favorites')) {
    cache?.set('favorites', list(backup.favorites));
    update({ favorites: list(backup.favorites) });
  }
  const values = {
    hidden: list(backup.hidden),
    rooms: backup.rooms || {},
    roomList: list(backup.roomList),
    roomAliases: backup.roomAliases && typeof backup.roomAliases === 'object' ? backup.roomAliases : {},
    groups: (backup.groups || []).map((g) => ({ id: g.id, name: g.name, devices: list(g.devices) })),
    macros: (backup.macros || []).map((m) => ({
      id: m.id, name: m.name, condition: m.condition ?? null, steps: m.steps || [], otherwise: m.otherwise || [],
      phrases: Array.isArray(m.phrases) ? m.phrases.map(String) : [],
    })),
    order: backup.order || {},
    tileSpans: backup.tileSpans || {},
    schedules: (backup.schedules || []).map((s) => ({ ...s, days: list(s.days).map(Number) })),
    automations: (backup.automations || []).map((a) => ({ ...a })),
    shortcuts: backup.shortcuts ?? null,
    widget: backup.widget ?? null,
    tiles: Array.from({ length: 10 }, (_, i) => backup.tiles?.[i] || null),
    alerts,
    remoteButtons: backup.remoteButtons || {},
    hiddenRemotes: list(backup.hiddenRemotes),
    autoUpdate: backup.autoUpdate ?? true,
    haptics: backup.haptics ?? true,
    hapticLevel: clamp(Number(backup.hapticLevel ?? 70), 10, 100),
    assistantNotes: Array.isArray(backup.assistant?.notes) ? backup.assistant.notes : [],
    assistantHouse: String(backup.assistant?.house ?? ''),
    assistantTaught: list(backup.assistant?.taught),
  };
  const answer = await post('/api/backup/restore', {
    values,
    selected,
    switchBot: backup.switchBot ?? null,
    assistantKeys: backup.assistantKeys ?? null,
    lgTvs: Array.isArray(backup.lgTvs) ? backup.lgTvs : null,
  });
  const theme = clamp(Number(backup.theme ?? 0), 0, 2);
  const look = clamp(Number(backup.look ?? 0), 0, 4);
  const layout = clamp(Number(backup.layout ?? 0), 0, 1);
  const language = backup.language || 'auto';
  const accent = typeof backup.accent === 'string' && backup.accent ? backup.accent : 'auto';
  settings.edit({ theme, look, accent, layout, language });
  applyLanguage(language);
  update({ theme, look, accent, layout, language });
  if (selected.includes('monitor') && backup.monitor) setMonitor(monitorFromJson(backup.monitor));
  await sync(true);
  if (answer.switchBot) refresh();
  say(str('backup_imported'));
}

// ——— Updates of the web app ———

export const installedVersion = APP_VERSION;

/**
 * Looks for a newer version of the web app on the server. The automatic check runs at most once
 * a day and stays silent unless it finds something; the [manual] one always reports its outcome.
 */
export async function checkForUpdate(manual, quiet = false) {
  if (!state.onboarded) return;
  const now = Date.now();
  const last = settings.get('updateCheckedAt', 0);
  if (!manual && (!state.autoUpdate || (now - last >= 0 && now - last < UPDATE_CHECK_INTERVAL_MS))) return;
  try {
    const response = await fetch(`/js/version.js?at=${now}`, { cache: 'no-store' });
    const version = (await response.text()).match(/APP_VERSION = '([^']+)'/)?.[1];
    settings.set('updateCheckedAt', now);
    if (version && version !== APP_VERSION) update((s) => ({ update: { version }, updatePrompt: s.updatePrompt || !quiet }));
    else if (manual && !quiet) say(str('update_latest', APP_VERSION));
  } catch {
    if (manual && !quiet) say(str('no_connection'));
  }
}

/** Takes the newer version: the service worker gets out of the way and the page loads again. */
export async function installUpdate() {
  const registration = await navigator.serviceWorker?.getRegistration();
  await registration?.update().catch(() => {});
  registration?.waiting?.postMessage('skipWaiting');
  location.reload();
}

export const dismissUpdate = () => update({ updatePrompt: false });

// ——— Keeping in step with the server ———

let syncTimer = null;

/** Asks the server again every little while, while the app is in sight. */
export function startSync() {
  if (syncTimer) return;
  syncTimer = setInterval(() => {
    // The states are read anew too: switched from elsewhere (the Android app, the voice), the server
    // would not know until its next reading, which may never come without automations or sensors.
    if (document.visibilityState !== 'visible') return;
    poll();
  }, SYNC_MS);
  // A notification of the server comes with fresh states and timers to show.
  navigator.serviceWorker?.addEventListener('message', (event) => {
    if (event.data?.type === 'pushed') sync();
  });
}

export { isLg };
