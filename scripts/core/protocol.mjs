/**
 * Socket protocol for nix-reactive. Pure: no Foundry globals.
 *
 * Message: {type: "speaking", userId, speaking, source}
 * Foundry's server forwards module socket messages as (data, senderUserId), and fills in the sender itself,
 * so `senderId` can be trusted for authorization.
 */

export const MESSAGE_TYPE = "speaking";

/** Source id used by the testing API (setSpeaking / simulate). Accepted from the GM whatever source is active. */
export const API_SOURCE = "api";

export function buildMessage(userId, speaking, source) {
  return {type: MESSAGE_TYPE, userId, speaking: !!speaking, source};
}

/**
 * Decide whether an incoming message may change speaking state on this client.
 * Rules:
 *  - Malformed messages are ignored.
 *  - A client may always report its OWN user (userId === senderId).
 *  - Reporting for ANOTHER user ("relay") is GM-only.
 *  - API messages are GM-only (they are a relay by nature) and accepted whatever source is active.
 *  - Other messages must come from the currently active source (stale messages from a source the GM just turned
 *    off are dropped).
 * @param {object} msg
 * @param {string} senderId
 * @param {object} ctx
 * @param {(userId: string) => boolean} ctx.isGM
 * @param {string} ctx.activeSource
 * @param {(userId: string) => boolean} [ctx.userExists]
 * @returns {{ok: boolean, reason?: string}}
 */
export function authorizeMessage(msg, senderId, {isGM, activeSource, userExists}) {
  if ( !msg || (typeof msg !== "object") ) return {ok: false, reason: "malformed"};
  if ( msg.type !== MESSAGE_TYPE ) return {ok: false, reason: "unknown-type"};
  if ( (typeof msg.userId !== "string") || !msg.userId ) return {ok: false, reason: "malformed"};
  if ( typeof msg.speaking !== "boolean" ) return {ok: false, reason: "malformed"};
  if ( (typeof msg.source !== "string") || !msg.source ) return {ok: false, reason: "malformed"};
  if ( (typeof senderId !== "string") || !senderId ) return {ok: false, reason: "no-sender"};
  if ( userExists && !userExists(msg.userId) ) return {ok: false, reason: "unknown-user"};
  const relay = msg.userId !== senderId;
  if ( relay && !isGM(senderId) ) return {ok: false, reason: "relay-not-gm"};
  if ( msg.source === API_SOURCE ) {
    if ( !isGM(senderId) ) return {ok: false, reason: "api-not-gm"};
    return {ok: true};
  }
  if ( msg.source !== activeSource ) return {ok: false, reason: "inactive-source"};
  return {ok: true};
}
