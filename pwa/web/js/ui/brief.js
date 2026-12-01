// The brief of the day in cards, under the words of the assistant (ui/Brief.kt): the weather, the
// agenda of today and tomorrow, what is on at home, the temperatures, the timers. Read live from the
// state, but the events, which come with the reply.
import { html } from '../lib.js';
import { Icon } from './common.js';
import { str, clock, locale } from '/shared/i18n.js';
import { WeatherHomeCard } from './weather.js';
import { iconFor } from './home.js';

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

/** The brief of the day: the cards that are worth showing, coming in one after the other. */
export function BriefCards({ s, reply }) {
  const devices = s.devices.filter((d) => !s.hidden.includes(d.applianceId));
  const lit = (d) => { const st = s.states[d.applianceId]; return st?.reachable !== false && st?.power === true; };
  const switchable = devices.filter((d) => d.hasPower).sort((a, b) => lit(b) - lit(a));
  const climate = devices.filter((d) => typeof s.states[d.applianceId]?.temperature === 'number' && !Number.isNaN(s.states[d.applianceId].temperature));
  const timers = [
    ...Object.entries(s.timers).map(([id, at]) => ({ icon: 'timer', label: s.devices.find((d) => d.applianceId === id)?.name ?? id, at })),
    ...s.schedules.filter((it) => it.enabled).map((it) => ({ icon: 'schedule', label: it.label, at: it.at })),
  ].sort((a, b) => a.at - b.at);
  const on = switchable.filter(lit).length;
  let i = 0;
  return html`
    <div class="brief">
      ${s.weather && html`<div class="brief-in" style=${`--i:${i++}`}><${WeatherHomeCard} s=${s} /></div>`}
      ${reply.events && html`<${Agenda} events=${reply.events} i=${i++} />`}
      ${switchable.length > 0 && html`
        <${Section} icon="home" title=${str('brief_home')} accent="#f5a623" trailing=${on ? str('brief_on_count', on, switchable.length) : str('brief_all_off')} i=${i++}>
          <div class="brief-devices">${switchable.map((d) => {
            const reachable = s.states[d.applianceId]?.reachable !== false;
            return html`
              <div key=${d.applianceId} class=${`brief-device ${lit(d) ? 'on' : ''}`}>
                <span class="brief-device-icon"><${Icon} name=${iconFor(d)} filled=${lit(d)} /></span>
                <span class="brief-device-text"><span class="label-large ellipsis">${d.name}</span>
                  <span class="label-small dim">${!reachable ? str('brief_unreachable') : str(lit(d) ? 'on' : 'off')}</span></span>
              </div>`;
          })}</div>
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
