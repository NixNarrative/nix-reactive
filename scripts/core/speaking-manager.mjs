import {API_SOURCE, authorizeMessage, buildMessage} from "./protocol.mjs";

/**
 * Central speaking state. Pure: Foundry specifics (socket, user lookup) are injected.
 *
 * Sources call `report(userId, speaking, {source, broadcast})`:
 *  - Foundry voice chat: Foundry already shares speaking state with every client, so broadcast=false.
 *  - Mic only: each client reports its own user with broadcast=true.
 *  - Relay (Phase 2, Discord StreamKit): only the GM client receives events and reports OTHER users with
 *    broadcast=true. Non-GM clients may not relay: they apply locally only (their own screen) and never send.
 * Incoming socket messages go through `receive(msg, senderId)`, which applies the authorization rules in protocol.mjs.
 */
export class SpeakingManager {
  /**
   * @param {object} deps
   * @param {() => string} deps.selfId                 Current user id
   * @param {(userId: string) => boolean} deps.isGM
   * @param {(msg: object) => void} deps.send          Broadcast to other clients (socket messages never echo back)
   * @param {(userId: string) => boolean} [deps.userExists]
   * @param {string} [deps.activeSource="off"]
   * @param {(...args) => void} [deps.debug]
   */
  constructor({selfId, isGM, send, userExists, activeSource="off", debug}) {
    this._selfId = selfId;
    this._isGM = isGM;
    this._send = send;
    this._userExists = userExists ?? null;
    this._debug = debug ?? (() => {});
    this.activeSource = activeSource;
    /** @type {Map<string, {speaking: boolean, source: string}>} */
    this.states = new Map();
    /** @type {Set<(userId: string, speaking: boolean, source: string) => void>} */
    this._listeners = new Set();
  }

  /** Subscribe to state changes. Returns an unsubscribe function. */
  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  isSpeaking(userId) {
    return this.states.get(userId)?.speaking ?? false;
  }

  /** Users currently speaking. */
  speakingUsers() {
    return [...this.states].filter(([, s]) => s.speaking).map(([id]) => id);
  }

  /** Change the active source; everyone goes silent so no state from the old source lingers. */
  setActiveSource(sourceId) {
    if ( sourceId === this.activeSource ) return;
    this.activeSource = sourceId;
    this.clearAll();
  }

  /** Silence every user (locally). */
  clearAll() {
    for ( const userId of [...this.states.keys()] ) this.#apply(userId, false, this.activeSource);
  }

  /** Silence one user locally (e.g. they disconnected). */
  clearUser(userId) {
    if ( this.isSpeaking(userId) ) this.#apply(userId, false, this.activeSource);
  }

  /**
   * A source on THIS client reports a speaking change.
   * @param {string} userId
   * @param {boolean} speaking
   * @param {object} options
   * @param {string} options.source       The reporting source's id
   * @param {boolean} [options.broadcast]  Send to other clients as well
   * @returns {{applied: boolean, sent: boolean}}
   */
  report(userId, speaking, {source, broadcast=false}={}) {
    speaking = !!speaking;
    if ( !userId || !source ) return {applied: false, sent: false};
    if ( (source !== API_SOURCE) && (source !== this.activeSource) ) {
      this._debug("ignored report from inactive source", source, userId, speaking);
      return {applied: false, sent: false};
    }
    const self = this._selfId();
    const relay = userId !== self;
    const applied = this.#apply(userId, speaking, source);
    let sent = false;
    // A non-GM may never relay for someone else; the local change only affects their own screen.
    const mayBroadcast = broadcast && (!relay || this._isGM(self)) && ((source !== API_SOURCE) || this._isGM(self));
    if ( mayBroadcast ) {
      try {
        this._send(buildMessage(userId, speaking, source));
        sent = true;
      } catch(err) {
        console.error("nix-reactive | socket send failed", err);
      }
    }
    return {applied, sent};
  }

  /**
   * Handle a socket message from another client.
   * @returns {{ok: boolean, reason?: string}}
   */
  receive(msg, senderId) {
    const result = authorizeMessage(msg, senderId, {
      isGM: this._isGM, activeSource: this.activeSource, userExists: this._userExists ?? undefined
    });
    if ( !result.ok ) {
      this._debug("rejected message", result.reason, msg, senderId);
      return result;
    }
    this.#apply(msg.userId, msg.speaking, msg.source);
    return result;
  }

  #apply(userId, speaking, source) {
    const prev = this.states.get(userId);
    if ( prev && (prev.speaking === speaking) ) {
      prev.source = source;
      return false;
    }
    if ( !speaking ) this.states.delete(userId);
    else this.states.set(userId, {speaking, source});
    for ( const fn of this._listeners ) {
      try { fn(userId, speaking, source); } catch(err) { console.error("nix-reactive | listener failed", err); }
    }
    return true;
  }
}
