// Linking the services of the devices that are not SwitchBot: Meross with its email and password,
// Tuya / Smart Life with the QR code to scan in its app (ui/ServicesSettings.kt).
import { html, useState } from '../lib.js';
import { Dialog, Field, Setting, ConfirmDialog, Spinner } from './common.js';
import * as store from '../store.js';
import { str } from '/shared/i18n.js';

/** The QR code the server worked out, drawn from its rows of modules ("1" dark), with its quiet zone. */
export function QrCode({ rows, size = 240 }) {
  const n = rows.length + 8;
  const path = rows.flatMap((row, y) => [...row].map((d, x) => (d === '1' ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  return html`<svg viewBox=${`0 0 ${n} ${n}`} width=${size} height=${size} shape-rendering="crispEdges" role="img"
    aria-label=${str('tuya_scan_title')} style="display:block;margin:8px auto;border-radius:8px">
    <rect width=${n} height=${n} fill="#fff" /><path d=${path} fill="#000" /></svg>`;
}

export function MerossSettings({ s }) {
  const [dialog, setDialog] = useState(null);
  return html`
    ${s.meross.linked
      ? html`
        <${Setting} title=${str('meross_linked')} text=${s.meross.account} />
        <${Setting} title=${str('meross_unlink')} onClick=${() => setDialog('unlink')} />`
      : html`<${Setting} title=${str('meross_connect')} text=${str('meross_connect_text')} onClick=${() => setDialog('link')} />`}
    ${dialog === 'link' && html`<${MerossDialog} onDismiss=${() => setDialog(null)} />`}
    ${dialog === 'unlink' && html`<${ConfirmDialog} title=${str('meross_unlink')} text=${str('meross_unlink_text')}
      confirm=${str('meross_unlink')} onConfirm=${store.disconnectMeross} onDismiss=${() => setDialog(null)} />`}`;
}

function MerossDialog({ onDismiss }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfa, setMfa] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const link = async () => {
    setBusy(true);
    const failed = await store.connectMeross(email, password, mfa);
    setBusy(false);
    if (failed) setError(failed);
    else onDismiss();
  };
  return html`
    <${Dialog} title=${str('meross_connect')} onDismiss=${onDismiss} actions=${html`
      <button class="text-btn" onClick=${onDismiss}>${str('cancel')}</button>
      <button class="text-btn" disabled=${busy || !email.trim() || !password} onClick=${link}>${str('meross_link')}</button>`}>
      <div class="body-small" style="margin-bottom:12px">${str('meross_how')}</div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <${Field} label=${str('meross_email')} value=${email} onInput=${setEmail} type="email" />
        <${Field} label=${str('meross_password')} value=${password} onInput=${setPassword} type="password" />
        <${Field} label=${str('meross_mfa')} value=${mfa} onInput=${setMfa} inputMode="numeric" error=${error} onEnter=${link} />
      </div>
      ${busy && html`<${Spinner} />`}
    <//>`;
}

export function TuyaSettings({ s }) {
  const [dialog, setDialog] = useState(null);
  return html`
    ${s.tuya.linked
      ? html`
        <${Setting} title=${str('tuya_linked')} text=${s.tuya.account} />
        <${Setting} title=${str('tuya_unlink')} onClick=${() => setDialog('unlink')} />`
      : html`<${Setting} title=${str('tuya_connect')} text=${str('tuya_connect_text')} onClick=${() => setDialog('link')} />`}
    ${dialog === 'link' && html`<${TuyaDialog} onDismiss=${() => setDialog(null)} />`}
    ${dialog === 'unlink' && html`<${ConfirmDialog} title=${str('tuya_unlink')} text=${str('tuya_unlink_text')}
      confirm=${str('tuya_unlink')} onConfirm=${store.disconnectTuya} onDismiss=${() => setDialog(null)} />`}`;
}

/** First the user code of the Smart Life app, then the QR code to scan with it, then a check. */
function TuyaDialog({ onDismiss }) {
  const [code, setCode] = useState('');
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const start = async () => {
    setBusy(true);
    setError(null);
    const answer = await store.tuyaQr(code);
    setBusy(false);
    if (Array.isArray(answer)) setRows(answer);
    else setError(answer);
  };
  const check = async () => {
    setBusy(true);
    const linked = await store.tuyaPoll();
    setBusy(false);
    if (linked) onDismiss();
    else setError(str('tuya_not_yet'));
  };
  return html`
    <${Dialog} title=${str(rows ? 'tuya_scan_title' : 'tuya_connect')} onDismiss=${onDismiss} actions=${html`
      <button class="text-btn" onClick=${onDismiss}>${str('cancel')}</button>
      ${rows
        ? html`<button class="text-btn" disabled=${busy} onClick=${check}>${str('tuya_scanned')}</button>`
        : html`<button class="text-btn" disabled=${busy || !code.trim()} onClick=${start}>${str('tuya_show_qr')}</button>`}`}>
      <div class="body-small" style="margin-bottom:12px">${str(rows ? 'tuya_scan_text' : 'tuya_how')}</div>
      ${rows
        ? html`<${QrCode} rows=${rows} />${error && html`<div class="body-small" style="color:var(--error)">${error}</div>`}`
        : html`<${Field} label=${str('tuya_user_code')} value=${code} onInput=${setCode} error=${error} onEnter=${start} />`}
      ${busy && html`<${Spinner} />`}
    <//>`;
}
