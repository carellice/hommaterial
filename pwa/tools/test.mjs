// The tests of the Android app that apply to the web app and its server, run with: node tools/test.mjs
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem: () => {} };
Object.defineProperty(globalThis, 'navigator', { value: { language: 'it-IT' }, configurable: true });
globalThis.document = { documentElement: {} };
process.env.TZ = 'Europe/Rome';
// The server modules open their data folder on import: a throwaway one.
process.env.DATA_DIR = (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'hommaterial-test-'));

const { setLanguage } = await import('../shared/i18n.js');
setLanguage('it');
const { switchBotSign, toDevice, toState } = await import('../server/src/switchbot.ts');
const { parseVoice, parseExtras, parsePhrase, parseStatus, completeCommand, parseWebSearch } = await import('../web/js/voice.js');
const { parseTavily, webSearchScope } = await import('../server/src/websearch.ts');
const model = await import('../shared/model.js');
const { remoteKind } = model;

let failures = 0;
async function test(name, body) {
  try {
    await body();
    console.log(`ok   ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL ${name}\n     ${e.message.split('\n').join('\n     ')}`);
  }
}

const { createHash, createCipheriv } = await import('node:crypto');
const md5 = (s) => createHash('md5').update(s).digest('hex');

await test('the QR code of the sign-in to Tuya is the one a reference encoder draws', async () => {
  const { qrRows } = await import('../server/src/qr.ts');
  const rows = qrRows('tuyaSmart--qrLogin?token=AY1234567890abcdefghijklmnopqrstuv');
  assert.equal(rows.length, 33);
  // Checked module by module against the qrcode package (byte mode, level L, mask 0).
  assert.equal(md5(rows.join('|')), 'c44890a340fa6955def3ba7513aa9851');
});

await test('the MQTT packets of Meross are framed as MQTT 3.1.1 wants', async () => {
  const m = await import('../server/src/mqtt.ts');
  assert.equal(m.encodeConnect('app:x', 'u', 'p', 30).toString('hex'), '101700044d51545404c2001e00056170703a78000175000170');
  const read = m.readPacket(m.encodePublish('/a/b', Buffer.from('hi'), 1, 7));
  assert.deepEqual([read.used, m.readPublish(read.packet).topic, m.readPublish(read.packet).id, m.readPublish(read.packet).payload.toString()], [12, '/a/b', 7, 'hi']);
  assert.equal(m.readPacket(Buffer.from([0x30, 0x80])), null);
});

await test('Meross: signed calls, devices and states as its app has them', async () => {
  const meross = await import('../server/src/meross.ts');
  const body = meross.signedBody({}, 1700000000000, 'ABCDEFGHIJKLMNOP');
  assert.equal(body.params, 'e30=');
  assert.equal(body.sign, md5('23x17ahWarFH6w29' + '1700000000000' + 'ABCDEFGHIJKLMNOP' + 'e30='));
  const msg = meross.envelope({ key: 'k', userid: '1' }, '/app/1-a/subscribe', 'u1', 'GET', 'Appliance.System.All', {}, 1700000000);
  assert.equal(msg.header.sign, md5(`${msg.header.messageId}k1700000000`));
  const plug = meross.toDevices({ uuid: 'p', devName: 'Presa', channels: [{}] }, { toggle: 'togglex', light: null, hub: false });
  assert.deepEqual(plug.map((d) => [d.entityId, d.category]), [['p', 'SMARTPLUG']]);
  const strip = meross.toDevices({ uuid: 's', devName: 'Ciabatta', channels: [{}, { devName: 'TV' }, {}] }, { toggle: 'togglex', light: null, hub: false });
  assert.deepEqual(strip.map((d) => [d.entityId, d.name]), [['s.1', 'TV'], ['s.2', 'Ciabatta 2']]);
  const lamp = meross.toDevices({ uuid: 'l', devName: 'Lampada' }, { toggle: 'togglex', light: 5, hub: false })[0];
  assert.deepEqual([lamp.category, lamp.hasBrightness, lamp.hasColor, lamp.hasColorTemperature], ['LIGHT', true, true, false]);
  assert.deepEqual(meross.abilitiesOf({ 'Appliance.Control.Toggle': {}, 'Appliance.Control.Light': { capacity: 6 } }), { toggle: 'toggle', light: 6, hub: false });
  const all = { all: { digest: { togglex: [{ channel: 0, onoff: 0 }, { channel: 1, onoff: 1 }], light: { capacity: 5, rgb: 0xff0000, luminance: 40 } } } };
  assert.deepEqual([meross.toState(all, 1).power, meross.toState(all, 0).power, meross.toState(all, 0).colorName, meross.toState(all, 0).brightness], [true, false, 'red', 40]);
  const white = meross.toState({ all: { digest: { light: { capacity: 6, temperature: 90, onoff: 1 } } } }, 0);
  assert.deepEqual([white.power, white.colorName], [true, 'cool_white']);
  const sensor = meross.sensorState({ all: [{ id: 'x1', temperature: { latest: 215 }, humidity: { latest: 487 }, online: { status: 1 } }] }, 'x1');
  assert.deepEqual([sensor.temperature, sensor.humidity, sensor.reachable], [21.5, 49, true]);
  assert.equal(meross.sensorState({ all: [] }, 'x1').reachable, false);
  assert.deepEqual(meross.toSensors('h', [{ subDeviceId: 'x1', subDeviceType: 'ms100', subDeviceName: 'Sala' }, { subDeviceId: 'v', subDeviceType: 'mts100v3' }]).map((d) => d.entityId), ['h#x1']);
});

await test('Tuya: requests signed and sealed as the SDK of Home Assistant does', async () => {
  const tuya = await import('../server/src/tuya.ts');
  const { headers, secret } = tuya.signing('rid-1', 'refresh', 'access', 1700000000000, ['ENC']);
  const hashKey = md5('rid-1refresh');
  assert.equal(secret.length, 16);
  assert.equal(headers['X-sign'], (await import('node:crypto')).createHmac('sha256', hashKey)
    .update('X-appKey=HA_3y9q4ak7g4ephrvke||X-requestId=rid-1||X-time=1700000000000||X-token=accessENC').digest('hex'));
  // What the cloud sends back: the raw nonce, the cipher text and the tag in one base64 block.
  const nonce = Buffer.from('ABCDEFGHJKMN');
  const cipher = createCipheriv('aes-128-gcm', Buffer.from(secret), nonce);
  const sealed = Buffer.concat([nonce, cipher.update('{"ok":1}'), cipher.final(), cipher.getAuthTag()]).toString('base64');
  assert.equal(tuya.decrypt(sealed, secret), '{"ok":1}');
  assert.ok(tuya.encrypt('x', secret, 'ABCDEFGHJKMN').startsWith(Buffer.from('ABCDEFGHJKMN').toString('base64')));
  const status = [{ code: 'switch_led', value: true }, { code: 'bright_value_v2', value: 505 }, { code: 'work_mode', value: 'white' },
    { code: 'temp_value_v2', value: 1000 }, { code: 'colour_data_v2', value: '{"h":0,"s":1000,"v":1000}' }];
  const spec = tuya.specOf(status, { functions: [{ code: 'bright_value_v2', values: '{"min":10,"max":1000,"scale":0,"step":1}' }] });
  const lamp = tuya.toDevice({ id: 'l1', name: 'Lampada', category: 'dj' }, spec);
  assert.deepEqual([lamp.category, lamp.hasPower, lamp.hasBrightness, lamp.hasColor, lamp.hasColorTemperature], ['LIGHT', true, true, true, true]);
  const st = tuya.toState(status, spec);
  assert.deepEqual([st.power, st.brightness, st.colorName], [true, 50, 'cool_white']);
  const red = tuya.toState([...status.slice(0, 2), { code: 'work_mode', value: 'colour' }, status[4]], spec);
  assert.equal(red.colorName, 'red');
  assert.deepEqual(tuya.hsv('#FF0000', true), { h: 0, s: 1000, v: 1000 });
  const sensorStatus = [{ code: 'va_temperature', value: 215 }, { code: 'va_humidity', value: 48 }];
  const sensorSpec = tuya.specOf(sensorStatus, null);
  assert.equal(tuya.toDevice({ id: 's1', category: 'wsdcg' }, sensorSpec).isSensor, true);
  assert.deepEqual([tuya.toState(sensorStatus, sensorSpec).temperature, tuya.toState(sensorStatus, sensorSpec).humidity], [21.5, 48]);
  assert.equal(tuya.toDevice({ id: 'c1', category: 'sp' }, tuya.specOf([{ code: 'basic_flip', value: true }], null)), null);
});

await test('the devices of SwitchBot are read as the app shows them', async () => {
  assert.equal(toDevice({ deviceId: 'h', deviceType: 'Hub Mini' }), null);
  const bulb = toDevice({ deviceId: 'b1', deviceName: 'Lampada', deviceType: 'Color Bulb' });
  assert.deepEqual([bulb.category, bulb.hasPower, bulb.hasBrightness, bulb.hasColor, bulb.hasColorTemperature], ['LIGHT', true, true, true, true]);
  const meter = toDevice({ deviceId: 'm1', deviceType: 'Meter' });
  assert.deepEqual([meter.name, meter.isSensor, meter.hasPower], ['Meter', true, false]);
  assert.equal(toDevice({ deviceId: 'p', deviceType: 'Plug Mini (EU)' }).category, 'SMARTPLUG');
  const st = toState({ power: 'on', brightness: 40, color: '255:0:0', temperature: 21.5, humidity: 48.7 });
  assert.deepEqual([st.power, st.brightness, st.colorName, st.temperature, st.humidity, st.reachable], [true, 40, 'red', 21.5, 48, true]);
  assert.equal(toState({ onlineStatus: 'offline' }).reachable, false);
});

await test('requests are signed as SwitchBot asks', async () => {
  assert.equal(await switchBotSign('token-abc', 'secret-key', '1700000000000', 'nonce-1'),
    'BDFQNBEJWKVP6RHVWLYOXD4M48GPWYEFZM1IASZBWIY=');
});

await test('remotes learnt by hand are told apart', () => {
  assert.equal(remoteKind({ type: 'TV' }), 'TV');
  assert.equal(remoteKind({ type: 'DIY TV' }), 'TV');
  assert.equal(remoteKind({ type: 'DIY Air Conditioner' }), 'AIR_CONDITIONER');
  assert.equal(remoteKind({ type: 'Others' }), 'CUSTOM');
  assert.equal(remoteKind({ type: 'Fan' }), 'OTHER');
});

const device = (id, name, room, hasPower = true) =>
  ({ applianceId: id, entityId: `e${id}`, name, category: 'LIGHT', room, hasPower, hasBrightness: false, isSensor: !hasPower });
const devices = [
  device('1', 'Luce cucina', 'Cucina'),
  device('2', 'Presa forno', 'Cucina'),
  device('3', 'Stufa', 'Salotto'),
  device('4', 'Lampada', 'Salotto'),
  device('5', 'Termometro', 'Salotto', false),
  device('6', 'Stufa bagno', 'Bagno'),
  device('7', 'Luce', 'Studio'),
];
const run = (...heard) => parseVoice(heard, devices);
const ran = (result) => {
  assert.equal(result.type, 'run');
  return result.command;
};
const asked = (result) => {
  assert.equal(result.type, 'ask');
  return result.options;
};

await test('the other names of a room count as its name', () => {
  const aliases = { Studio: ['camera Flavio'] };
  assert.equal(ran(parseVoice(['accendi la luce in camera Flavio'], devices, aliases)).devices[0].name, 'Luce');
  assert.equal(asked(parseVoice(['spegni tutto in camera Flavio'], devices, aliases))[0].room, 'Studio');
});
await test('more devices in one sentence', () => {
  const home = [['a', 'Plafoniera', 'Camera di Flavio'], ['b', 'Monitor', 'Camera di Flavio'], ['c', 'Portatile lavoro', 'Camera di Flavio'], ['d', 'Plafoniera', 'Salotto']]
    .map(([applianceId, name, room]) => ({ applianceId, name, room, hasPower: true }));
  const on = ran(parseVoice(['accendi portatile lavoro e plafoniera in camera di Flavio'], home));
  assert.deepEqual(on.devices.map((d) => d.applianceId), ['c', 'a']);
  assert.equal(on.on, true);
  const off = ran(parseVoice(['spegni plafoniera, monitor e portatile lavoro in camera di Flavio'], home));
  assert.deepEqual(off.devices.map((d) => d.applianceId), ['a', 'b', 'c']);
  assert.equal(off.on, false);
  const mixed = parseVoice(['accendi plafoniera e spegni stufa elettrica in camera di Flavio'],
    [...home, { applianceId: 'e', name: 'Stufa elettrica', room: 'Camera di Flavio', hasPower: true }]);
  assert.deepEqual([mixed.command.on, mixed.command.devices.map((d) => d.applianceId)], [true, ['a']]);
  assert.deepEqual(mixed.more.map((c) => [c.on, c.devices.map((d) => d.applianceId)]), [[false, ['e']]]);
  assert.equal(parseVoice(['spegni plafoniera e monitor'], home).type, 'ask');
});
await test('questions about what is on are told apart from commands', () => {
  const home = [['a', 'Plafoniera', 'Camera di Flavio'], ['b', 'Monitor', 'Camera di Flavio'], ['d', 'Plafoniera', 'Salotto']]
    .map(([applianceId, name, room]) => ({ applianceId, name, room, hasPower: true }));
  const one = parseStatus(['la plafoniera in camera di Flavio è accesa?'], home);
  assert.deepEqual([one.single, one.devices.map((d) => d.applianceId), one.ending], [true, ['a'], 'a']);
  const room = parseStatus(['quali dispositivi sono accesi in camera di Flavio?'], home);
  assert.deepEqual([room.single, room.room, room.devices.length], [false, 'Camera di Flavio', 2]);
  const all = parseStatus(['quali dispositivi sono accesi in casa?'], home);
  assert.deepEqual([all.room, all.devices.length], [null, 3]);
  assert.equal(parseStatus(['what is on?'], home).devices.length, 3);
  assert.equal(parseStatus(['is the monitor on?'], home).devices[0].applianceId, 'b');
  assert.equal(parseStatus(['la plafoniera è accesa?'], home), null);
  assert.equal(parseStatus(['accendi la plafoniera in salotto'], home), null);
  assert.equal(parseStatus(['spegni la luce accesa'], home), null);
});
await test('exact name runs at once', () => {
  const command = ran(run('accendi la lampada'));
  assert.equal(command.devices[0].name, 'Lampada');
  assert.equal(command.on, true);
});
await test('switches off', () => {
  const command = ran(run('Spegni la presa del forno, per favore'));
  assert.equal(command.devices[0].name, 'Presa forno');
  assert.equal(command.on, false);
});
await test('accents and plurals do not matter', () => {
  assert.equal(ran(run('Accèndi le luci della cucina')).devices[0].name, 'Luce cucina');
});
await test('shorter name wins when said alone', () => assert.equal(ran(run('spegni la stufa')).devices[0].name, 'Stufa'));
await test('room tells apart devices with the same name', () => {
  assert.equal(ran(run('accendi la luce in studio')).devices[0].name, 'Luce');
});
await test('partial name asks', () => assert.equal(asked(run('accendi il forno'))[0].devices[0].name, 'Presa forno'));
await test('whole room always asks', () => {
  const options = asked(run('spegni tutto in salotto'));
  assert.equal(options[0].room, 'Salotto');
  assert.deepEqual(options[0].devices.map((d) => d.name), ['Stufa', 'Lampada']);
});
await test('sensors are never switched', () => assert.equal(run('accendi il termometro').type, 'unknown'));
await test('no verb is not a command', () => assert.equal(run('la lampada').type, 'unknown'));
await test('unknown device is not a command', () => assert.equal(run('accendi la lavatrice').type, 'unknown'));
await test('better guess of the recognizer wins', () => {
  assert.equal(ran(run('accendi la rampa', 'accendi la lampada')).devices[0].name, 'Lampada');
});
await test('custom devices and remotes are understood by their whole name', () => {
  const macros = [['m1', 'Postazione'], ['m2', 'Buonanotte casa']];
  const remotes = [['r1', 'TV Salotto']];
  assert.deepEqual(parseExtras(['esegui la postazione'], macros, remotes), { type: 'run', macroId: 'm1' });
  assert.deepEqual(parseExtras(['avvia buonanotte', 'avvia buonanotte casa'], macros, remotes), { type: 'run', macroId: 'm2' });
  assert.deepEqual(parseExtras(['Spegni la TV del salotto'], macros, remotes), { type: 'remote', remoteId: 'r1', on: false });
  assert.deepEqual(parseExtras(['turn on the tv salotto'], macros, remotes), { type: 'remote', remoteId: 'r1', on: true });
  assert.equal(parseExtras(['spegni postazione'], macros, remotes), null);
  assert.equal(parseExtras(['accendi la tv'], macros, remotes), null);
  const groups = [['g1', 'Gruppo sera']];
  assert.deepEqual(parseExtras(['accendi gruppo sera'], macros, remotes, groups), { type: 'group', groupId: 'g1', on: true });
  assert.deepEqual(parseExtras(['spegni il gruppo sera'], macros, remotes, groups), { type: 'group', groupId: 'g1', on: false });
  assert.equal(parseExtras(['esegui gruppo sera'], macros, remotes, groups), null);
});
await test('voice phrases are understood whole and alone', () => {
  const phrases = [['m1', ['Buonanotte', 'vado a letto']], ['m2', ['Esco di casa']]];
  assert.equal(parsePhrase(['buonanotte!'], phrases), 'm1');
  assert.equal(parsePhrase(['Alexa, vado a letto'], phrases), 'm1');
  assert.equal(parsePhrase(['esco casa', 'esco di casa'], phrases), 'm2');
  assert.equal(parsePhrase(['buonanotte a tutti quanti'], phrases), null);
  assert.equal(parsePhrase([''], phrases), null);
});
await test('english is understood too', () => {
  const command = ran(run('turn off the Lampada, please'));
  assert.equal(command.devices[0].name, 'Lampada');
  assert.equal(command.on, false);
  assert.equal(asked(run('turn on everything in the Salotto'))[0].room, 'Salotto');
});

// 14 October 2026 is a Wednesday.
const at = (day, hour, minute) => new Date(2026, 9, day, hour, minute).getTime();
const SATURDAY = 7;
const SUNDAY = 1;
const WEDNESDAY = 4;
await test('later today is today', () => assert.equal(model.nextTime(16, 0, [], at(14, 9, 30)), at(14, 16, 0)));
await test('a time already passed is tomorrow', () => {
  assert.equal(model.nextTime(8, 0, [], at(14, 9, 30)), at(15, 8, 0));
  assert.equal(model.nextTime(9, 30, [], at(14, 9, 30)), at(15, 9, 30));
});
await test('only the chosen days count', () => {
  assert.equal(model.nextTime(16, 0, [SATURDAY, SUNDAY], at(14, 9, 30)), at(17, 16, 0));
  assert.equal(model.nextTime(16, 0, [SATURDAY, SUNDAY], at(17, 16, 0)), at(18, 16, 0));
  assert.equal(model.nextTime(8, 0, [WEDNESDAY], at(14, 9, 30)), at(21, 8, 0));
});

const state = (values) => ({ ...model.emptyState(), ...values });
const automation = (trigger, threshold = 0) => ({ trigger, threshold });
await test('a threshold holds only past it', () => {
  const hot = automation(model.TRIGGER_TEMPERATURE_ABOVE, 25);
  assert.equal(model.holds(hot, state({ temperature: 25.1 })), true);
  assert.equal(model.holds(hot, state({ temperature: 25 })), false);
  const cold = automation(model.TRIGGER_TEMPERATURE_BELOW, 18);
  assert.equal(model.holds(cold, state({ temperature: 17.5 })), true);
  assert.equal(model.holds(cold, state({ temperature: 18.5 })), false);
  assert.equal(model.holds(automation(model.TRIGGER_HUMIDITY_ABOVE, 60), state({ humidity: 61 })), true);
});
await test('it is ready again only well clear of the threshold', () => {
  const hot = automation(model.TRIGGER_TEMPERATURE_ABOVE, 25);
  assert.equal(model.cleared(hot, state({ temperature: 24.9 })), false);
  assert.equal(model.cleared(hot, state({ temperature: 24.6 })), true);
});
await test('switching is waited for too', () => {
  assert.equal(model.holds(automation(model.TRIGGER_ON), state({ power: true })), true);
  assert.equal(model.cleared(automation(model.TRIGGER_ON), state({ power: false })), true);
  assert.equal(model.holds(automation(model.TRIGGER_OFF), state({ power: false })), true);
});
await test('what is not known says nothing', () => {
  const hot = automation(model.TRIGGER_TEMPERATURE_ABOVE, 25);
  assert.equal(model.holds(hot, state({})), null);
  assert.equal(model.holds(hot, state({ temperature: 30, reachable: false })), null);
  assert.equal(model.holds(automation(model.TRIGGER_ON), state({})), null);
});
await test('strings are formatted as on Android', async () => {
  const { str, plural } = await import('../shared/i18n.js');
  assert.equal(str('on_brightness', 40), 'Acceso · 40%');
  assert.equal(plural('devices', 1), '1 dispositivo');
  assert.equal(plural('devices', 3), '3 dispositivi');
  assert.equal(model.countdown(26 * 3600_000), str('countdown_days', 1, 2));
  assert.equal(model.statusText({ isSensor: true }, state({ temperature: 21.46, humidity: 50 })), '21,5° · 50%');
});

const { createBackup, parseBackup } = await import('../shared/backup.js');
await test('portable backup carries automations and schedules without account or PIN', () => {
  const action = { type: 'power', target: '1', value: 'off', custom: false };
  const s = { favorites: ['1'], schedules: [{ id: 's', action, at: at(20, 18, 0), hour: 18, minute: 0, days: [2, 4], enabled: true }],
    automations: [{ id: 'a', device: '5', trigger: 'temperatureAbove', threshold: 25, action, enabled: true }],
    monitor: { enabled: true, pin: 'not-portable', monitorPin: 'not-portable' }, refreshToken: 'not-portable' };
  const backup = parseBackup(JSON.stringify(createBackup(s, { token: 'test-token', secret: 'test-secret' })));
  assert.deepEqual(backup.schedules[0].days, [2, 4]);
  assert.equal(backup.automations[0].action.target, '1');
  assert.equal(backup.switchBot.secret, 'test-secret');
  assert.equal(backup.refreshToken, undefined);
  assert.equal(backup.monitor.pin, undefined);
  assert.equal(backup.monitor.monitorPin, undefined);
  assert.equal(s.monitor.pin, 'not-portable');
});
await test('old v1 backups remain readable and malformed schedules fail before restore', () => {
  assert.equal(parseBackup('{"app":"hommaterial","version":1,"favorites":["1"]}').favorites[0], '1');
  assert.throws(() => parseBackup('{"app":"hommaterial","version":2}'));
  assert.throws(() => parseBackup('{"app":"hommaterial","version":1,"schedules":[null]}'));
  assert.throws(() => parseBackup('{"app":"hommaterial","version":1,"macros":[{"steps":[{"type":"macro","target":"self","value":""}]}]}'));
});
await test('the LG TVs of an Android backup come back out of the web unchanged', () => {
  const tv = { id: 'lg:1', name: 'Sala', host: '192.168.1.20', key: 'k', pin: 'p', macs: ['a8:23:fe:01:02:03'], apps: { netflix: 'Netflix' } };
  const backup = parseBackup(JSON.stringify(createBackup({ lgTvs: [tv] })));
  assert.deepEqual(backup.lgTvs, [tv]);
  assert.equal(createBackup({}).lgTvs, undefined);
  assert.throws(() => parseBackup('{"app":"hommaterial","version":1,"lgTvs":{}}'));
  assert.throws(() => parseBackup('{"app":"hommaterial","version":1,"lgTvs":[{"id":"abc","host":"x"}]}'));
});

const { selectBackup, BACKUP_SECTIONS, tileSpan } = await import('../shared/backup.js');
await test('import custom devices and groups without changing favorites, credentials or runtime choices', () => {
  const local = createBackup({ favorites: ['local'], groups: [], macros: [], tileSpans: { local: 2 }, schedules: [], monitor: { enabled: false } }, { token: 'local' });
  const incoming = createBackup({ favorites: ['group:g'], groups: [{ id: 'g', name: 'Luci', devices: ['1'] }], macros: [{ id: 'm', steps: [] }], monitor: { enabled: true } }, { token: 'incoming' });
  const merged = selectBackup(local, incoming, ['macros', 'groups']);
  assert.equal(merged.groups[0].id, 'g'); assert.equal(merged.macros[0].id, 'm');
  for (const key of ['favorites', 'tileSpans', 'schedules', 'monitor', 'switchBot']) assert.deepEqual(merged[key], local[key]);
  merged.groups[0].name = 'Changed'; assert.equal(incoming.groups[0].name, 'Luci');
  assert.deepEqual(selectBackup(local, incoming, []), local);
  assert.deepEqual(selectBackup(local, { app: 'hommaterial', version: 1 }, BACKUP_SECTIONS.map(([id]) => id)), local);
});
await test('favorite groups appear at the top and on their own favorites page', () => {
  const s = { devices: [{ applianceId: '1', name: 'Lampada', hasPower: true, room: 'Sala' }], rooms: {}, roomList: [], hidden: [], hiddenRemotes: [],
    groups: [{ id: 'g', name: 'Luci', devices: ['1'] }], macros: [], remotes: [], favorites: ['group:g'], monitor: { enabled: false }, order: {} };
  assert(model.availablePages(s).includes(model.PAGE_FAVORITES));
  assert.equal(model.homeSections(model.PAGE_ALL, s)[0].entries[0].id, 'group:g');
  const favorites = model.homeSections(model.PAGE_FAVORITES, s);
  assert.equal(favorites.length, 1); assert.equal(favorites[0].entries[0].id, 'group:g');
  assert(model.homeSections(model.PAGE_ALL, s).some((section) => section.key === 'groups'));
  assert.deepEqual(model.pagePicks(s, model.PAGE_FAVORITES).map((p) => p.key), ['g']);
  s.monitor = { enabled: true, only: { favorites: [] } };
  assert.equal(model.homeSections(model.PAGE_FAVORITES, s).length, 0);
});
await test('portable tile widths default to one and shrink to fit a single column', () => {
  const backup = parseBackup(JSON.stringify(createBackup({ tileSpans: { 'group:g': 2, '1': 1 } })));
  assert.equal(tileSpan(backup.tileSpans, 'group:g', 4), 2);
  assert.equal(tileSpan(backup.tileSpans, 'group:g', 1), 1);
  assert.equal(tileSpan({}, 'missing', 4), 1);
  assert.equal(tileSpan({ bad: 999 }, 'bad', 4), 1);
});


const lg = await import('../server/src/lgtv.ts');

await test('the commands of the app become those of webOS', () => {
  assert.deepEqual(lg.webOsAction('turnOn'), { wake: true });
  assert.deepEqual(lg.webOsAction('volumeAdd'), { call: 'ssap://audio/volumeUp' });
  assert.deepEqual(lg.webOsAction('setMute'), { key: 'MUTE' });
  assert.deepEqual(lg.webOsAction('SetChannel', '12'), { call: 'ssap://tv/openChannel', payload: { channelNumber: '12' } });
  assert.equal(lg.webOsAction('SetChannel', 'x'), null);
  assert.equal(lg.webOsAction('setVolume', '101'), null);
  assert.deepEqual(lg.webOsAction('app:netflix'), { call: 'ssap://system.launcher/launch', payload: { id: 'netflix' } });
  assert.deepEqual(lg.webOsAction('input:HDMI_1'), { call: 'ssap://tv/switchInput', payload: { inputId: 'HDMI_1' } });
  assert.deepEqual(lg.webOsAction('key:RED'), { key: 'RED' });
  assert.equal(lg.webOsAction('key:red'), null);
  assert.equal(lg.webOsAction('bogus'), null);
});

await test('only the difference of the text goes to the TV', () => {
  assert.deepEqual(lg.webOsTyping('', 'ciao'), [{ call: 'ssap://com.webos.service.ime/insertText', payload: { text: 'ciao', replace: 0 } }]);
  assert.deepEqual(lg.webOsTyping('ciao', 'cia mondo').map((c) => c.payload), [{ count: 1 }, { text: ' mondo', replace: 0 }]);
  assert.deepEqual(lg.webOsTyping('a😀', 'a'), [{ call: 'ssap://com.webos.service.ime/deleteCharacters', payload: { count: 1 } }]);
  assert.deepEqual(lg.webOsTyping('same', 'same'), []);
});

await test('the search finds LG TVs and their names', () => {
  const answer = 'HTTP/1.1 200 OK\r\nST: urn:lge-com:service:webos-second-screen:1\r\nDLNADeviceName.lge.com: TV%20Sala\r\n\r\n';
  assert.deepEqual(lg.parseSsdp(answer, '192.168.1.5'), { host: '192.168.1.5', name: 'TV Sala' });
  assert.equal(lg.parseSsdp('HTTP/1.1 200 OK\r\nST: other\r\n\r\n', 'x'), null);
  assert.equal(lg.parseSsdp('NOTIFY * HTTP/1.1\r\n', 'x'), null);
});

await test('the magic packet wakes the right address', () => {
  const packet = lg.wakeOnLanPacket('aa:bb:cc:dd:ee:ff');
  assert.equal(packet.length, 102);
  assert.deepEqual([...packet.subarray(0, 6)], [255, 255, 255, 255, 255, 255]);
  assert.deepEqual([...packet.subarray(96)], [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
  assert.throws(() => lg.wakeOnLanPacket('nope'));
});

const ai = await import('../server/src/assistant.ts');

await test('the answer of the model is found in its words', () => {
  assert.deepEqual(ai.extractJson('<think>hmm {"no":1}</think>Ecco: {"text":"accendi TV Flavio"} fine'), { text: 'accendi TV Flavio' });
  assert.equal(ai.extractJson('nothing'), null);
});

const { withUser } = await import('../server/src/db.ts');

await test('what came from Alexa goes once, the remotes and the other choices stay', async () => {
  const db = await import('../server/src/db.ts');
  withUser(99, () => {
    db.setMeta('alexa_refresh', '"token"');
    db.setMeta('language', 'it');
    db.edit({ devices: [{ applianceId: 'AAA' }], rooms: { AAA: 'Cucina' }, remotes: [{ id: 'r1' }], weather: { name: 'Roma' } });
    db.record('AAA', 20, 50);
    db.forgetAlexa();
    assert.deepEqual([db.get('devices'), db.get('rooms'), db.readings('AAA')], [[], {}, []]);
    assert.deepEqual([db.get('remotes'), db.get('weather')], [[{ id: 'r1' }], { name: 'Roma' }]);
    assert.deepEqual([db.getMeta('alexa_refresh'), db.getMeta('language'), db.getMeta('alexa_gone')], [null, 'it', '1']);
    // Once only: the devices of the services linked later stay.
    db.edit({ devices: [{ applianceId: 'switchbot:p1' }] });
    db.forgetAlexa();
    assert.equal(db.get('devices').length, 1);
  });
});

await test('the assistant knows the home by short ids and asks only about what exists', () => {
  withUser(1, () => {
    const catalog = new ai.Catalog({
      devices: [device('1', 'TV Flavio', 'Camera'), device('2', 'Sensore', 'Salotto', false)],
      groups: [{ id: 'g', name: 'Tutto', devices: ['1'] }],
      macros: [{ key: 'macro:m', name: 'Postazione', room: null }],
      remotes: [{ id: 'lg:x', key: 'remote:lg:x', name: 'TV Sala', type: 'LG webOS', room: 'Sala', keys: [{ command: 'key:RED', label: 'Rosso' }] }],
    });
    assert.match(catalog.names(), /"TV Flavio" \(device, in "Camera"\)/);
    assert.doesNotMatch(catalog.names(), /Sensore/);
    assert.match(catalog.describe(false), /r1: remote "TV Sala" in "Sala", LG TV; keys: key:RED=Rosso \[NEW\]/);
    const questions = ai.parseQuestions({ questions: [{ target: 'd1', question: 'Chi?' }, { target: 'r1/F1', question: 'Tasto?' }, { target: 'z9', question: 'No' }] }, catalog);
    assert.deepEqual(questions.map((q) => q.target), ['1', 'remote:lg:x']);
  });
});

await test('the agent keeps only what names things of the home, by their key', () => {
  withUser(1, () => {
    const catalog = new ai.Catalog({
      devices: [
        { applianceId: 'lamp', name: 'Lampada', hasPower: true, category: 'LIGHT' },
        { applianceId: 'temp', name: 'Termometro', isSensor: true, category: 'SENSOR' },
      ],
      groups: [{ id: 'g', name: 'Sera', devices: ['lamp'] }],
      macros: [{ key: 'macro:m', name: 'Notte' }],
      remotes: [],
    });
    const plan = ai.parseAgent({ reply: 'Ok', actions: [
      { do: 'power', target: 'g1', on: false }, { do: 'power', target: 'd2' }, { do: 'later', target: 'd1', on: false, minutes: 20 },
      { do: 'automation', sensor: 'd2', when: 'temperatureAbove', threshold: 26, target: 'm1' }, { do: 'run', target: 'd1' },
      { do: 'list', list: 'Spesa', items: ['uova', ' '] }, { do: 'event', title: 'Dentista', start: '2026-11-12T15:00' },
    ] }, catalog);
    assert.deepEqual(plan.actions.map((a) => [a.do, a.key ?? a.list ?? a.title]), [
      ['power', 'group:g'], ['later', 'lamp'], ['automation', 'macro:m'], ['list', 'Spesa'], ['event', 'Dentista'],
    ]);
    // The end time wins over minutes; past midnight goes on to the next day.
    assert.equal(ai.parseAgent({ reply: '', actions: [{ do: 'event', title: 'Lavoro', start: '2026-11-15T20:00', end: '22:00', minutes: 60 }] }, catalog).actions[0].minutes, 120);
    assert.equal(ai.eventMinutes('2026-11-15T23:00', '01:00'), 120);
    // What to show: the kinds as they are, the things by their key, nothing unknown (as AssistantTest.kt).
    assert.deepEqual(ai.parseAgent({ reply: '', actions: [], show: ['Weather', 'd2', 'x9', 'd2', 'agenda'] }, catalog).show, ['weather', 'temp', 'agenda']);
    assert.equal(ai.roomNamesLine({ Cameretta: ['camera Flavio'], Vuota: [] }), '\nThe room "Cameretta" is also called "camera Flavio".');
    assert.match(ai.agentPrompt(catalog, '', 'Italian', 'oggi', 'Lists: "Spesa"'), /Answer in Italian\. Now it is oggi\.[\s\S]*d1: device "Lampada"[\s\S]*Lists: "Spesa"$/);
  });
});

const football = await import('../shared/football.js');
const espnTeam = (id, name, extra = {}) => ({ id, displayName: name, shortDisplayName: name, logos: [{ href: `logo${id}` }], ...extra });
const espnMatch = (id, date, state, home, away, scores = [], extra = {}) => ({
  id, date, league: { abbreviation: 'Serie A' },
  competitions: [{ status: { type: { state, shortDetail: state === 'post' ? 'FT' : '' } }, venue: { fullName: 'Stadio' },
    competitors: [
      { homeAway: 'home', team: espnTeam(home[0], home[1]), score: scores[0] == null ? undefined : { displayValue: String(scores[0]) }, winner: extra.homeWins === true },
      { homeAway: 'away', team: espnTeam(away[0], away[1]), score: scores[1] == null ? undefined : { displayValue: String(scores[1]) } },
    ] }],
  ...(extra.timeValid === false ? { timeValid: false } : {}),
});

await test('the teams, the matches and the table of ESPN are read', () => {
  const teams = football.parseTeams({ sports: [{ leagues: [{ teams: [
    { team: espnTeam('2', 'Roma', { color: '990a2c' }) }, { team: espnTeam('1', 'Inter', { color: 'zz' }) },
  ] }] }] });
  assert.deepEqual(teams.map((t) => [t.id, t.name, t.color]), [['1', 'Inter', null], ['2', 'Roma', '#990a2c']]);
  const [m] = football.parseMatches({ events: [espnMatch('9', '2026-11-08T19:45Z', 'post', ['1', 'Inter'], ['2', 'Roma'], [2, 1])] });
  assert.equal(m.home.name, 'Inter');
  assert.equal(m.away.score, '1');
  assert.equal(m.competition, 'Serie A');
  assert.equal(m.venue, 'Stadio');
  const stats = (rank, points) => [{ name: 'rank', value: rank }, { name: 'points', value: points }, { name: 'wins', value: 3 }, { name: 'ties', value: 1 }, { name: 'losses', value: 0 }];
  const table = football.parseTable({ children: [{ standings: { entries: [
    { team: espnTeam('2', 'Roma'), stats: stats(2, 7) },
    { team: espnTeam('1', 'Inter'), stats: stats(1, 10), note: { description: 'Champions League', color: '#81D6AC' } },
  ] } }] });
  assert.deepEqual(table.map((r) => [r.rank, r.name, r.points, r.draws]), [[1, 'Inter', 10, 1], [2, 'Roma', 7, 1]]);
  assert.equal(table[0].zone, 'Champions League');
});

await test('the next match, the last five and how each went', () => {
  const now = Date.parse('2026-11-06T12:00Z');
  const fixtures = football.parseMatches({ events: [
    espnMatch('a', '2026-11-20T19:45Z', 'pre', ['1', 'Inter'], ['3', 'Lazio']),
    espnMatch('b', '2026-11-08T19:45Z', 'pre', ['2', 'Roma'], ['1', 'Inter'], [], { timeValid: false }),
    espnMatch('old', '2026-10-01T19:45Z', 'pre', ['2', 'Roma'], ['1', 'Inter']),
  ] });
  const results = football.parseMatches({ events: [
    espnMatch('r1', '2026-11-01T19:45Z', 'post', ['1', 'Inter'], ['2', 'Roma'], [2, 0]),
    espnMatch('r2', '2026-11-04T19:45Z', 'post', ['3', 'Lazio'], ['1', 'Inter'], [1, 1]),
    espnMatch('r3', '2026-10-20T19:45Z', 'post', ['3', 'Lazio'], ['1', 'Inter'], [1, 1], { homeWins: true }),
  ] });
  const info = football.teamSummary('1', { table: [{ id: '1', rank: 1 }], fixtures, results }, now);
  assert.equal(info.next.id, 'b');
  assert.equal(info.next.timeValid, false);
  assert.deepEqual(info.upcoming.map((m) => m.id), ['a']);
  assert.deepEqual(info.recent.map((m) => m.id), ['r2', 'r1', 'r3']);
  assert.equal(info.standing.rank, 1);
  assert.deepEqual(info.recent.map((m) => football.outcome(m, '1')), ['D', 'W', 'L']);
  assert.equal(football.outcome(fixtures[0], '1'), null);
});

const { matches } = await import('../shared/search.js');
await test('the settings are found by part of a word, a synonym or with a typo', () => {
  const monitor = 'Modalità monitor, tablet, pannello, salvaschermo, luminosità';
  assert.ok(matches('', monitor));
  assert.ok(matches('lumin', monitor));
  assert.ok(matches('luminosita', monitor));
  assert.ok(matches('pannelo', monitor));
  assert.ok(matches('schermo', monitor));
  assert.ok(matches('tablet di casa', 'tablet, casa'));
  assert.ok(!matches('calcio', monitor));
  assert.ok(!matches('tab calcio', monitor));
  assert.ok(matches('squdra', 'Squadra del cuore, calcio'));
});

const views = await import('../shared/lists.js');
await test('lists renamed and joined in the app only', () => {
  const lists = [{ id: 'a', name: 'Spesa', active: 2 }, { id: 'b', name: 'Casa', active: 1 }, { id: 'c', name: 'Lavoro', active: null }];
  let v = views.rename(views.EMPTY_VIEWS, 'c', '  Ufficio ');
  assert.deepEqual(views.applyViews(lists, v).map((l) => l.name), ['Spesa', 'Casa', 'Ufficio']);
  v = views.merge(v, ['b', 'a']);
  const shown = views.applyViews(lists, v);
  assert.deepEqual(shown.map((l) => [l.name, l.active]), [['Casa + Spesa', 3], ['Ufficio', null]]);
  assert.deepEqual(views.members(shown[0].id), ['b', 'a']);
  v = views.rename(v, shown[0].id, 'Tutto');
  assert.equal(views.applyViews(lists, v)[0].name, 'Tutto');
  // A list already joined leaves its old group, which parts once it has one list left.
  v = views.merge(v, ['a', 'c']);
  assert.deepEqual(v.merged, [['a', 'c']]);
  // A list that is gone leaves the group shown as the other list.
  assert.deepEqual(views.applyViews(lists.slice(1), v).map((l) => l.id), ['b', 'c']);
  v = views.split(v, views.viewId(['a', 'c']));
  assert.deepEqual(v.merged, []);
  assert.equal(views.rename(v, 'c', '').names.c, undefined);
  // The order chosen, kept when lists are parted; a list not in it follows.
  v = views.move(views.EMPTY_VIEWS, ['a', 'b', 'c'], 1, 0);
  assert.deepEqual(views.applyViews(lists, v).map((l) => l.id), ['b', 'a', 'c']);
  assert.deepEqual(views.applyViews(lists, { ...v, order: ['c'] }).map((l) => l.id), ['c', 'a', 'b']);
  assert.deepEqual(views.split(v, 'x').order, ['b', 'a', 'c']);
});

await test('the lists for what is to do and to buy as ListViewsTest.kt', () => {
  const todo = { id: 'a1', name: '', type: views.TO_DO }, shopping = { id: 'a2', name: '', type: views.SHOPPING };
  const notion = { id: 'notion:page:1', name: 'Spesa', type: 'NOTION' };
  const lists = [todo, shopping, notion];
  assert.equal(views.defaultOf(lists, views.EMPTY_VIEWS, views.TO_DO), todo);
  assert.equal(views.defaultOf(lists, { shopping: notion.id }, views.SHOPPING), notion);
  assert.equal(views.defaultOf([notion], { shopping: 'gone' }, views.SHOPPING), null);
});

await test('the chat completes names as AutocompleteTest.kt', () => {
  const words = {
    power: ['Luce cucina', 'Lampada', 'TV Flavio', 'Luci salotto'], run: ['Buonanotte', 'Modalità cinema'],
    rooms: ['Cucina', 'Salotto'], lists: ['Spesa', 'Cose da fare'], phrases: ['Buonanotte a tutti'],
    verbs: ['Accendi', 'Spegni', 'Esegui', 'Aggiungi'],
  };
  const labels = (typed) => completeCommand(typed, words).map((c) => c.label);
  assert.deepEqual(labels('a').slice(0, 2), ['Accendi', 'Aggiungi']);
  assert.equal(completeCommand('sp', words)[0].text, 'Spegni ');
  assert.equal(completeCommand('accendi luce c', words)[0].text, 'accendi Luce cucina ');
  assert.equal(labels('spegni fla')[0], 'TV Flavio');
  assert.ok(labels('accendi cuc').includes('Cucina'));
  assert.equal(labels('esegui MODALITA')[0], 'Modalità cinema');
  assert.deepEqual(labels('esegui '), ['Buonanotte', 'Modalità cinema']);
  assert.ok(!labels('spegni ').includes('Buonanotte'));
  assert.deepEqual(labels('aggiungi latte alla lista '), ['Spesa', 'Cose da fare']);
  assert.equal(completeCommand('aggiungi latte alla lista sp', words)[0].text, 'aggiungi latte alla lista Spesa ');
  assert.deepEqual(labels('aggiungi sp'), []);
  assert.equal(labels('buonanotte a')[0], 'Buonanotte a tutti');
  assert.ok(!labels('accendi lampada').includes('Lampada'));
  assert.deepEqual(labels(''), []);
  assert.deepEqual(labels('accendi xyz'), []);
});

await test('web searches are read as WebSearchVoiceTest.kt', () => {
  assert.equal(parseWebSearch(['Cerca su internet chi ha vinto Sanremo']), 'chi ha vinto Sanremo');
  assert.equal(parseWebSearch(['cercami orari del museo online per favore']), 'orari del museo');
  assert.equal(parseWebSearch(['search the web for the best pizza in Rome']), 'the best pizza in Rome');
  assert.equal(parseWebSearch(['cerca la lampada']), null);
  assert.equal(parseWebSearch(['accendi la luce']), null);
});

await test('Tavily replies are read as WebSearchTest.kt', () => {
  const found = parseTavily({ answer: 'Roma', results: [
    { title: 'Capitale', url: 'https://it.wikipedia.org/wiki/Roma', content: 'Roma è la capitale' }, { title: 'x', url: '', content: 'x' }] });
  assert.equal(found.answer, 'Roma');
  assert.equal(found.results.length, 1);
  assert.equal(parseTavily({ answer: null, results: [] }).answer, '');
  assert.deepEqual(webSearchScope('le ultime notizie di oggi'), { topic: 'news', timeRange: 'day' });
  assert.deepEqual(webSearchScope('notizie su Sinner'), { topic: 'news', timeRange: 'week' });
  assert.deepEqual(webSearchScope('chi ha vinto ieri'), { topic: 'general', timeRange: 'week' });
  assert.deepEqual(webSearchScope('chi ha vinto Sanremo'), { topic: 'general', timeRange: null });
});

await test('Claude is the only client the sign-in sends a code to', async () => {
  const { redirectAllowed } = await import('../server/src/mcp.ts');
  assert.ok(redirectAllowed('https://claude.ai/api/mcp/auth_callback'));
  assert.ok(redirectAllowed('https://claude.com/api/mcp/auth_callback'));
  assert.ok(redirectAllowed('http://localhost:33418/callback'));
  assert.ok(!redirectAllowed('https://claude.ai.evil.com/cb'));
  assert.ok(!redirectAllowed('http://claude.ai/cb'));
  assert.ok(!redirectAllowed('not a url'));
});

await test('the tools of Claude see the home as the app and leave the schedules to the server', async () => {
  const db = await import('../server/src/db.ts');
  const { TOOLS } = await import('../server/src/tools.ts');
  const run = (name, args) => db.withUser(77, () => TOOLS.find((t) => t.name === name).run(args));
  const lamp = { applianceId: 'switchbot:1', entityId: '1', name: 'Plafoniera', category: 'LIGHT', room: 'Sala', hasPower: true,
    hasBrightness: true, isSensor: false, hasColor: false, hasColorTemperature: true };
  db.withUser(77, () => db.edit({
    devices: [lamp, { ...lamp, applianceId: 'switchbot:2', name: 'Nascosta' }], hidden: ['switchbot:2'], rooms: { 'switchbot:1': 'Cucina' },
    groups: [{ id: 'g1', name: 'Luci', devices: ['switchbot:1', 'switchbot:2'] }],
    assistantNotes: [{ target: 'switchbot:1', question: '', answer: 'la luce grande' }],
  }));
  const home = await run('get_home', { refresh: false });
  assert.deepEqual(home.devices.map((d) => [d.name, d.room, d.notes]), [['Plafoniera', 'Cucina', 'la luce grande']]);
  const made = await run('create_schedule', { targets: ['group:g1'], on: false, time: '23:30', days: ['mon', 'fri'] });
  // The hidden device of the group is left alone, as in the app.
  assert.equal(made.length, 1);
  assert.deepEqual(made[0].repeats_on, ['mon', 'fri']);
  assert.match(made[0].next, /T23:30:00[+-]\d\d:\d\d$/);
  assert.equal(db.withUser(77, () => db.get('schedules')).length, 1);
  await run('set_timer', { targets: ['switchbot:1'], minutes: 30, on: false });
  assert.ok(db.withUser(77, () => db.get('timers'))['switchbot:1'] > Date.now());
  await assert.rejects(() => run('switch', { targets: ['switchbot:9'], on: true }), /No device/);
});

if (failures) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log('all passed');
