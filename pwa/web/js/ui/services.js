// Linking Alexa on the server, optional: the sign-in happens on the page of Amazon, then the final
// address goes to the server, which keeps only the key it gives (ui/ServicesSettings.kt).
import { html, useEffect, useState } from '../lib.js';
import { Dialog, Field, Setting, ConfirmDialog, Spinner, Chips } from './common.js';
import * as store from '../store.js';
import { str } from '/shared/i18n.js';

/** The national Amazon sites an Alexa account can belong to, as server/src/alexa.ts knows them. */
const MARKETPLACES = ['amazon.it', 'amazon.de', 'amazon.fr', 'amazon.es', 'amazon.co.uk', 'amazon.com'];

export function AlexaSettings({ s }) {
  const [dialog, setDialog] = useState(null);
  return html`
    ${s.alexa.linked
      ? html`
        <${Setting} title=${str('alexa_linked')} text=${s.alexa.marketplace} />
        <${Setting} title=${str('alexa_unlink')} onClick=${() => setDialog('unlink')} />`
      : html`<${Setting} title=${str('alexa_connect')} text=${str('alexa_connect_text')} onClick=${() => setDialog('link')} />`}
    ${dialog === 'link' && html`<${AlexaDialog} onDismiss=${() => setDialog(null)} />`}
    ${dialog === 'unlink' && html`<${ConfirmDialog} title=${str('alexa_unlink')} text=${str('alexa_unlink_text')}
      confirm=${str('alexa_unlink')} onConfirm=${store.disconnectAlexa} onDismiss=${() => setDialog(null)} />`}`;
}

/** The Amazon site, the sign-in page to open in a new tab, then the final address to paste. */
function AlexaDialog({ onDismiss }) {
  const [marketplace, setMarketplace] = useState(MARKETPLACES[0]);
  const [url, setUrl] = useState(null);
  const [landing, setLanding] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // A new attempt for each site: the link is ready before the tap, so no popup blocker stops it.
  useEffect(() => {
    let live = true;
    setUrl(null);
    store.alexaAttempt(marketplace).then((answer) => {
      if (!live) return;
      if (answer.url) setUrl(answer.url);
      else setError(answer.error);
    });
    return () => { live = false; };
  }, [marketplace]);
  const link = async () => {
    setBusy(true);
    const failed = await store.connectAlexa(landing);
    setBusy(false);
    if (failed) setError(failed);
    else onDismiss();
  };
  return html`
    <${Dialog} title=${str('alexa_connect')} onDismiss=${onDismiss} actions=${html`
      <button class="text-btn" onClick=${onDismiss}>${str('cancel')}</button>
      <button class="text-btn" disabled=${busy || !landing.trim()} onClick=${link}>${str('alexa_link')}</button>`}>
      <div class="body-small" style="margin-bottom:12px">${str('alexa_how')}</div>
      <${Chips} title=${str('alexa_marketplace')} choices=${MARKETPLACES.map((m) => [m, m])} selected=${marketplace} onSelect=${setMarketplace} />
      <div style="margin:12px 0">
        ${url
          ? html`<a class="tonal-btn" href=${url} target="_blank" rel="noopener noreferrer">${str('alexa_open')}</a>`
          : html`<${Spinner} />`}
      </div>
      <div class="body-small" style="margin-bottom:12px">${str('alexa_paste_text')}</div>
      <${Field} label=${str('alexa_paste_label')} value=${landing} onInput=${setLanding} error=${error} onEnter=${link} />
      ${busy && html`<${Spinner} />`}
    <//>`;
}
