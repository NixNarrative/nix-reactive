/**
 * Discord (StreamKit) relay: pure logic, no Foundry globals.
 *
 * - Page messages: the companion Chrome extension posts into the Foundry page with window.postMessage.
 *   `validatePageMessage` accepts only the fixed tag, the "to-page" direction and well-formed payloads.
 * - Election: every GM client whose browser has the extension is a "candidate" and broadcasts a relay-status
 *   message every RELAY_STATUS_MS. The host is the candidate with the lowest user id among candidates heard from in
 *   the last CANDIDATE_TTL_MS (plus ourselves). Every client computes the same answer from the same messages.
 * - Heartbeat: the host's status says whether its StreamKit tab is connected. The relay is "alive" while the host
 *   reports StreamKit connected. After FALLBACK_AFTER_MS without that, clients may fall back to their own mic.
 */

export const PAGE_TAG = "nix-reactive-relay/v1";
export const RELAY_STATUS_TYPE = "relay-status";
export const RELAY_ROSTER_TYPE = "relay-roster";
export const RELAY_ROSTER_REQUEST_TYPE = "relay-roster-request";

export const RELAY_STATUS_MS = 2000;
export const CANDIDATE_TTL_MS = 6000;
export const FALLBACK_AFTER_MS = 10000;

const DISCORD_ID = /^\d{5,25}$/;
const MAX_ROSTER = 200;

export function isDiscordId(value) {
  return (typeof value === "string") && DISCORD_ID.test(value);
}

function cleanText(value, max=100) {
  if ( (value === null) || (value === undefined) ) return null;
  if ( typeof value !== "string" ) return null;
  const s = value.trim().slice(0, max);
  return s || null;
}

/** Validate / normalize a roster entry {id, name, nick}. */
export function cleanRosterEntry(u) {
  if ( !u || (typeof u !== "object") || !isDiscordId(u.id) ) return null;
  return {id: u.id, name: cleanText(u.name) ?? u.id, nick: cleanText(u.nick)};
}

/**
 * Validate a window message event's data coming from the extension.
 * Shapes (all with {tag: PAGE_TAG, dir: "to-page"}):
 *   {type: "status", payload: {streamkit: boolean, foundry?: boolean, lastEventAt?: number|null, version?: string}}
 *   {type: "speaking", payload: {discordId, speaking: boolean}}
 *   {type: "roster", payload: {users: [{id, name, nick}]}}
 * @returns {{type: string, payload: object}|null}
 */
export function validatePageMessage(data) {
  if ( !data || (typeof data !== "object") ) return null;
  if ( data.tag !== PAGE_TAG || data.dir !== "to-page" ) return null;
  const p = data.payload;
  if ( !p || (typeof p !== "object") ) return null;
  switch ( data.type ) {
    case "status":
      if ( typeof p.streamkit !== "boolean" ) return null;
      return {type: "status", payload: {
        streamkit: p.streamkit,
        lastEventAt: Number.isFinite(p.lastEventAt) ? p.lastEventAt : null,
        version: cleanText(p.version, 20)
      }};
    case "speaking":
      if ( !isDiscordId(p.discordId) || (typeof p.speaking !== "boolean") ) return null;
      return {type: "speaking", payload: {discordId: p.discordId, speaking: p.speaking}};
    case "roster": {
      if ( !Array.isArray(p.users) || (p.users.length > MAX_ROSTER) ) return null;
      const users = p.users.map(cleanRosterEntry).filter(Boolean);
      return {type: "roster", payload: {users}};
    }
    default:
      return null;
  }
}

/** Build a message for the extension (page -> extension direction). */
export function buildPageMessage(type, payload={}) {
  return {tag: PAGE_TAG, dir: "to-ext", type, payload};
}

/**
 * Discord id -> Foundry user id, from the "Discord linking" world setting ({foundryUserId: discordId}).
 * Invalid ids and unknown users are skipped; if two users share a Discord id the first wins.
 */
export function buildDiscordMap(links, userExists=() => true) {
  const map = new Map();
  for ( const [userId, discordId] of Object.entries(links ?? {}) ) {
    if ( !isDiscordId(discordId) || !userExists(userId) || map.has(discordId) ) continue;
    map.set(discordId, userId);
  }
  return map;
}

export function buildStatusMessage({candidate, streamkit, hostId}) {
  return {type: RELAY_STATUS_TYPE, candidate: !!candidate, streamkit: !!streamkit, hostId: hostId ?? null};
}

export class RelayCoordinator {
  /**
   * @param {object} deps
   * @param {() => string} deps.selfId
   * @param {(userId: string) => boolean} deps.isGM
   * @param {(msg: object) => void} deps.send
   * @param {() => number} deps.now
   * @param {(state: {hostId: string|null, isHost: boolean, alive: boolean, fallback: boolean}) => void} [deps.onChange]
   */
  constructor({selfId, isGM, send, now, onChange, statusMs=RELAY_STATUS_MS, ttlMs=CANDIDATE_TTL_MS,
    fallbackMs=FALLBACK_AFTER_MS}) {
    this._selfId = selfId;
    this._isGM = isGM;
    this._send = send;
    this._now = now;
    this._onChange = onChange ?? (() => {});
    this.statusMs = statusMs;
    this.ttlMs = ttlMs;
    this.fallbackMs = fallbackMs;
    this.localCandidate = false;
    this.localStreamkit = false;
    /** @type {Map<string, {at: number, streamkit: boolean}>} */
    this.candidates = new Map();
    this._lastSentAt = -Infinity;
    // Grace period at start: no fallback until fallbackMs has passed without a live relay.
    this._lastAliveAt = now();
    this._state = {hostId: null, isHost: false, alive: false, fallback: false};
  }

  get state() { return {...this._state}; }

  /** This client: does its browser have the extension (and is it a GM), and is StreamKit connected? */
  setLocal({candidate, streamkit}={}) {
    const self = this._selfId();
    const wasCandidate = this.localCandidate;
    if ( candidate !== undefined ) this.localCandidate = !!candidate && this._isGM(self);
    const streamkitChanged = (streamkit !== undefined) && (!!streamkit !== this.localStreamkit);
    if ( streamkit !== undefined ) this.localStreamkit = !!streamkit;
    if ( wasCandidate && !this.localCandidate ) {
      // Tell everyone right away that we left, so they don't wait for our entry to expire.
      this._send(buildStatusMessage({candidate: false, streamkit: false, hostId: null}));
    }
    // Announce immediately on joining or on a StreamKit change, then on the normal cadence.
    if ( (this.localCandidate && !wasCandidate) || (this.localCandidate && streamkitChanged) ) this._lastSentAt = -Infinity;
    this.tick();
  }

  /** A relay-status socket message from another client. Ignored unless the sender is a GM. */
  receiveStatus(msg, senderId) {
    if ( !msg || (msg.type !== RELAY_STATUS_TYPE) || (typeof senderId !== "string") ) return false;
    if ( !this._isGM(senderId) || (senderId === this._selfId()) ) return false;
    if ( msg.candidate === true ) this.candidates.set(senderId, {at: this._now(), streamkit: msg.streamkit === true});
    else this.candidates.delete(senderId);
    this.tick();
    return true;
  }

  /** A user disconnected. */
  forget(userId) {
    if ( this.candidates.delete(userId) ) this.tick();
  }

  hostId(now=this._now()) {
    const ids = [];
    for ( const [id, c] of this.candidates ) if ( (now - c.at) < this.ttlMs ) ids.push(id);
    if ( this.localCandidate ) ids.push(this._selfId());
    ids.sort();
    return ids[0] ?? null;
  }

  /** Call about every 250 ms. Sends our status on cadence and recomputes host / alive / fallback. */
  tick(now=this._now()) {
    const self = this._selfId();
    // Expire stale candidates
    for ( const [id, c] of this.candidates ) if ( (now - c.at) >= this.ttlMs ) this.candidates.delete(id);
    const hostId = this.hostId(now);
    const isHost = !!hostId && (hostId === self);
    if ( this.localCandidate && ((now - this._lastSentAt) >= this.statusMs) ) {
      this._lastSentAt = now;   // before sending: re-entrant ticks (synchronous transports) must not resend
      this._send(buildStatusMessage({candidate: true, streamkit: this.localStreamkit, hostId}));
    }
    const alive = !!hostId && (isHost ? this.localStreamkit : (this.candidates.get(hostId)?.streamkit === true));
    if ( alive ) this._lastAliveAt = now;
    const fallback = !alive && ((now - this._lastAliveAt) >= this.fallbackMs);
    const next = {hostId, isHost, alive, fallback};
    const prev = this._state;
    this._state = next;
    if ( (prev.hostId !== next.hostId) || (prev.isHost !== next.isHost) || (prev.alive !== next.alive)
      || (prev.fallback !== next.fallback) ) {
      try { this._onChange({...next}, {...prev}); } catch(err) { console.error("nix-reactive | relay onChange failed", err); }
    }
    return next;
  }
}
