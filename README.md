<p align="center">
  <img src="docs/icon.png" alt="Icona di Hommaterial" width="128" height="128">
</p>

<h1 align="center">Hommaterial</h1>

<p align="center"><b>Comanda la tua smart home, sul tuo server e senza cedere i tuoi dati.</b></p>

<p align="center">Android · Server di casa (CasaOS) · Gratuita · Open source</p>

<p align="center">
  <a href="https://github.com/carellice/hommaterial/releases/latest" title="Scarica il file APK dall'ultima release"><img src="https://img.shields.io/badge/Android-Scarica_APK-3DDC84?style=for-the-badge&amp;logo=android&amp;logoColor=white" alt="Android — Scarica APK"></a>
  <a href="pwa/README.md"><img src="https://img.shields.io/badge/CasaOS-Installa_sul_server-6750A4?style=for-the-badge" alt="CasaOS — Installa sul server di casa"></a>
</p>

<p align="center"><a href="pwa/README.md">Guida del server di casa</a></p>

Per pubblicare una nuova versione da questo PC usa `release.bat`: [guida al rilascio](RELEASING.md).

<p align="center">
  <a href="docs/video/hommaterial-promo.mp4"><img src="docs/video/anteprima.gif" alt="Presentazione animata di Hommaterial" width="720"></a>
</p>

<p align="center">🎬 Il video di presentazione, con l'audio: <a href="docs/video/hommaterial-promo.mp4"><b>orizzontale 16:9</b></a> · <a href="docs/video/hommaterial-promo-verticale.mp4"><b>verticale 9:16</b></a></p>

Un'app Android nativa, veloce e minimale, open source e attenta alla privacy.
La domotica passa dal **server di casa** che installi tu (per esempio su CasaOS):
lì colleghi i servizi dei tuoi dispositivi (SwitchBot, Meross, Tuya / Smart
Life) e l'app comanda tutto attraverso di lui. Niente Alexa,
niente account Amazon. Senza server l'app funziona lo stesso per liste,
note, calendario, meteo, musica e assistente.

## Indice

**In questa pagina**

- [Uso a proprio rischio](#uso-a-proprio-rischio)
- [Cosa fa](#cosa-fa)
- [Versione web, sul server di casa](#versione-web-sul-server-di-casa)
- [Limiti noti](#limiti-noti)
- [Dati e privacy](#dati-e-privacy)
- [Compilazione](#compilazione)
- [Crediti](#crediti)
- [Licenza](#licenza)

**Server di casa** ([guida completa](pwa/README.md))

- [Perché un server](pwa/README.md#perché-un-server)
- [Installazione su CasaOS](pwa/README.md#installazione-su-casaos)
- [Primo accesso](pwa/README.md#primo-accesso)
- [L'app Android sullo stesso server](pwa/README.md#lapp-android-sullo-stesso-server)
- [Musica](pwa/README.md#musica)
- [Claude](pwa/README.md#claude)
- [Aggiornamenti](pwa/README.md#aggiornamenti)
- [Cosa cambia rispetto all'app Android](pwa/README.md#cosa-cambia-rispetto-allapp-android)
- [Dati e privacy del server](pwa/README.md#dati-e-privacy)
- [Sviluppo](pwa/README.md#sviluppo)

**Altre guide**

- [Release da Windows](RELEASING.md)
- [Porting: dall'app Android al server di casa](pwa/PORTING.md)
- [Crediti e software di terze parti](THIRD_PARTY_NOTICES.md)

---

# ⚠️ ATTENZIONE ⚠️

# USO A PROPRIO RISCHIO

> ## Leggi prima di installare
>
> - **Alcuni servizi usano API non ufficiali.** Per certi produttori il server
>   usa API che non documentano: possono cambiare in qualsiasi momento e
>   l'integrazione può **smettere di funzionare senza preavviso**.
> - **Il server di casa conserva chiavi e token dei servizi collegati.**
>   Proteggilo come proteggi la casa: raggiungibile solo dalla tua rete o da
>   Tailscale. Installa solo build che hai compilato tu o di cui ti fidi.
> - **Comanda dispositivi reali.** Prese, stufe, climatizzatori: un errore
>   dell'app o un tocco sbagliato accende o spegne cose vere in casa tua.
> - **Nessuna garanzia.** Il software è fornito "così com'è", senza garanzie
>   di alcun tipo. Gli autori non rispondono di danni, perdite di dati, blocchi
>   o qualsiasi altra conseguenza derivante dal suo uso.
>
> ## Se non accetti tutto questo, non usare l'app.

---

## Cosa fa

- Mostra i dispositivi dei servizi collegati al server di casa, raggruppati
  per stanza.
- Un tocco accende o spegne.
- Nell'angolo di ogni riquadro un simbolo dice come risponde: se un tocco
  accende e spegne, esegue delle azioni o apre il pannello, e se tenendolo
  premuto si apre il resto. La legenda è in fondo alla lista e nelle
  Impostazioni.
- Dal menu, "Riordina" apre l'elenco dei riquadri di ogni sezione, da mettere
  in ordine con le frecce.
- Nelle Impostazioni, in Aspetto, i dispositivi si mostrano a griglia o a
  elenco.
- La lente in alto cerca i dispositivi mentre si scrive: il primo trovato è
  evidenziato, e Invio lo accende o spegne, esegue un dispositivo
  personalizzato o apre il pannello di un sensore o di un telecomando.
- Tenendo premuto si apre il pannello con accensione, spegnimento esplicito,
  timer, luminosità e colore per le luci che li supportano. Il timer spegne
  oppure accende, a scelta, dopo uno dei tempi già pronti o dopo ore e
  minuti scelti con **Personalizzato…**.
- I timer in corso stanno in una sezione in cima alla lista, con il conto
  alla rovescia, ordinati dal più vicino allo spegnimento.
- I preferiti, anche i gruppi, stanno in cima alla lista.
- Da **Riordina** si sceglie anche la larghezza di ogni riquadro: una o due
  colonne. Su uno schermo stretto si adatta allo spazio disponibile.
- Ogni azione si sente sotto il dito: una vibrazione breve e diversa per
  accensione e spegnimento, per un dispositivo personalizzato eseguito, un
  tasto del telecomando, un timer avviato o un tag NFC scritto, piccoli scatti
  mentre si regola la luminosità, e una vibrazione d'errore quando un comando
  non riesce. Nelle Impostazioni, in Aspetto, si spegne o se ne sceglie
  l'intensità con uno slider, che mentre lo si trascina fa sentire ogni livello.
- Il widget per la schermata Home mostra i dispositivi e i gruppi scelti
  nelle Impostazioni, dove si regolano anche ordine, colonne, dimensione dei
  riquadri, intestazione e sfondo.
- Lo stesso widget si può mettere anche sulla schermata di blocco, dove
  Android lo consente: Android 16 QPR2 e successivi, e i tablet con l'hub
  dei widget.
- Altri due widget: una lista di cose da fare di Notion, dove un
  tocco spunta una voce e il nome passa alla lista successiva, e l'agenda dei
  prossimi giorni dai calendari mostrati nell'app.
- Liste e note da Notion: nelle Impostazioni, in **Notion**, si collega
  un'integrazione e si scelgono pagine e database. Le liste scelte compaiono
  nella pagina **Liste**; le note hanno una quarta pagina nella barra in
  basso.
- Nelle pagine delle liste, del calendario e delle note, l'icona in alto a
  destra le legge di nuovo subito.
- Fino a dieci dispositivi a scelta si comandano dalle Impostazioni rapide di
  Android, ognuno con il suo riquadro.
  Sotto il nome del dispositivo il riquadro mostra la stanza in cui si
  trova, o un gruppo che lo contiene se non ha una stanza.
  Anche un sensore o un termostato può stare in un riquadro: lì mostra la
  temperatura attuale, e un tocco la rilegge.
- Dall'intestazione di una stanza si accende o spegne tutto in una volta.
- Col microfono in alto si dice "accendi la lampada" o "spegni tutto in
  salotto". Capisce solo accensione e spegnimento, e chiede conferma quando il
  nome non è esatto o riguarda una stanza intera.
- Su Android, col microfono o con l'assistente digitale, «apri» e il nome di
  un'app del telefono la apre: «apri telefono», «apri impostazioni», «apri
  WhatsApp». Il nome va detto per intero; se è solo una parte, vale quando
  corrisponde a una sola app («apri maps» apre Google Maps). Senza un'app
  riconosciuta la frase prosegue come sempre (assistente AI).
- Su Android, a voce o nella chat, «cerca su internet chi ha vinto Sanremo»
  cerca sul web con [Tavily](https://tavily.com) e mostra una risposta breve,
  letta come le altre, con le pagine trovate da aprire. Serve una chiave
  gratuita di Tavily, in **Impostazioni → Assistente AI → Ricerca su internet**;
  con l'assistente AI configurato è lui a riassumere le pagine.
  Le notizie e le domande su oggi, ieri, la settimana o il mese cercano solo tra
  le pagine di quel periodo.
  Anche nella versione web: con il server di casa la chiave è dell'account e vale
  per la web app e per i telefoni collegati, e le ricerche passano dal server.
- Su Android, a voce o nella chat, «chiama Flavio Ceccarelli» telefona al
  contatto, e «portami a Via del Corso 21 Roma con Google Maps» avvia la
  navigazione. «Portami a casa di Flavio» prende l'indirizzo dai contatti; se
  ne ha più di uno chiede quale. La prima volta chiede il permesso per contatti
  e telefonate; con più numeri o più contatti dallo stesso nome chiede chi.
  In **Impostazioni**, «Avvia subito la navigazione» spenta apre solo il percorso
  in Google Maps, e la navigazione parte toccando Avvia.
- Su Android, a voce o nella chat, timer e sveglie si impostano nell'app Orologio
  del telefono: «imposta un timer di 10 minuti», «timer di un'ora e mezza»,
  «sveglia alle 7», «svegliami alle 6 e mezza», «svegliami tra 20 minuti».
  Anche più sveglie insieme: «imposta delle sveglie ogni 10 minuti dalle 6:30
  alle 7:30» mette 6:30, 6:40, 6:50… fino alle 7:30. «Spegni tutte le sveglie» spegne
  la prossima e apre l'Orologio sulle altre: Android non lascia a un'altra app
  spegnerne più di una alla volta. Una frase che accende o spegne qualcosa resta ai dispositivi.
- Con il server di casa, la musica può venire da lì: in **Impostazioni → Musica**,
  «Musica da» → **Server di casa**, e i brani della tua cartella sul server
  suonano in streaming. **Scarica** (su un brano, un album, un artista, o
  «Scarica tutto») li tiene anche sul telefono: senza rete si vedono e suonano
  solo quelli. Si caricano dalla pagina **Musica** della versione web.
  Mentre scarica, il cerchio mostra a che punto è e un tocco ferma i download;
  sui brani già scaricati un tocco li toglie dal telefono: restano sul server e
  tornano a suonare in streaming.
  Anche con l'app chiusa i download proseguono, con l'avanzamento e il tasto
  per fermarli nelle notifiche.
- Su Android c'è un lettore musicale: in **Impostazioni → Musica** scegli una
  cartella del telefono (con le sue sottocartelle) e compare la pagina **Musica**
  nella barra in basso, con brani, album, artisti e cartelle. La musica continua
  in background, con i comandi nella notifica e nella schermata di blocco. Un tocco
  sulla barra del brano apre il lettore a tutto schermo (copertina, avanzamento,
  casuale e ripeti, timer di spegnimento con l'icona della luna); il campo in alto cerca tra brani, album, artisti e cartelle. Con la
  voce: «riproduci tutta la musica in modo casuale», «riproduci la musica di
  Claudio Baglioni», «metti l'album …»; mentre suona, «pausa», «riprendi»,
  «canzone successiva», «brano precedente».
- Hommaterial può essere l'assistente digitale predefinito del telefono, al posto
  di Google Assistant: in **Impostazioni di Android → App → App predefinite →
  App assistente digitale** scegli Hommaterial. Il gesto dell'assistente (tasto
  laterale, pressione lunga su Home o scorrimento dall'angolo) apre un pannello in
  basso, sopra quello che c'è sullo schermo, già in ascolto: le parole compaiono
  mentre le dici, le luci colorate seguono la voce e il risultato si legge lì,
  poi il pannello si chiude da solo. La prima volta chiede il permesso del
  microfono; senza, ascolta il riconoscimento vocale del telefono.
- Mostra temperatura e umidità dei sensori, con il grafico dell'ultimo giorno
  o dell'ultima settimana. I dati li raccoglie il telefono quando l'app o il
  widget si aggiornano, quindi il grafico parte vuoto e può avere dei buchi.
  Il grafico ha la scala dei valori, gli orari o i giorni, minimo, media e
  massimo; tenendo il dito su un punto se ne legge il valore e l'ora.
- Avvisa con una notifica quando un sensore supera o scende sotto una
  temperatura scelta.
- Permette di nascondere i dispositivi che non interessano.
- All'apertura mostra subito l'ultimo stato noto e lo aggiorna in sottofondo.
- Controlla una volta al giorno se su GitHub c'è una versione più recente e,
  se confermi, la scarica e la installa. Il controllo si può anche avviare a
  mano da "Controlla aggiornamenti" nel menu.
- Dal menu si aprono le Impostazioni: tema chiaro, scuro o automatico,
  vibrazione, lingua, notifiche, aggiornamenti, stanze, preferiti e dispositivi nascosti,
  riquadri, timer e avvisi attivi, e il backup su file delle proprie scelte.
  Prima di importare un backup si scelgono le categorie da ripristinare:
  per esempio gruppi e dispositivi personalizzati senza cambiare i preferiti.
  Le categorie escluse conservano i dati locali; i dispositivi arrivano dai
  servizi collegati al server, non dal backup.
- Le stanze si possono riorganizzare dentro l'app, creandone quante se ne
  vuole e scegliendo i dispositivi di ognuna, senza cambiare niente nei servizi.
- I gruppi accendono o spengono insieme più dispositivi di stanze diverse.
  Tenendo premuto un gruppo si apre il suo pannello: i dispositivi si
  comandano uno per uno e il timer, che spegne o accende, vale per tutto il
  gruppo.
- Sotto l'icona dell'app, tenendola premuta, compaiono i dispositivi e i
  gruppi scelti nelle Impostazioni, oppure i preferiti.
- **Tag NFC**: dal pannello di un dispositivo, di un gruppo o di un
  dispositivo personalizzato, **Scrivi su un tag NFC** scrive un tag che lo
  accende, lo spegne, lo inverte o lo esegue. Basta avvicinarci il telefono,
  anche con l'app chiusa, purché lo schermo sia acceso: a schermo spento
  Android non legge i tag. Sulla schermata di blocco funziona se nelle
  impostazioni dell'NFC è disattivato «Richiedi lo sblocco del dispositivo
  per l'NFC».
- Sugli schermi larghi, come i tablet, una barra laterale divide la casa in
  pagine (tutto, preferiti, gruppi e una per stanza) e il pannello di un
  dispositivo si apre di lato.
- La modalità monitor, dalle Impostazioni, trasforma un tablet nel pannello
  della casa: si scelgono le pagine, il loro ordine e i dispositivi di
  ognuna, la dimensione dei riquadri e l'orologio; lo schermo resta acceso e
  a tutto schermo e gli stati si aggiornano da soli. Ogni tablet ha il suo
  pannello, anche con lo stesso account.
- In modalità monitor, dopo qualche minuto senza tocchi compare la schermata
  di riposo: schermo abbassato, orologio, data, sensori, dispositivi accesi
  e timer, a scelta. Di notte può restare solo l'orologio, al minimo.
- Un PIN facoltativo protegge la modalità monitor: serve per aprire le
  Impostazioni e per uscire, e chi tocca il pannello può solo comandare i
  dispositivi. Il backup include la modalità monitor, senza il PIN, e
  all'importazione chiede se ripristinarla.

- Collegando l'account SwitchBot dalle Impostazioni compaiono i telecomandi a
  infrarossi creati sull'hub e, con il server di casa, anche prese, lampade,
  Bot e sensori di temperatura dell'account. Telecomandi: TV (accensione, volume, canali), condizionatore
  (temperatura, modalità, ventola) e i tasti dei telecomandi fai da te, da
  aggiungere scrivendone il nome com'è nell'app SwitchBot. Passano dall'API
  ufficiale di SwitchBot, con il token e la chiave segreta presi dalla sua
  app, che restano sul telefono.
  I tasti si aggiungono anche più alla volta e sono disegnati come su un
  telecomando, con il simbolo o il colore quando il nome lo dice. Un
  telecomando che non serve si nasconde dalla lista, come gli altri
  dispositivi.
- I TV LG con webOS si comandano direttamente sulla rete di casa, senza
  account né cloud: dalle Impostazioni → TV LG l'app li cerca sulla rete (o
  prende l'indirizzo scritto a mano) e il TV chiede di accettare la richiesta
  sul suo schermo. Il telecomando si apre a tutto schermo, con accensione
  (Wake-on-LAN), volume, canali, frecce e OK, Indietro, Home, muto, i tasti
  del lettore e, come tasti propri, le app e gli ingressi del TV. Funzionano
  solo con il telefono sulla stessa rete del TV; per accenderlo da spento va
  attivata sul TV l'accensione dalla rete.
- Solo su Android, un assistente AI corregge i comandi dati con il microfono in
  alto: conosce i nomi di dispositivi, stanze, dispositivi personalizzati e
  telecomandi, e se dici «accendi televisione Flavio» capisce che intendi
  «TV Flavio». Interviene solo quando la frase non corrisponde già esattamente
  a un nome; dopo la correzione l'app esegue il comando come sempre, quindi
  agisce solo su cose che esistono. Funziona con Cloudflare Workers AI e un
  account gratuito dell'utente: Impostazioni → Assistente AI guida passo per
  passo nella creazione dell'account, dell'Account ID e del token. Al primo
  collegamento chiede a parole cosa sono le cose dai nomi poco chiari; le
  risposte, che aiutano a riconoscere i soprannomi, si correggono in «Cosa sa
  l'assistente».
- All'assistente, a voce o scrivendo, si chiede anche cosa c'è in una lista:
  «cosa c'è nella to do list?», «cosa devo comprare?». Il nome non deve essere
  esatto: trattini, spazi o accenti mancanti vanno bene, e vale anche per
  aggiungere voci («aggiungi il latte alla lista spesa»).

- I dispositivi personalizzati sono riquadri che con un tocco eseguono una
  serie di azioni, una dopo l'altra: accendere o spegnere dispositivi,
  premere tasti dei telecomandi, aspettare qualche secondo. Possono dipendere
  da un dispositivo, con azioni diverse se è acceso o spento. Si creano dalle
  Impostazioni e si aprono tenendoli premuti.
  Si avviano anche dal widget e dai riquadri delle Impostazioni rapide.
- Telecomandi e dispositivi personalizzati si possono mettere nelle stanze,
  accanto agli altri dispositivi.
- Telecomandi e dispositivi personalizzati hanno le stesse comodità degli
  altri dispositivi: il timer (spegnere un telecomando, premere un suo tasto
  o eseguire un dispositivo personalizzato tra un po'), i preferiti, i
  comandi vocali ("esegui la postazione", "spegni la TV del salotto") e, per
  i dispositivi personalizzati, le scorciatoie sotto l'icona dell'app.
- In cima alla lista, sotto i timer, compaiono le azioni programmate che si
  ripetono, con il tempo che manca alla prossima, e le automazioni attive;
  da lì si sospendono con un tocco.
- Dal menu si creano le automazioni: quando un sensore supera o scende sotto
  una temperatura o un'umidità, oppure quando un dispositivo si accende o si
  spegne, l'app accende o spegne un dispositivo, esegue un dispositivo
  personalizzato o preme un tasto di un telecomando.
- **Liste** apre le liste di Notion scelte nelle Impostazioni: si aggiungono
  voci, si spuntano e si cancellano.
- Dal menu si impostano le azioni programmate: accendere o spegnere un
  dispositivo, eseguire un dispositivo personalizzato o premere un tasto di
  un telecomando a una certa ora, una volta sola o nei giorni scelti, oppure
  tra qualche minuto. Una notifica dice com'è andata.

Non fa altro, di proposito: niente routine, niente musica. La voce la
trascrive il riconoscimento vocale del telefono, non l'app.

Timer, azioni programmate, automazioni e avvisi dei dispositivi li esegue il
server di casa, 24 ore su 24, e una notifica dice com'è andata. Le automazioni
e gli avvisi scattano quando il server legge lo stato, non nell'istante in cui
cambia: non sono un allarme in tempo reale.

## Versione web, sul server di casa

Nella cartella [`pwa`](pwa) c'è la stessa app come PWA, da installare con un comando su un
server di casa con CasaOS (o Linux con Docker) e da aprire nel browser o sulla schermata Home di
qualsiasi telefono, iPhone compreso:

```bash
curl -fsSL https://raw.githubusercontent.com/carellice/hommaterial/main/pwa/casaos/installa.sh | sudo bash
```

Il server parla con SwitchBot, Cloudflare, Notion e i TV LG al posto del browser, esegue timer,
azioni programmate, automazioni e avvisi anche ad app chiusa con notifiche push, raccoglie lo
storico dei sensori e ha un account per ogni persona della famiglia. Si aggiorna da solo ogni
notte. L'app Android lo collega da **Impostazioni → Server di casa**, ed è
obbligatorio per la domotica: stessi dati nell'app e nel browser. Le istruzioni sono in [`pwa/README.md`](pwa/README.md).

Facoltativo: con un secondo comando ([`claude.sh`](pwa/README.md#claude)) si comanda la casa scrivendo a **Claude**,
dall'app sul telefono o da claude.ai.

## Limiti noti

- L'interfaccia è in italiano e in inglese e segue la lingua del telefono; con
  le altre lingue è in inglese.
- Servizi supportati: SwitchBot (prese, Bot, lampade, sensori e telecomandi a
  infrarossi), Meross (prese, multiprese, lampade, sensori dell'hub), Tuya /
  Smart Life (prese, interruttori, lampade, sensori di temperatura) e i TV LG.
- Meross usa l'API non ufficiale della sua app; Tuya / Smart Life l'accesso
  con il QR che Tuya ha dato a Home Assistant. Possono smettere di funzionare
  se i produttori li cambiano.
- Sono gestiti accensione/spegnimento, luminosità, colore delle luci (da un
  elenco fisso di colori e bianchi) e sensori di temperatura. Termostati,
  tapparelle e scene non sono ancora supportati.
- Richiede Android 8.0 o successivo.

## Dati e privacy

- L'app parla con il tuo server di casa e, solo per cercare e scaricare gli
  aggiornamenti, con GitHub, a cui non invia alcun dato dell'account. Non ci
  sono server di terzi intermedi, statistiche né pubblicità.
- Solo se colleghi SwitchBot, l'app parla anche con i server di SwitchBot, per
  elencare i telecomandi e inviare i loro comandi.
- Solo se aggiungi la chiave di Tavily, quello che chiedi di cercare su internet va a Tavily.
- Solo se configuri l'assistente AI, l'app invia a Cloudflare Workers AI, con
  il tuo account, le frasi dettate al microfono che l'app non capisce da sola,
  i nomi di dispositivi, stanze e tasti e le note che gli hai insegnato. L'Account ID e
  il token restano sul telefono e vanno nel backup, come le chiavi di
  SwitchBot.
- I TV LG si comandano solo sulla rete di casa, senza passare da internet. La
  chiave data dal TV quando accetti la richiesta resta sul telefono, insieme
  all'impronta del suo certificato, e va nel backup per non rifare
  l'abbinamento: custodisci il file.
- Sul telefono, nell'area privata dell'app, restano l'accesso al server di
  casa, l'elenco dei dispositivi e il loro ultimo stato. Le chiavi dei servizi
  collegati restano sul server.

## Compilazione

Serve [Android Studio](https://developer.android.com/studio) (o l'SDK Android
con un JDK 17 o successivo).

```bash
./gradlew assembleDebug
```

L'APK si trova in `app/build/outputs/apk/debug/app-debug.apk`.

## Crediti

L'elenco completo è in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Licenza

[MIT](LICENSE). L'icona dell'app è stata generata con un sistema di
intelligenza artificiale.
