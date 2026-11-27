/**
 * Pluggable speaking sources. Pure: no Foundry globals.
 *
 * A source is a class with a static `id` and `label`, built with a context, and started / stopped by the
 * SourceController when the GM's "Speaking source" world setting changes. It reports through
 * `this.report(userId, speaking)`, which forwards to the SpeakingManager with the right options.
 *
 * To add a source (Phase 2 "Discord (StreamKit relay)"):
 *   class DiscordRelaySource extends SpeakingSource {
 *     static id = "discord"; static label = "NIXREACTIVE.Source.discord"; static broadcast = true;
 *     start() { if ( !this.ctx.isSelfGM() ) return; ...listen...; this.report(userId, true); }
 *     stop() { ... }
 *   }
 *   sourceRegistry.register(DiscordRelaySource);   // before the settings are registered (init)
 * Because broadcast = true and the GM is the one reporting, the manager sends it to everyone, and receiving
 * clients accept it only because the sender is a GM.
 */
export class SpeakingSource {
  /** Unique id, stored in the world setting. */
  static id = "";
  /** Localization key or plain label for the setting dropdown. */
  static label = "";
  /** Whether reports from this source are sent to other clients over the module socket. */
  static broadcast = false;

  /**
   * @param {object} ctx
   * @param {import("./speaking-manager.mjs").SpeakingManager} ctx.manager
   * @param {() => string} ctx.selfId
   * @param {() => boolean} ctx.isSelfGM
   */
  constructor(ctx) {
    this.ctx = ctx;
    this.active = false;
  }

  get id() { return this.constructor.id; }

  /** Begin producing reports. May be async. */
  start() {}

  /** Stop producing reports and release resources. May be async. */
  stop() {}

  /** Report a speaking change for a user. */
  report(userId, speaking) {
    if ( !this.active ) return {applied: false, sent: false};
    return this.ctx.manager.report(userId, speaking, {source: this.id, broadcast: this.constructor.broadcast});
  }
}

export class SourceRegistry {
  constructor() {
    /** @type {Map<string, typeof SpeakingSource>} */
    this.sources = new Map();
  }

  register(SourceClass) {
    const id = SourceClass?.id;
    if ( !id || (typeof id !== "string") ) throw new Error("nix-reactive | a speaking source needs a static id");
    if ( this.sources.has(id) ) throw new Error(`nix-reactive | speaking source "${id}" is already registered`);
    this.sources.set(id, SourceClass);
    return SourceClass;
  }

  get(id) {
    return this.sources.get(id) ?? null;
  }

  /** {id: label} for a settings dropdown, plus "off". */
  choices(offLabel="Off") {
    const out = {};
    for ( const [id, cls] of this.sources ) out[id] = cls.label || id;
    out.off = offLabel;
    return out;
  }
}

/**
 * Starts the chosen source and stops the previous one. Clears manager state on every switch.
 */
export class SourceController {
  constructor({registry, manager, ctx}) {
    this.registry = registry;
    this.manager = manager;
    this.ctx = {...ctx, manager};
    this.current = null;
    this._switching = Promise.resolve();
  }

  /** Switch to a source id ("off" or unknown = no source). Calls are serialized. */
  activate(id) {
    this._switching = this._switching.then(() => this.#activate(id)).catch(err => {
      console.error("nix-reactive | source switch failed", err);
    });
    return this._switching;
  }

  async #activate(id) {
    if ( this.current?.id === id ) return;
    if ( this.current ) {
      const old = this.current;
      this.current = null;
      old.active = false;
      await old.stop();
    }
    this.manager.setActiveSource(id || "off");
    const Cls = this.registry.get(id);
    if ( !Cls ) return;
    const source = new Cls(this.ctx);
    source.active = true;
    this.current = source;
    await source.start();
  }
}
