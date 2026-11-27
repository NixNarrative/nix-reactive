/**
 * Pure speaking detector: turns a stream of audio levels (dBFS) into a stable speaking / not-speaking state.
 * No Foundry and no browser APIs here, so it can be unit-tested in Node.
 *
 * - attack: the level must stay at or above the threshold for `attackMs` before we say "speaking"
 *   (filters clicks, coughs and keyboard taps).
 * - release / hang: once speaking, we only say "stopped" after the level has stayed below the STOP threshold
 *   for `releaseMs` (keeps the portrait lit between words).
 * - hysteresis: the stop threshold is `hysteresisDb` below the start threshold. Without it, a noise floor sitting
 *   right at the threshold keeps poking above it and holds the portrait on through silence; with it, the level
 *   has to fall clearly below where speech started.
 * - stall guard: `checkStall(now)` forces "stopped" if no level sample arrived for `stallMs` while speaking
 *   (worklet stalled, device unplugged, audio context suspended).
 */

export const DEFAULT_HYSTERESIS_DB = 6;
export const DEFAULT_STALL_MS = 1000;

/** Map a 0-100 sensitivity slider to a dBFS threshold. Higher sensitivity = quieter speech counts. */
export function sensitivityToThresholdDb(sensitivity) {
  const s = Math.min(100, Math.max(0, Number(sensitivity) || 0));
  // 0 -> -20 dB (only loud speech), 50 -> -45 dB, 100 -> -70 dB (very quiet speech)
  return -20 - (s * 0.5);
}

/** Convert a linear RMS value (0..1) to dBFS, clamped to -100. */
export function rmsToDb(rms) {
  if ( !(rms > 0) ) return -100;
  return Math.max(-100, 20 * Math.log10(rms));
}

export class SpeakingDetector {
  /**
   * @param {object} [options]
   * @param {number} [options.thresholdDb=-45]
   * @param {number} [options.attackMs=60]
   * @param {number} [options.releaseMs=320]
   * @param {number} [options.hysteresisDb=6]   stop threshold = thresholdDb - hysteresisDb
   * @param {number} [options.stallMs=1000]
   * @param {(speaking: boolean) => void} [options.onChange]
   */
  constructor({thresholdDb=-45, attackMs=60, releaseMs=320, hysteresisDb=DEFAULT_HYSTERESIS_DB,
    stallMs=DEFAULT_STALL_MS, onChange}={}) {
    this.thresholdDb = thresholdDb;
    this.attackMs = attackMs;
    this.releaseMs = releaseMs;
    this.hysteresisDb = hysteresisDb;
    this.stallMs = stallMs;
    this.onChange = onChange ?? null;
    this.speaking = false;
    this._aboveSince = null;
    this._lastAbove = null;
    this._lastSample = null;
  }

  /** Level below which a speaker counts as quiet. */
  get stopThresholdDb() {
    return this.thresholdDb - Math.max(0, this.hysteresisDb || 0);
  }

  configure({thresholdDb, attackMs, releaseMs, hysteresisDb, stallMs}={}) {
    if ( Number.isFinite(thresholdDb) ) this.thresholdDb = thresholdDb;
    if ( Number.isFinite(attackMs) ) this.attackMs = attackMs;
    if ( Number.isFinite(releaseMs) ) this.releaseMs = releaseMs;
    if ( Number.isFinite(hysteresisDb) ) this.hysteresisDb = hysteresisDb;
    if ( Number.isFinite(stallMs) ) this.stallMs = stallMs;
  }

  /**
   * Stall guard: call periodically. Forces "stopped" when speaking and no sample arrived for `stallMs`.
   * @returns {boolean} true if it forced a stop
   */
  checkStall(now) {
    if ( !this.speaking ) return false;
    if ( (this._lastSample !== null) && ((now - this._lastSample) < this.stallMs) ) return false;
    this.reset();
    return true;
  }

  /**
   * Feed one level sample.
   * @param {number} levelDb  Level in dBFS
   * @param {number} now      Timestamp in ms
   * @returns {boolean}       The (possibly new) speaking state
   */
  update(levelDb, now) {
    this._lastSample = now;
    const above = levelDb >= (this.speaking ? this.stopThresholdDb : this.thresholdDb);
    if ( above ) {
      this._lastAbove = now;
      this._aboveSince ??= now;
      if ( !this.speaking && ((now - this._aboveSince) >= this.attackMs) ) this.#set(true);
    } else {
      this._aboveSince = null;
      if ( this.speaking && ((now - (this._lastAbove ?? now)) >= this.releaseMs) ) this.#set(false);
    }
    return this.speaking;
  }

  /** Force the state back to silent (e.g. when the mic stops or is muted). */
  reset() {
    this._aboveSince = null;
    this._lastAbove = null;
    this._lastSample = null;
    if ( this.speaking ) this.#set(false);
  }

  #set(speaking) {
    this.speaking = speaking;
    try { this.onChange?.(speaking); } catch(err) { console.error("nix-reactive | detector onChange failed", err); }
  }
}
