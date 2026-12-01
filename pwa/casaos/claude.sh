#!/usr/bin/env bash
# Collega Claude (l'app sul telefono, claude.ai e Claude Desktop) a Hommaterial: dopo, in una chat
# con Claude basta scrivere "accendi la plafoniera". Facoltativo, da lanciare dopo installa.sh.
#
# Sul server, via SSH o dal terminale di CasaOS:
#   curl -fsSL https://raw.githubusercontent.com/carellice/hommaterial/main/pwa/casaos/claude.sh | sudo bash
# Le volte dopo:
#   sudo hommaterial-claude            controlla e ripara il collegamento
#   sudo hommaterial-claude --spegni   chiude l'accesso di Claude
#
# Claude comanda la casa dai server di Anthropic, su Internet: lo script apre con Tailscale Funnel
# una porta solo per Claude. Lì Hommaterial mostra una pagina di accesso e l'endpoint MCP, mai l'app:
# entra solo chi ha nome utente e password di un account Hommaterial.

set -euo pipefail

REPO="carellice/hommaterial"
BRANCH="${APP_BRANCH:-main}"
APP="hommaterial"
FUNNEL_PORTS="443 8443 10000"

if [ -t 1 ]; then
  B=$'\e[1m'; D=$'\e[2m'; R=$'\e[0m'; V=$'\e[35m'; G=$'\e[32m'; Y=$'\e[33m'; E=$'\e[31m'
else
  B=""; D=""; R=""; V=""; G=""; Y=""; E=""
fi
step() { printf "\n${V}${B}==> %s${R}\n" "$1"; }
info() { printf "    %s\n" "$1"; }
ok() { printf "    ${G}✓${R} %s\n" "$1"; }
warn() { printf "    ${Y}!${R} %s\n" "$1"; }
fail() { printf "\n${E}${B}ERRORE:${R} %s\n" "$1" >&2; exit 1; }

TTY=/dev/tty
[ -r "$TTY" ] || fail "Serve un terminale interattivo: lancia lo script da SSH o dal terminale di CasaOS."

ask() { # ask "domanda" "predefinito" -> REPLY
  local question="$1" default="${2:-}"
  if [ -n "$default" ]; then printf "    %s ${D}[%s]${R}: " "$question" "$default" >"$TTY"; else printf "    %s: " "$question" >"$TTY"; fi
  IFS= read -r REPLY <"$TTY" || true
  REPLY="${REPLY:-$default}"
}

ask_yes() { # ask_yes "domanda" s|n
  local default="${2:-s}" hint="S/n"
  [ "$default" = "n" ] && hint="s/N"
  printf "    %s ${D}[%s]${R}: " "$1" "$hint" >"$TTY"
  IFS= read -r REPLY <"$TTY" || true
  REPLY="${REPLY:-$default}"
  [[ "$REPLY" =~ ^[sSyY] ]]
}

pause() { printf "    ${D}Premi Invio quando hai fatto${R} " >"$TTY"; IFS= read -r _ <"$TTY" || true; }

# --- Tailscale, come in installa.sh -------------------------------------------------------------

TS=()
find_tailscale() {
  if command -v tailscale >/dev/null 2>&1 && tailscale status >/dev/null 2>&1; then TS=(tailscale); return 0; fi
  local name
  name=$(docker ps --format '{{.Names}} {{.Image}}' | awk 'tolower($2) ~ /tailscale/ {print $1; exit}')
  if [ -n "$name" ] && docker exec "$name" tailscale status >/dev/null 2>&1; then TS=(docker exec "$name" tailscale); return 0; fi
  return 1
}

# Una riga "porta destinazione" per ogni app pubblicata con tailscale serve o funnel.
ts_served() {
  "${TS[@]}" serve status 2>/dev/null | awk '
    /^https:\/\// { n = split($1, a, ":"); port = (n > 2) ? a[3] : 443; sub(/\/.*/, "", port); next }
    index($0, "|--") == 1 && port != "" { print port, $NF; port = "" }'
}

ts_name() {
  "${TS[@]}" status --json 2>/dev/null | grep -o '"DNSName": *"[^"]*"' | head -n1 | sed 's/.*"\([^"]*\)"$/\1/; s/\.$//'
}

# --- Hommaterial -----------------------------------------------------------------------------------

port_free() {
  ! (ss -ltnH 2>/dev/null || netstat -ltn 2>/dev/null) | awk '{print $4}' | grep -Eq "[:.]$1\$"
}

set_env() { # set_env NOME valore: nel .env di Hommaterial
  sed -i "/^$1=/d" "$ENV_FILE"
  printf '%s=%s\n' "$1" "$2" >>"$ENV_FILE"
}

# Le installazioni di prima non passano al container la porta per Claude: la aggiunge al compose.
ensure_compose() {
  local compose="$APP_DIR/docker-compose.yml"
  [ -f "$compose" ] || fail "Non trovo $compose: rilancia prima installa.sh"
  grep -q 'MCP_PORT:' "$compose" && return 0
  awk '{ print } /^      INVITE_CODE: / && !done { print "      MCP_PORT: ${MCP_PORT:-}"; print "      MCP_HOST: ${MCP_HOST:-}"; done = 1 }' \
    "$compose" >"$compose.new" && mv -f "$compose.new" "$compose"
  grep -q 'MCP_PORT:' "$compose" || fail "Non riesco ad aggiornare $compose: rilancia installa.sh e poi questo script."
}

recreate() {
  (cd "$APP_DIR" && "${COMPOSE[@]}" --env-file "$ENV_FILE" up -d --force-recreate --remove-orphans) 2>&1 | sed 's/^/    /'
}

mcp_answers() { curl -fs --max-time 5 "http://127.0.0.1:$MCP_PORT/.well-known/oauth-protected-resource" >/dev/null 2>&1; }
app_answers() { curl -fs --max-time 5 "http://127.0.0.1:$PORT/api/session" >/dev/null 2>&1; }

wait_mcp() {
  printf "    Attendo che Hommaterial risponda"
  for _ in $(seq 1 60); do
    if mcp_answers; then printf "\n"; return 0; fi
    printf "."
    sleep 2
  done
  printf "\n"
  return 1
}

# Si installa come hommaterial-claude, per rilanciarlo o spegnere Claude senza riscaricarlo.
install_self() {
  local self="${BASH_SOURCE[0]:-}" dest=/usr/local/bin/hommaterial-claude
  [ -d /usr/local/bin ] || return 0
  if [ -n "$self" ] && [ -f "$self" ] && [ "$(readlink -f "$self")" != "$dest" ]; then
    install -m 755 "$self" "$dest"
  elif [ ! -f "$self" ]; then
    curl -fsSL "https://raw.githubusercontent.com/$REPO/$BRANCH/pwa/casaos/claude.sh" -o "$dest.new" 2>/dev/null \
      && chmod 755 "$dest.new" && mv -f "$dest.new" "$dest" || rm -f "$dest.new"
  fi
}

# --- spegnere -------------------------------------------------------------------------------------

turn_off() {
  step "Chiudo l'accesso di Claude"
  if [ -n "${MCP_FUNNEL_PORT:-}" ] && find_tailscale; then
    "${TS[@]}" funnel --https="$MCP_FUNNEL_PORT" off >/dev/null 2>&1 || true
    ok "Tailscale Funnel chiuso sulla porta $MCP_FUNNEL_PORT"
  fi
  set_env MCP_PORT ""
  set_env MCP_HOST ""
  set_env MCP_FUNNEL_PORT ""
  recreate
  ok "Claude non può più raggiungere Hommaterial. Per riaprire: sudo hommaterial-claude"
  info "Su claude.ai puoi anche togliere il connettore: Impostazioni → Connettori."
}

# --- main -----------------------------------------------------------------------------------------

main() {
  printf "${V}${B}\n  Hommaterial · collega Claude\n${R}\n"
  info "Dopo, in una chat con Claude (telefono, computer o claude.ai) potrai scrivere"
  info "\"accendi la plafoniera\", \"spegni tutto in sala alle 23\", \"aggiungi il latte alla spesa\"."

  step "Controlli"
  [ "$(id -u)" -eq 0 ] || fail "Lancia lo script come amministratore: sudo bash claude.sh"
  command -v docker >/dev/null || fail "Docker non trovato."
  command -v curl >/dev/null || fail "Serve curl."
  if docker compose version >/dev/null 2>&1; then COMPOSE=(docker compose)
  elif command -v docker-compose >/dev/null; then COMPOSE=(docker-compose)
  else fail "Docker Compose non trovato."
  fi
  APP_DIR=""
  for dir in "/var/lib/casaos/apps/$APP" "/opt/$APP"; do
    [ -f "$dir/.env" ] && { APP_DIR="$dir"; break; }
  done
  [ -n "$APP_DIR" ] || fail "Hommaterial non è installata qui. Installala prima con installa.sh (vedi il README)."
  ENV_FILE="$APP_DIR/.env"
  # shellcheck disable=SC1090
  set -a; . "$ENV_FILE"; set +a
  app_answers || fail "Hommaterial non risponde su http://127.0.0.1:$PORT. Guarda i log con: docker logs $APP"
  ok "Hommaterial trovata in $APP_DIR"
  install_self

  case "${1:-}" in
    --spegni|--off) turn_off; return 0 ;;
    "") ;;
    *) fail "Opzione sconosciuta: $1 (usa --spegni per chiudere l'accesso di Claude)" ;;
  esac

  local public=tailscale
  if find_tailscale; then
    ok "Tailscale trovato"
  else
    warn "Tailscale non è attivo su questo server."
    info "È il modo più semplice: installa l'app Tailscale dall'App Store di CasaOS"
    info "(o con: curl -fsSL https://tailscale.com/install.sh | sh), accedi e rilancia questo script."
    echo
    if ask_yes "Hai invece un tuo indirizzo HTTPS pubblico (Cloudflare Tunnel, reverse proxy)?" n; then
      public=proxy
    else
      exit 0
    fi
  fi

  # --- la porta per Claude ---------------------------------------------------------------------
  step "Preparo Hommaterial per Claude"
  local before_port="${MCP_PORT:-}" before_host="${MCP_HOST:-}"
  if [ -z "${MCP_PORT:-}" ]; then
    MCP_PORT=""
    for port in $(seq $((PORT + 2)) $((PORT + 30))); do
      [ "$port" != "${HTTPS_PORT:-}" ] && port_free "$port" && { MCP_PORT=$port; break; }
    done
    [ -n "$MCP_PORT" ] || fail "Non trovo una porta libera vicino alla $PORT."
  fi
  # Con Tailscale la porta resta chiusa alla rete: Funnel la raggiunge dal server stesso.
  MCP_HOST=""
  [ "$public" = proxy ] && MCP_HOST="0.0.0.0"
  set_env MCP_PORT "$MCP_PORT"
  set_env MCP_HOST "$MCP_HOST"
  ensure_compose
  if [ "$before_port" != "$MCP_PORT" ] || [ "$before_host" != "$MCP_HOST" ] || ! mcp_answers; then
    recreate
  fi
  if ! wait_mcp; then
    warn "Hommaterial risponde, ma non ancora a Claude: serve una versione più recente."
    if command -v hommaterial-aggiorna >/dev/null && ask_yes "La aggiorno adesso? (qualche minuto)" s; then
      hommaterial-aggiorna --forza
      wait_mcp || fail "Ancora niente. Guarda i log con: docker logs $APP"
    else
      fail "Aggiorna Hommaterial (sudo hommaterial-aggiorna) e rilancia questo script."
    fi
  fi
  ok "Porta per Claude pronta: $MCP_PORT"

  # --- l'indirizzo pubblico --------------------------------------------------------------------
  local url
  if [ "$public" = proxy ]; then
    step "Il tuo indirizzo pubblico"
    local lan
    lan=$(hostname -I 2>/dev/null | awk '{print $1}')
    info "Punta il tunnel o il reverse proxy (con HTTPS) a:  ${B}http://${lan:-IP-del-server}:$MCP_PORT${R}"
    info "Pubblica tutto l'indirizzo (non solo /mcp): Claude cerca anche /.well-known e /authorize."
    ask "Indirizzo pubblico, per esempio https://casa.miodominio.it" ""
    url="${REPLY%/}/mcp"
  else
    step "Apro a Claude la porta con Tailscale Funnel"
    info "Claude raggiunge la casa dai server di Anthropic, quindi serve un indirizzo pubblico."
    info "Funnel pubblica ${B}solo la porta per Claude${R}: l'app resta visibile solo nel tuo Tailscale,"
    info "e per entrare serve nome utente e password di un account Hommaterial."
    local served fport="" target="http://127.0.0.1:$MCP_PORT" p t
    served=$(ts_served)
    for p in ${MCP_FUNNEL_PORT:-} $FUNNEL_PORTS; do
      t=$(echo "$served" | awk -v p="$p" '$1 == p {print $2}')
      if [ -z "$t" ] || [ "$t" = "$target" ]; then fport=$p; break; fi
    done
    [ -n "$fport" ] || fail "Le porte che Funnel accetta ($FUNNEL_PORTS) sono già usate da altre app. Liberane una con: ${TS[*]} serve --https=<porta> off"
    while true; do
      info "Collego Funnel sulla porta $fport. Se Tailscale stampa un link, aprilo e approva: poi lo script continua."
      if "${TS[@]}" funnel --bg --https="$fport" "$target" <"$TTY"; then
        break
      fi
      echo
      warn "Funnel non si è attivato. Si sistema una volta sola dal pannello di Tailscale:"
      info "  1. ${B}https://login.tailscale.com/admin/dns${R} → attiva ${B}HTTPS Certificates${R}"
      info "  2. ${B}https://login.tailscale.com/admin/acls${R} → nel file aggiungi (o completa) questa parte e salva:"
      info "       \"nodeAttrs\": [{ \"target\": [\"autogroup:member\"], \"attr\": [\"funnel\"] }],"
      ask_yes "Fatto? Riprovo" s || exit 1
    done
    set_env MCP_FUNNEL_PORT "$fport"
    local name
    name=$(ts_name)
    [ -n "$name" ] || fail "Funnel è attivo ma non trovo il nome del server: guarda con  ${TS[*]} funnel status"
    url="https://$name"
    [ "$fport" = 443 ] || url="$url:$fport"
    url="$url/mcp"
    ok "Claude può raggiungere Hommaterial su $url"
    printf "    Controllo l'indirizzo"
    local reached=0
    for _ in $(seq 1 12); do
      if curl -fs --max-time 5 "${url%/mcp}/.well-known/oauth-protected-resource" >/dev/null 2>&1; then reached=1; break; fi
      printf "."
      sleep 5
    done
    printf "\n"
    if [ "$reached" = 1 ]; then ok "Risponde"
    else warn "Da qui non risponde ancora: la prima volta il nome pubblico può impiegare fino a 10 minuti. Vai avanti lo stesso."
    fi
  fi

  # --- su Claude ---------------------------------------------------------------------------------
  step "Ultimo passo, su Claude"
  info "1. Dal computer apri ${B}https://claude.ai/settings/connectors${R}"
  info "   (o nell'app Claude: Impostazioni → Connettori)"
  info "2. Tocca ${B}Aggiungi connettore personalizzato${R} e scrivi:"
  info "     Nome:  ${B}Hommaterial${R}"
  info "     URL:   ${B}$url${R}"
  info "3. Tocca ${B}Connetti${R}: si apre la pagina di Hommaterial. Accedi con il ${B}tuo account${R}"
  info "   di Hommaterial (lo stesso nome utente e password dell'app) e consenti."
  info "4. Fatto, anche nell'app Claude del telefono. Prova a scrivere: ${B}\"che temperatura c'è in casa?\"${R}"
  echo
  info "Ogni persona della famiglia collega il suo Claude con il suo account: ognuno comanda la sua casa."
  info "${D}I connettori personalizzati ci sono nei piani di Claude a pagamento (Pro, Max, Team, Enterprise);${R}"
  info "${D}nel piano gratuito sono limitati. Se in chat Claude non usa Hommaterial, attivalo dal pulsante + → Connettori.${R}"
  echo
  info "Scollegare Claude: in Hommaterial, Impostazioni → Account → Claude."
  info "Chiudere del tutto l'accesso dall'esterno: ${B}sudo hommaterial-claude --spegni${R}"
}

main "$@"
