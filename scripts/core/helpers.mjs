/**
 * Small pure helpers (no Foundry globals).
 */

/**
 * `<idle-name>-talking.<ext>` in the same folder. Keeps any query string.
 * Returns null when the path has no file extension.
 * @param {string} src
 * @returns {string|null}
 */
export function deriveTalkingPath(src) {
  if ( !src || (typeof src !== "string") ) return null;
  const q = src.search(/[?#]/);
  const path = q >= 0 ? src.slice(0, q) : src;
  const rest = q >= 0 ? src.slice(q) : "";
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");
  if ( (dot <= slash + 1) ) return null;   // no extension, or a dot-file
  const base = path.slice(0, dot);
  if ( base.endsWith("-talking") ) return null; // the idle image is already a talking image
  return `${base}-talking${path.slice(dot)}${rest}`;
}

/**
 * Pick the user whose voice drives a portrait.
 * @param {object} args
 * @param {string} [args.flagUserId]     Explicit override from the token flags ("" = automatic)
 * @param {string} [args.actorId]
 * @param {Array<{id: string, isGM: boolean, characterId?: string|null, isOwner: boolean}>} args.users
 *   isOwner = the user has OWNER permission on the actor
 * @returns {string|null}
 */
export function resolveLinkedUserId({flagUserId, actorId, users}) {
  if ( flagUserId && users.some(u => u.id === flagUserId) ) return flagUserId;
  if ( !actorId ) return null;
  const byCharacter = users.find(u => !u.isGM && (u.characterId === actorId));
  if ( byCharacter ) return byCharacter.id;
  const anyCharacter = users.find(u => u.characterId === actorId);
  if ( anyCharacter ) return anyCharacter.id;
  const owner = users.find(u => !u.isGM && u.isOwner);
  return owner?.id ?? null;
}

/**
 * Multiply a 0xRRGGBB colour by a brightness factor.
 * @param {number} rgb
 * @param {number} factor  0..1
 */
export function scaleRgb(rgb, factor) {
  const f = Math.min(1, Math.max(0, Number(factor)));
  const n = Number(rgb) >>> 0;
  const r = Math.round(((n >> 16) & 0xFF) * f);
  const g = Math.round(((n >> 8) & 0xFF) * f);
  const b = Math.round((n & 0xFF) * f);
  return (r << 16) | (g << 8) | b;
}

/**
 * Scale factors that make a texture of size (w, h) cover the same on-screen box as a texture of size (bw, bh)
 * would at scale 1. Same aspect ratio (within 2%): exact fit. Different aspect: uniform "contain" so the
 * talking image stays inside the idle image's box without stretching.
 */
export function textureSwapRatio(bw, bh, w, h) {
  if ( !(bw > 0 && bh > 0 && w > 0 && h > 0) ) return {x: 1, y: 1};
  const rx = bw / w;
  const ry = bh / h;
  if ( Math.abs((rx / ry) - 1) <= 0.02 ) return {x: rx, y: ry};
  const k = Math.min(rx, ry);
  return {x: k, y: k};
}
