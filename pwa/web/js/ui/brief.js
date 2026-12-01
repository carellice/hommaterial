// What an answer of the assistant is about, in cards under its words (ui/Brief.kt): the weather, the
// agenda of today and tomorrow, the things of the home, the temperatures, the timers. The brief shows
// them all. Read live from the state, but the events, which come with the reply.
import { html } from '../lib.js';
import { Icon } from './common.js';
import { str, clock, locale } from '/shared/i18n.js';
import { WeatherHomeCard } from './weather.js';
import { iconFor } from './home.js';
import * as store from '../store.js';
import { macroKey, remoteKey } from '/shared/model.js';

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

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

function Agenda({ events, i }) {
  const now = new Date();
  const today = dayKey(now);
  const tomorrow = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  // An event begun before today is of today.
  const dayOf = (e) => {
    const day = e.allDay ? e.start.slice(0, 10) : dayKey(new Date(e.start));
    return day < today ? today : day;
  };
  const days = [today, tomorrow].map((day) => [day, events
    .filter((e) => dayOf(e) === day)
    .sort((a, b) => (a.allDay === b.allDay ? new Date(a.start) - new Date(b.start) : a.allDay ? -1 : 1))]);
  const total = days.reduce((n, [, list]) => n + list.length, 0);
  return html`
    <${Section} icon="calendar_month" title=${str('brief_agenda')} accent="#4fa3f7" trailing=${total || null} i=${i}>
      ${total === 0 ? html`<div class="body-large dim">${str('brief_no_events')}</div>` : days.map(([day, list], d) => list.length > 0 && html`
        <div key=${day} class=${`brief-day ${d ? 'later' : ''}`}>
          <div class="brief-day-name"><span class="label-large">${str(d ? 'calendar_tomorrow' : 'calendar_today')}</span>
            <span class="label-medium dim">${new Date(`${day}T12:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })}</span></div>
          ${list.map((e) => html`
            <div key=${`${e.id}${e.start}`} class="brief-event">
              <div class="brief-time">${e.allDay
                ? html`<span class="label-small brief-allday">${str('calendar_all_day')}</span>`
                : html`<span class="label-large tnum">${clock(e.start)}</span><span class="label-small tnum dim">${clock(e.end)}</span>`}</div>
              <span class="brief-bar"></span>
              <div class="brief-what"><span class="body-large">${e.title}</span>${e.location && html`<span class="label-medium dim ellipsis">${e.location}</span>`}</div>
            </div>`)}
        </div>`)}
    <//>`;
}

/** The brief of the day: every card worth showing. */
export const BriefCards = ({ s, reply }) => html`<${ReplyCards} s=${s} show=${null} events=${reply.events} />`;

/** The words the reply may show besides the things of the home, as SHOW_KINDS in the server. */
const SHOW_KINDS = ['weather', 'agenda', 'timers', 'climate'];

/**
 * The cards of [show] (SHOW_KINDS and keys of the home), or everything when null, as in the brief,
 * coming in one after the other. A touch on a thing switches or runs it. [events] is the agenda.
 */
export function ReplyCards({ s, show, events }) {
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
      ${wants('weather') && s.weather && html`<div class="brief-in" style=${`--i:${i++}`}><${WeatherHomeCard} s=${s} /></div>`}
      ${wants('agenda') && events && html`<${Agenda} events=${events} i=${i++} />`}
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
