// Portable v1 contract shared with Android.
// Optional additions keep old backups readable. No Amazon login or monitor PIN is portable.
export function createBackup(s, switchBot = null, assistantKeys = null) {
  const backup = {
    app: 'hommaterial', version: 1,
    favorites: s.favorites ?? [], hidden: s.hidden ?? [], rooms: s.rooms ?? {}, roomList: s.roomList ?? [], roomAliases: s.roomAliases ?? {},
    groups: s.groups ?? [], macros: s.macros ?? [], order: s.order ?? {}, tileSpans: s.tileSpans ?? {},
    schedules: s.schedules ?? [], automations: s.automations ?? [], layout: s.layout ?? 0, language: s.language ?? 'auto',
    shortcuts: s.shortcuts ?? null, widget: s.widget ?? {}, tiles: s.tiles ?? Array(10).fill(null),
    alerts: s.alerts ?? {}, autoUpdate: s.autoUpdate ?? true, haptics: s.haptics ?? true, hapticLevel: s.hapticLevel ?? 70,
    theme: s.theme ?? 0, look: s.look ?? 0, accent: s.accent ?? 'auto',
    remoteButtons: s.remoteButtons ?? {}, hiddenRemotes: s.hiddenRemotes ?? [], monitor: s.monitor ?? {},
  };
  // Work with a detached object, so sanitizing never changes the running app state.
  const portable = JSON.parse(JSON.stringify(backup));
  delete portable.monitor.pin;
  delete portable.monitor.monitorPin;
  if (switchBot?.token) portable.switchBot = { token: switchBot.token, secret: switchBot.secret || '' };
  // What the assistant was taught travels; its keys only with the other keys.
  if (s.assistant) portable.assistant = JSON.parse(JSON.stringify({ notes: s.assistant.notes ?? [], house: s.assistant.house ?? '', taught: s.assistant.taught ?? [] }));
  if (assistantKeys?.token) portable.assistantKeys = { accountId: assistantKeys.accountId || '', token: assistantKeys.token };
  // LG TVs with their keys, as the Android app writes them: paired once, they move along.
  if (Array.isArray(s.lgTvs) && s.lgTvs.length) portable.lgTvs = JSON.parse(JSON.stringify(s.lgTvs));
  return portable;
}

export function parseBackup(text) {
  if (text.length > 5_000_000) throw new Error('Backup too large');
  const backup = JSON.parse(text);
  if (!backup || backup.app !== 'hommaterial' || backup.version !== 1) throw new Error('Invalid Hommaterial backup');
  const action = (a, allowMacro = true) => {
    if (!a || typeof a.target !== 'string' || typeof a.value !== 'string') throw new Error('Invalid action');
    if (a.type === 'power' && a.target && ['on', 'off'].includes(a.value)) return;
    if (a.type === 'remote' && a.target && a.value) return;
    if (a.type === 'macro' && allowMacro && a.target) return;
    if (a.type === 'wait' && /^\d+$/.test(a.value) && Number(a.value) <= 300) return;
    throw new Error('Invalid action');
  };
  for (const s of backup.schedules || []) {
    if (!s || !s.id || !Number.isFinite(s.at) || !Number.isInteger(s.hour) || s.hour < 0 || s.hour > 23 || !Number.isInteger(s.minute) || s.minute < 0 || s.minute > 59 || !Array.isArray(s.days) || s.days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw new Error('Invalid schedule');
    action(s.action);
  }
  for (const a of backup.automations || []) {
    if (!a || !a.id || !a.device || !['on', 'off', 'temperatureAbove', 'temperatureBelow', 'humidityAbove', 'humidityBelow'].includes(a.trigger) || !Number.isFinite(a.threshold ?? 0)) throw new Error('Invalid automation');
    action(a.action);
  }
  for (const m of backup.macros || []) {
    // Older backups may tell Alexa something through an Echo: the app no longer can, the step goes.
    for (const key of ['steps', 'otherwise']) if (Array.isArray(m[key])) m[key] = m[key].filter((step) => step?.type !== 'alexa');
    for (const step of [...(m.steps || []), ...(m.otherwise || [])]) action(step, false);
  }
  if (backup.lgTvs !== undefined) {
    if (!Array.isArray(backup.lgTvs)) throw new Error('Invalid LG TVs');
    for (const tv of backup.lgTvs) {
      if (!tv || typeof tv.id !== 'string' || !tv.id.startsWith('lg:') || typeof tv.host !== 'string') throw new Error('Invalid LG TV');
    }
  }
  return backup;
}

// Category IDs match the native clients; all fields are copied into a detached snapshot.
export const BACKUP_SECTIONS = [
  ['macros', 's_macros', ['macros']], ['groups', 's_groups', ['groups']],
  ['rooms', 's_rooms', ['rooms', 'roomList', 'roomAliases']], ['favorites', 'favorites', ['favorites']],
  ['hidden', 'backup_hidden', ['hidden', 'hiddenRemotes']],
  ['tiles', 'backup_tiles', ['order', 'tileSpans']],
  ['remotes', 's_remotes', ['remoteButtons', 'lgTvs']],
  ['schedules', 's_schedules', ['schedules']], ['automations', 's_automations', ['automations']],
  ['alerts', 'alerts_title', ['alerts']], ['shortcuts', 'backup_shortcuts', ['shortcuts', 'widget', 'tiles']],
  ['settings', 'backup_settings', ['autoUpdate', 'haptics', 'hapticLevel', 'theme', 'look', 'accent', 'layout', 'language']],
  ['assistant', 'backup_assistant', ['assistant']],
  ['monitor', 'backup_monitor_title', ['monitor']], ['keys', 'backup_keys', ['switchBot', 'assistantKeys']],
];

export function selectBackup(current, imported, selected) {
  const merged = JSON.parse(JSON.stringify(current));
  for (const [id, , fields] of BACKUP_SECTIONS) if (selected.includes(id)) {
    for (const field of fields) if (Object.hasOwn(imported, field)) merged[field] = JSON.parse(JSON.stringify(imported[field]));
  }
  return merged;
}
export function tileSpan(spans, key, columns = 2) {
  return Math.min(Math.max(1, columns), spans?.[key] === 2 ? 2 : 1);
}
