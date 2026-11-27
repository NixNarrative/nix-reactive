import {scaleRgb, textureSwapRatio} from "./helpers.mjs";

/**
 * Applies a portrait's visual values to a token mesh every frame, client-side only.
 *
 * Foundry's own refreshes overwrite the mesh at different times (v13: `_refreshMesh` resets tint/alpha/anchor and,
 * through `mesh.resize`, scale; `_refreshSize` resets scale; `_refreshPosition` resets position; `_draw` swaps the
 * texture). Rather than depending on which refresh ran, we remember the values WE last wrote. If the mesh no longer
 * holds them, Foundry has reset it, and what it holds now is the new baseline. We then write baseline * effect again.
 *
 * Pure: works on any object shaped like a PIXI mesh ({scale:{x,y,set}, position:{x,y,set}, tint, texture}).
 */

/** @returns {object} an empty per-token record */
export function createMeshRecord() {
  return {applied: null, base: {sx: 1, sy: 1, x: 0, y: 0, tint: 0xFFFFFF, tw: 0, th: 0}};
}

/**
 * @param {object} mesh
 * @param {object} rec        from createMeshRecord()
 * @param {object} want
 * @param {object|null} want.texture   texture to show (idle or talking); null = leave as is
 * @param {number} want.brightness     0..1
 * @param {number} want.pop            scale multiplier
 * @param {number} want.hopPx          pixels to lift (screen-up = -y)
 * @param {object} [helpers]
 * @param {(tint: any) => number} [helpers.readTint]   convert mesh.tint to a 0xRRGGBB number
 */
export function reconcileMesh(mesh, rec, want, {readTint=Number}={}) {
  const a = rec.applied;
  const base = rec.base;

  // Detect Foundry resets and take the new baseline.
  if ( !a || (mesh.scale.x !== a.sx) || (mesh.scale.y !== a.sy) ) {
    base.sx = mesh.scale.x;
    base.sy = mesh.scale.y;
    base.tw = texWidth(mesh.texture);
    base.th = texHeight(mesh.texture);
  }
  if ( !a || (mesh.position.x !== a.x) || (mesh.position.y !== a.y) ) {
    base.x = mesh.position.x;
    base.y = mesh.position.y;
  }
  const currentTint = readTint(mesh.tint);
  if ( !a || (currentTint !== a.tint) ) base.tint = currentTint;

  // Texture swap (never to an empty / invalid texture).
  if ( want.texture && (mesh.texture !== want.texture) && (texWidth(want.texture) > 0) ) mesh.texture = want.texture;

  // Scale: keep the on-screen box of the baseline texture, then add the pop.
  const r = textureSwapRatio(base.tw, base.th, texWidth(mesh.texture), texHeight(mesh.texture));
  const pop = Number.isFinite(want.pop) ? want.pop : 1;
  const sx = base.sx * r.x * pop;
  const sy = base.sy * r.y * pop;
  mesh.scale.set(sx, sy);

  const x = base.x;
  const y = base.y - (Number.isFinite(want.hopPx) ? want.hopPx : 0);
  mesh.position.set(x, y);

  const tint = scaleRgb(base.tint, Number.isFinite(want.brightness) ? want.brightness : 1);
  mesh.tint = tint;

  // Read back what the mesh actually holds (ObservablePoint may store floats exactly; this keeps the check honest).
  rec.applied = {sx: mesh.scale.x, sy: mesh.scale.y, x: mesh.position.x, y: mesh.position.y, tint: readTint(mesh.tint)};
  return rec.applied;
}

function texWidth(t) {
  try { return t?.width || t?.orig?.width || 0; } catch { return 0; }
}
function texHeight(t) {
  try { return t?.height || t?.orig?.height || 0; } catch { return 0; }
}
