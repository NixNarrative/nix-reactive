/**
 * Pure per-portrait animation state: brightness fade, bounce and which image to show.
 * `sample(now)` gives the visual values for a frame. No Foundry / PIXI here.
 */

export const BOUNCE_MODES = Object.freeze({OFF: "off", ONCE: "once", LOOP: "loop"});

/** Base bounce length at speed 1, in ms. */
export const BOUNCE_BASE_MS = 360;
/** Hop height at strength 1, as a fraction of the token's height. */
export const MAX_HOP = 0.12;
/** Extra scale at strength 1 (0.08 = 8% bigger at the top of the bounce). */
export const MAX_POP = 0.08;

export function defaultAnimatorOptions() {
  return {idleBrightness: 0.5, fadeMs: 200, bounceMode: BOUNCE_MODES.ONCE, bounceStrength: 0.5, bounceSpeed: 1};
}

const easeInOut = t => (t < 0.5) ? (2 * t * t) : (1 - (Math.pow(-2 * t + 2, 2) / 2));

export class PortraitAnimator {
  constructor(options={}, now=0) {
    this.options = {...defaultAnimatorOptions(), ...options};
    this.speaking = false;
    this._fadeFrom = this.options.idleBrightness;
    this._fadeTo = this.options.idleBrightness;
    this._fadeStart = now;
    this._bounceStart = null;
  }

  configure(options={}, now=0) {
    const current = this.#brightness(now);
    this.options = {...this.options, ...options};
    // Retarget the fade from where we are now, so a settings change never jumps.
    this._fadeFrom = current;
    this._fadeTo = this.speaking ? 1 : this.options.idleBrightness;
    this._fadeStart = now;
    if ( this.options.bounceMode === BOUNCE_MODES.OFF ) this._bounceStart = null;
  }

  get bounceDuration() {
    const speed = Math.max(0.1, Number(this.options.bounceSpeed) || 1);
    return BOUNCE_BASE_MS / speed;
  }

  setSpeaking(speaking, now) {
    speaking = !!speaking;
    if ( speaking === this.speaking ) return;
    this._fadeFrom = this.#brightness(now);
    this._fadeTo = speaking ? 1 : this.options.idleBrightness;
    this._fadeStart = now;
    this.speaking = speaking;
    if ( speaking && (this.options.bounceMode !== BOUNCE_MODES.OFF) ) {
      // Start a bounce unless one is still running (avoids a jerk on quick stop/start between words).
      if ( (this._bounceStart === null) || ((now - this._bounceStart) >= this.bounceDuration) ) this._bounceStart = now;
    }
  }

  /** True while something is still moving (fade or bounce). */
  isAnimating(now) {
    if ( (now - this._fadeStart) < this.options.fadeMs ) return true;
    return this._bounceStart !== null && this.#bounceValue(now) !== 0;
  }

  /**
   * @param {number} now
   * @returns {{brightness: number, hop: number, pop: number, talking: boolean}}
   *   brightness 0..1, hop = fraction of token height to lift, pop = scale multiplier (>= 1), talking = show talking image
   */
  sample(now) {
    const b = this.#bounceValue(now);
    const strength = Math.min(1, Math.max(0, Number(this.options.bounceStrength) || 0));
    return {
      brightness: this.#brightness(now),
      hop: b * strength * MAX_HOP,
      pop: 1 + (b * strength * MAX_POP),
      talking: this.speaking
    };
  }

  #brightness(now) {
    const fadeMs = Math.max(0, Number(this.options.fadeMs) || 0);
    if ( fadeMs === 0 ) return this._fadeTo;
    const t = Math.min(1, Math.max(0, (now - this._fadeStart) / fadeMs));
    return this._fadeFrom + ((this._fadeTo - this._fadeFrom) * easeInOut(t));
  }

  /** 0..1 bounce curve value; handles once / loop and finishing the current hop after speech stops. */
  #bounceValue(now) {
    if ( this._bounceStart === null ) return 0;
    const d = this.bounceDuration;
    const elapsed = now - this._bounceStart;
    if ( elapsed < 0 ) return 0;
    const loop = (this.options.bounceMode === BOUNCE_MODES.LOOP);
    if ( elapsed >= d ) {
      if ( loop && this.speaking ) {
        // Keep looping: restart the cycle where it would be.
        this._bounceStart = now - (elapsed % d);
        return Math.sin(Math.PI * ((now - this._bounceStart) / d));
      }
      this._bounceStart = null;
      return 0;
    }
    return Math.sin(Math.PI * (elapsed / d));
  }
}
