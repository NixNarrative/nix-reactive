import {FLAGS, MODULE_ID, SETTINGS, debug} from "../constants.mjs";
import {PortraitAnimator} from "../core/animator.mjs";
import {createMeshRecord, reconcileMesh} from "../core/mesh-reconcile.mjs";
import {deriveTalkingPath, resolveLinkedUserId} from "../core/helpers.mjs";
import {animatorOptions} from "../settings.mjs";

/**
 * Client-side portrait effects. Never writes to any document: it only changes the token's PrimarySpriteMesh
 * (texture, scale, position, tint) on this client. The Token's own container and hit area are untouched, so
 * hovering, selecting and double-clicking to open the sheet keep working.
 *
 * Timing (v13 client/canvas/board.mjs #activateTicker): Token render flags are applied on the canvas ticker at
 * UPDATE_PRIORITY.OBJECTS (HIGH - 2), the primary group updates at PRIMARY (NORMAL + 3), and PIXI renders at LOW.
 * Our ticker runs at LOW + 0.5: after every Foundry refresh in the frame and after default CanvasAnimations
 * (LOW + 1), just before the render. So a refresh that resets the mesh is corrected before it is ever drawn.
 * The `refreshToken` hook re-applies immediately too, for refreshes that happen outside the ticker.
 */
export class PortraitVisuals {
  constructor(manager) {
    this.manager = manager;
    /** @type {Map<string, object>} token id -> entry */
    this.entries = new Map();
    this._tick = this.#onTick.bind(this);
    this._tickerOn = false;
    this._unsub = manager.onChange((userId, speaking) => this.#onSpeaking(userId, speaking));
    this._readTint = v => {
      try { return PIXI.Color.shared.setValue(v).toNumber(); } catch { return 0xFFFFFF; }
    };
  }

  get disabled() {
    return game.settings.get(MODULE_ID, SETTINGS.DISABLE_FOR_ME);
  }

  // ---------------------------------------------------------------------------
  //  Hooks
  // ---------------------------------------------------------------------------

  activateHooks() {
    Hooks.on("canvasReady", () => this.scan());
    Hooks.on("canvasTearDown", () => this.clear({restore: false}));
    Hooks.on("drawToken", token => this.track(token));
    Hooks.on("destroyToken", token => {
      // Token Config draws a preview token that shares the real token's id. Destroying that preview (closing or
      // saving the config) must not drop the real portrait, or it freezes in whatever state it was last in.
      if ( token?.isPreview ) return;
      const entry = this.entries.get(token?.id);
      if ( !entry || (entry.token !== token) ) return;
      this.untrack(token.id, {restore: false, token});
    });
    Hooks.on("refreshToken", token => this.#applyNow(token));
    Hooks.on("updateToken", (doc, changes) => {
      const flagsChanged = foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`)
        || foundry.utils.hasProperty(changes, `flags.-=${MODULE_ID}`);
      const imageChanged = foundry.utils.hasProperty(changes, "texture.src");
      const actorChanged = "actorId" in changes;
      if ( (flagsChanged || imageChanged || actorChanged) && doc.object ) this.track(doc.object, {force: true});
    });
    // Linked-user defaults depend on character assignment and ownership.
    Hooks.on("updateUser", (user, changes) => {
      if ( "character" in changes ) this.relink();
      if ( ("active" in changes) && !user.active ) this.manager.clearUser(user.id);
    });
    Hooks.on("userConnected", (user, connected) => {
      if ( !connected ) this.manager.clearUser(user.id);
    });
    Hooks.on("updateActor", (actor, changes) => {
      if ( "ownership" in changes ) this.relink();
    });
    if ( canvas?.ready ) this.scan();
  }

  // ---------------------------------------------------------------------------
  //  Tracking
  // ---------------------------------------------------------------------------

  /** Pick up every reactive token on the current scene. */
  scan() {
    this.clear({restore: false});
    for ( const token of canvas.tokens?.placeables ?? [] ) this.track(token);
  }

  static isReactive(token) {
    if ( !token?.document || token.isPreview ) return false;
    return token.document.getFlag(MODULE_ID, FLAGS.ENABLED) === true;
  }

  /** Start (or refresh) tracking a token if it is marked as a reactive portrait; stop if it no longer is. */
  track(token, {force=false}={}) {
    if ( !token || token.isPreview ) return;
    if ( !PortraitVisuals.isReactive(token) ) {
      if ( this.entries.has(token.id) ) this.untrack(token.id, {restore: true, token});
      return;
    }
    const existing = this.entries.get(token.id);
    if ( existing && !force ) {
      existing.token = token;   // a redraw gives us a new placeable / mesh; the reconcile adapts
      return;
    }
    if ( existing ) this.untrack(token.id, {restore: true, token});

    const now = performance.now();
    const userId = this.#linkedUser(token.document);
    const animator = new PortraitAnimator(animatorOptions(), now);
    animator.setSpeaking(userId ? this.manager.isSpeaking(userId) : false, now);
    const entry = {
      token, userId, animator, rec: createMeshRecord(),
      talkingTexture: null, talkingSrc: null, loadToken: Symbol("load")
    };
    this.entries.set(token.id, entry);
    debug("tracking portrait", token.name, "user", userId);
    this.#loadTalkingTexture(entry);
    this.#ensureTicker();
  }

  untrack(tokenId, {restore=true, token}={}) {
    const entry = this.entries.get(tokenId);
    if ( !entry ) return;
    this.entries.delete(tokenId);
    if ( restore ) this.#restore(token ?? entry.token, entry);
    if ( !this.entries.size ) this.#stopTicker();
  }

  clear({restore=true}={}) {
    for ( const id of [...this.entries.keys()] ) this.untrack(id, {restore});
  }

  /** Re-resolve linked users (character / ownership changed). */
  relink() {
    const now = performance.now();
    for ( const entry of this.entries.values() ) {
      const userId = this.#linkedUser(entry.token.document);
      if ( userId === entry.userId ) continue;
      entry.userId = userId;
      entry.animator.setSpeaking(userId ? this.manager.isSpeaking(userId) : false, now);
    }
  }

  onSettingsChanged() {
    const now = performance.now();
    const options = animatorOptions();
    for ( const entry of this.entries.values() ) entry.animator.configure(options, now);
    if ( this.disabled ) {
      for ( const entry of this.entries.values() ) this.#restore(entry.token, entry);
    }
  }

  // ---------------------------------------------------------------------------
  //  Internals
  // ---------------------------------------------------------------------------

  #linkedUser(doc) {
    const actor = doc.actor;
    const users = game.users.map(u => ({
      id: u.id,
      isGM: u.isGM,
      characterId: u.character?.id ?? null,
      isOwner: actor ? actor.testUserPermission(u, "OWNER") : false
    }));
    return resolveLinkedUserId({
      flagUserId: doc.getFlag(MODULE_ID, FLAGS.USER) || "",
      actorId: actor?.id ?? doc.actorId ?? null,
      users
    });
  }

  /** Preload the talking texture so the swap never flickers. Blank flag -> try `<idle>-talking.<ext>`. */
  async #loadTalkingTexture(entry) {
    const doc = entry.token.document;
    const explicit = (doc.getFlag(MODULE_ID, FLAGS.TALKING_IMAGE) || "").trim();
    const src = explicit || deriveTalkingPath(doc.texture?.src);
    if ( !src ) return;
    const loadToken = entry.loadToken;
    const loader = foundry.canvas ?? globalThis;
    try {
      if ( !explicit ) {
        // Naming rule: only load if the file is there, so a missing file does not spam errors.
        const exists = await (loader.srcExists?.(src) ?? Promise.resolve(true));
        if ( !exists ) return debug("no talking image found at", src);
      }
      const texture = await loader.loadTexture(src);
      if ( entry.loadToken !== loadToken || !this.entries.has(doc.id) ) return;
      if ( !texture ) {
        if ( explicit ) console.warn(`${MODULE_ID} | could not load talking image for ${doc.name}: ${src}`);
        return;
      }
      entry.talkingTexture = texture;
      entry.talkingSrc = src;
      debug("talking image ready", doc.name, src);
    } catch(err) {
      console.warn(`${MODULE_ID} | talking image failed for ${doc.name}`, err);
    }
  }

  #onSpeaking(userId, speaking) {
    const now = performance.now();
    for ( const entry of this.entries.values() ) {
      if ( entry.userId === userId ) entry.animator.setSpeaking(speaking, now);
    }
  }

  #ensureTicker() {
    if ( this._tickerOn || !canvas?.app?.ticker ) return;
    canvas.app.ticker.add(this._tick, this, PIXI.UPDATE_PRIORITY.LOW + 0.5);
    this._tickerOn = true;
  }

  #stopTicker() {
    if ( !this._tickerOn ) return;
    canvas?.app?.ticker?.remove(this._tick, this);
    this._tickerOn = false;
  }

  #onTick() {
    if ( this.disabled ) return;
    const now = performance.now();
    for ( const entry of this.entries.values() ) this.#apply(entry, now);
  }

  #applyNow(token) {
    if ( this.disabled ) return;
    const entry = this.entries.get(token?.id);
    if ( entry && (entry.token === token) ) this.#apply(entry, performance.now());
  }

  #apply(entry, now) {
    const token = entry.token;
    const mesh = token?.mesh;
    if ( !mesh || mesh.destroyed || token.destroyed ) return;
    // A fresh mesh (canvas redraw) starts with a clean record.
    if ( entry.rec.mesh !== mesh ) {
      entry.rec = createMeshRecord();
      entry.rec.mesh = mesh;
    }
    const s = entry.animator.sample(now);
    const idle = token.texture;
    const talking = entry.talkingTexture && !entry.talkingTexture.destroyed ? entry.talkingTexture : null;
    const height = token.document.getSize?.().height ?? (token.h || canvas.grid.size);
    try {
      reconcileMesh(mesh, entry.rec, {
        texture: (s.talking && talking) ? talking : idle,
        brightness: s.brightness,
        pop: s.pop,
        hopPx: s.hop * height
      }, {readTint: this._readTint});
    } catch(err) {
      console.error(`${MODULE_ID} | apply failed for ${token.name}`, err);
    }
  }

  /** Put the mesh back the way Foundry wants it: idle texture, then let Foundry recompute everything. */
  #restore(token, entry) {
    const mesh = token?.mesh;
    if ( mesh && !mesh.destroyed && !token.destroyed ) {
      if ( token.texture && mesh.texture !== token.texture ) mesh.texture = token.texture;
      token.renderFlags.set({refreshMesh: true, refreshPosition: true});
    }
    entry.rec = createMeshRecord();
  }

  destroy() {
    this.clear({restore: true});
    this.#stopTicker();
    this._unsub?.();
  }
}
