// What an answer of the assistant is about, in cards under its words (ui/Brief.kt): the things of
// the home, the temperatures, the timers. The brief shows them all. Read live from the state.
import { html } from '../lib.js';
import { Icon } from './common.js';
import { str, clock, locale } from '/shared/i18n.js';
import { iconFor } from './home.js';
import * as store from '../store.js';
import { macroKey, remoteKey } from '/shared/model.js';

/** The color of a temperature of a room: cold blue, mild green, warm orange, hot red. */
const warmth = (t) => (t < 17 ? '#4fa3f7' : t < 24 ? '#43b581' : t < 27 ? '#f5a623' : '#e5534b');

function Section({ icon, title, accent, trailing, i, children }) {
  return html`
    <div class="brief-card" style=${`--accent:${accent};--i:${i}`}>
      <div class="brief-head">
        <span class="brief-badge"><${Icon} name=${icon} /></span>
        <span class="title-medium grow">${title}</span>
        ${trailing != null && html`<span class="label-large dim">${trailing}</span>`}
      </div>
      ${children}
    </div>`;
}

/** The brief of the day: every card worth showing. */
export const BriefCards = ({ s }) => html`<${ReplyCards} s=${s} show=${null} />`;

/** The words the reply may show besides the things of the home, as SHOW_KINDS in the server. */
const SHOW_KINDS = ['timers', 'climate'];

/**
 * The cards of [show] (SHOW_KINDS and keys of the home), or everything when null, as in the brief,
 * coming in one after the other. A touch on a thing switches or runs it.
 */
export function ReplyCards({ s, show }) {
  const all = show == null;
  const asked = show ?? [];
  const wants = (kind) => all || asked.includes(kind);
  const devices = s.devices.filter((d) => !s.hidden.includes(d.applianceId));
  const deviceChip = (d) => {
    const st = s.states[d.applianceId];
    const reachable = st?.reachable !== false;
    const lit = reachable && st?.power === true;
    return {
      key: d.applianceId, icon: iconFor(d), name: d.name, lit,
      status: !reachable ? str('brief_unreachable') : str(lit ? 'on' : 'off'),
      onClick: () => store.setPower(d, !lit),
    };
  };
  // The things asked about, each once: a group stands for its devices.
  const keys = [...new Set(asked.filter((it) => !SHOW_KINDS.includes(it))
    .flatMap((key) => s.groups.find((g) => `group:${g.id}` === key)?.devices ?? [key]))];
  const chips = all
    ? devices.filter((d) => d.hasPower).map(deviceChip).sort((a, b) => b.lit - a.lit)
    : keys.map((key) => {
      const device = devices.find((d) => d.applianceId === key && d.hasPower);
      if (device) return deviceChip(device);
      const macro = s.macros.find((m) => macroKey(m.id) === key);
      if (macro) {
        const busy = s.busy.includes(macro.id);
        return { key, icon: 'auto_awesome', name: macro.name, lit: busy, status: str(busy ? 'brief_running' : 'brief_custom'), onClick: () => store.runMacro(macro) };
      }
      const remote = s.remotes.find((r) => remoteKey(r.id) === key && !s.hiddenRemotes.includes(r.id));
      return remote ? { key, icon: 'settings_remote', name: remote.name, lit: true, status: str('brief_remote'), onClick: null } : null;
    }).filter(Boolean);
  const climate = devices.filter((d) => (all || asked.includes('climate') || keys.includes(d.applianceId))
    && typeof s.states[d.applianceId]?.temperature === 'number' && !Number.isNaN(s.states[d.applianceId].temperature));
  const timers = !wants('timers') ? [] : [
    ...Object.entries(s.timers).map(([id, at]) => ({ icon: 'timer', label: s.devices.find((d) => d.applianceId === id)?.name ?? id, at })),
    ...s.schedules.filter((it) => it.enabled).map((it) => ({ icon: 'schedule', label: it.label, at: it.at })),
  ].sort((a, b) => a.at - b.at);
  const on = chips.filter((c) => c.lit).length;
  let i = 0;
  return html`
    <div class="brief">
      ${chips.length > 0 && html`
        <${Section} icon="home" title=${str('brief_home')} accent="#f5a623" i=${i++}
          trailing=${!all ? null : on ? str('brief_on_count', on, chips.length) : str('brief_all_off')}>
          <div class=${`brief-devices ${chips.length === 1 ? 'single' : ''}`}>${chips.map((c) => html`
            <button key=${c.key} class=${`brief-device ${c.lit ? 'on' : ''}`} disabled=${!c.onClick} onClick=${c.onClick}>
              <span class="brief-device-icon"><${Icon} name=${c.icon} filled=${c.lit} /></span>
              <span class="brief-device-text"><span class="label-large ellipsis">${c.name}</span>
                <span class="label-small dim">${c.status}</span></span>
            </button>`)}</div>
        <//>`}
      ${climate.length > 0 && html`
        <${Section} icon="thermostat" title=${str('brief_climate')} accent="#e5534b" i=${i++}>
          ${climate.map((d) => {
            const st = s.states[d.applianceId];
            return html`
              <div key=${d.applianceId} class="brief-climate" style=${`--warmth:${warmth(st.temperature)}`}>
                <${Icon} name="thermostat" />
                <span class="body-large grow ellipsis">${d.name}</span>
                ${st.humidity != null && html`<span class="brief-humidity label-large"><${Icon} name="water_drop" />${st.humidity}%</span>`}
                <span class="title-large tnum brief-temp">${st.temperature.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}°</span>
              </div>`;
          })}
        <//>`}
      ${timers.length > 0 && html`
        <${Section} icon="timer" title=${str('brief_timers')} accent="#8e7cf0" i=${i++}>
          ${timers.map((t, n) => html`
            <div key=${n} class="brief-timer">
              <${Icon} name=${t.icon} />
              <span class="body-large grow ellipsis">${t.label}</span>
              <span class="brief-chip label-large tnum">${clock(t.at)}</span>
            </div>`)}
        <//>`}
    </div>`;
}
