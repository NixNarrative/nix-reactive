import {MODULE_ID, SETTINGS, SOCKET_NAME, debug} from "../constants.mjs";
import {SpeakingSource} from "../core/sources.mjs";
import {
  RELAY_ROSTER_REQUEST_TYPE, RELAY_ROSTER_TYPE, RELAY_STATUS_TYPE, RelayCoordinator,
  buildDiscordMap, buildPageMessage, cleanRosterEntry, validatePageMessage
} from "../core/relay.mjs";
import {BackgroundTicker} from "../foundry/bg-ticker.mjs";
import {runtime} from "../runtime.mjs";
import {MicSource} from "./mic.mjs";

/** The player's own mic, used while the relay is down. Reports under the "discord" source id so receivers accept it. */
class FallbackMicSource extends MicSource {
  get id() { return DiscordRelaySource.id; }
}

/**
 * "Discord (StreamKit relay)": Discord's own speaking indicator, via the companion Chrome extension.
 *
 * Only GM clients (Assistant GM included) whose browser has the extension take part; one of them, the elected
 * relay host, maps Discord user ids to Foundry users and reports their speaking for everyone (broadcast = true;
 * receivers accept it only because the sender is a GM). Every other client just receives portrait state.
 * Non-GM clients never listen to page messages at all.
 */
export class DiscordRelaySource extends SpeakingSource {
  static id = "discord";
  static label = "NIXREACTIVE.Source.discord";
  static broadcast = true;

  constructor(ctx) {
    super(ctx);
    this.coordinator = null;
    this.ticker = null;
    this.fallbackMic = null;
    /** Foundry user ids this client reported as speaking while host. */
    this.relayed = new Set();
    /** Latest StreamKit roster (Discord users in the voice channel) seen by this client. */
    this.roster = [];
    this.extension = null;   // last status from the extension, or null if never seen
    this._onMessage = this.#onWindowMessage.bind(this);
  }

  /** Mic setup window: show the fallback mic's state when it is running. */
  get status() {
    return this.fallbackMic?.status ?? null;
  }

  get state() {
    return this.coordinator?.state ?? {hostId: null, isHost: false, alive: false, fallback: false};
  }

  start() {
    runtime.relay = this;
    this.coordinator = new RelayCoordinator({
      selfId: () => game.user.id,
      isGM: id => !!game.users.get(id)?.isGM,
      send: msg => game.socket.emit(SOCKET_NAME, msg),
      now: () => performance.now(),
      onChange: (state, prev) => this.#onRelayState(state, prev)
    });
    this.ticker = new BackgroundTicker(250, () => this.coordinator?.tick()).start();
    if ( game.user.isGM ) {
      window.addEventListener("message", this._onMessage);
      this.#postToExtension("hello");
    }
  }

  async stop() {
    window.removeEventListener("message", this._onMessage);
    this.ticker?.stop();
    this.ticker = null;
    // The controller marks us inactive before stop(); report the stops anyway so everyone hears them.
    const wasActive = this.active;
    this.active = true;
    this.#silenceRelayed();
    this.active = wasActive;
    if ( this.coordinator?.localCandidate ) this.coordinator.setLocal({candidate: false});
    this.coordinator = null;
    await this.#stopFallback();
    if ( runtime.relay === this ) runtime.relay = null;
  }

  // ---------------------------------------------------------------------------
  //  Socket (called from main.mjs for relay-* message types)
  // ---------------------------------------------------------------------------

  receiveSocket(msg, senderId) {
    switch ( msg?.type ) {
      case RELAY_STATUS_TYPE:
        return this.coordinator?.receiveStatus(msg, senderId);
      case RELAY_ROSTER_TYPE: {
        if ( !game.user.isGM || !game.users.get(senderId)?.isGM || !Array.isArray(msg.users) ) return;
        this.roster = msg.users.map(cleanRosterEntry).filter(Boolean);
        Hooks.callAll(`${MODULE_ID}.relayRoster`, this.roster);
        return;
      }
      case RELAY_ROSTER_REQUEST_TYPE:
        if ( !game.users.get(senderId)?.isGM ) return;
        if ( this.state.isHost ) this.#sendRoster([senderId]);
        return;
    }
  }

  /** Ask the relay host for the roster (Discord linking window on a GM that isn't the host). */
  requestRoster() {
    if ( this.state.isHost ) return Hooks.callAll(`${MODULE_ID}.relayRoster`, this.roster);
    game.socket.emit(SOCKET_NAME, {type: RELAY_ROSTER_REQUEST_TYPE});
  }

  forgetUser(userId) {
    this.coordinator?.forget(userId);
  }

  async onFallbackSettingChanged() {
    await this.#applyFallback(this.state.fallback);
  }

  // ---------------------------------------------------------------------------
  //  Page messages from the extension (GM clients only)
  // ---------------------------------------------------------------------------

  #onWindowMessage(event) {
    if ( event.source !== window || event.origin !== window.location.origin ) return;
    const msg = validatePageMessage(event.data);
    if ( !msg || !this.active || !game.user.isGM ) return;
    switch ( msg.type ) {
      case "status": {
        const first = !this.extension;
        this.extension = {...msg.payload, at: Date.now()};
        if ( first ) debug("relay extension detected", msg.payload);
        this.coordinator.setLocal({candidate: true, streamkit: msg.payload.streamkit});
        if ( !msg.payload.streamkit && this.state.isHost ) this.#silenceRelayed();
        Hooks.callAll(`${MODULE_ID}.relayStatus`, this.state, this.extension);
        return;
      }
      case "speaking": {
        if ( !this.state.isHost ) return;
        const links = game.settings.get(MODULE_ID, SETTINGS.DISCORD_IDS);
        const userId = buildDiscordMap(links, id => game.users.has(id)).get(msg.payload.discordId);
        if ( !userId ) return debug("relay: unlinked Discord user", msg.payload.discordId, msg.payload.speaking);
        if ( msg.payload.speaking ) this.relayed.add(userId);
        else this.relayed.delete(userId);
        this.report(userId, msg.payload.speaking);
        return;
      }
      case "roster": {
        this.roster = msg.payload.users;
        Hooks.callAll(`${MODULE_ID}.relayRoster`, this.roster);
        if ( this.state.isHost ) this.#sendRoster();
        return;
      }
    }
  }

  #postToExtension(type, payload={}) {
    window.postMessage(buildPageMessage(type, payload), window.location.origin);
  }

  /** Roster goes to GM clients only (Discord names are of no use to players). */
  #sendRoster(recipients) {
    const gms = recipients ?? game.users.filter(u => u.isGM && u.active && !u.isSelf).map(u => u.id);
    if ( !gms.length ) return;
    game.socket.emit(SOCKET_NAME, {type: RELAY_ROSTER_TYPE, users: this.roster}, {recipients: gms});
  }

  #silenceRelayed() {
    for ( const userId of [...this.relayed] ) {
      this.relayed.delete(userId);
      this.report(userId, false);
    }
  }

  // ---------------------------------------------------------------------------
  //  Relay state changes: host hand-over and mic fallback
  // ---------------------------------------------------------------------------

  async #onRelayState(state, prev) {
    debug("relay state", state);
    if ( prev.isHost && !state.isHost ) this.#silenceRelayed();
    if ( state.isHost && !prev.isHost ) {
      this.#postToExtension("hello");   // ask the extension to replay roster + current speakers
      if ( game.user.isGM ) ui.notifications.info("NIXREACTIVE.Relay.YouAreHost", {localize: true});
    }
    if ( state.fallback !== prev.fallback ) {
      if ( game.user.isGM ) {
        const fallbackOn = game.settings.get(MODULE_ID, SETTINGS.RELAY_FALLBACK);
        const key = state.fallback
          ? (fallbackOn ? "NIXREACTIVE.Relay.LostFallback" : "NIXREACTIVE.Relay.Lost")
          : "NIXREACTIVE.Relay.Back";
        ui.notifications[state.fallback ? "warn" : "info"](key, {localize: true});
      }
      await this.#applyFallback(state.fallback);
    }
    Hooks.callAll(`${MODULE_ID}.relayStatus`, state, this.extension);
  }

  async #applyFallback(fallback) {
    // Only people linked to a Discord ID (the ones whose portraits react to Discord) fall back; a relay-only user
    // like "Discord Relay" has no link, and relay host candidates never switch to their own mic.
    const linked = !!(game.settings.get(MODULE_ID, SETTINGS.DISCORD_IDS) ?? {})[game.user.id];
    const wanted = fallback && this.active && linked && game.settings.get(MODULE_ID, SETTINGS.RELAY_FALLBACK)
      && !this.coordinator?.localCandidate;
    if ( wanted && !this.fallbackMic ) {
      const mic = new FallbackMicSource(this.ctx);
      mic.active = true;
      this.fallbackMic = mic;
      await mic.start();
      debug("relay fallback: mic on");
    } else if ( !wanted && this.fallbackMic ) {
      await this.#stopFallback();
      debug("relay fallback: mic off");
    }
  }

  async #stopFallback() {
    const mic = this.fallbackMic;
    this.fallbackMic = null;
    if ( !mic ) return;
    await mic.stop();
    mic.active = false;
  }
}
