import {MODULE_ID, SETTINGS, debug} from "../constants.mjs";
import {SpeakingSource} from "../core/sources.mjs";
import {SpeakingDetector, sensitivityToThresholdDb} from "../core/speaking-detector.mjs";
import {MicMonitor} from "../audio/mic-monitor.mjs";
import {runtime} from "../runtime.mjs";
import {BackgroundTicker} from "../foundry/bg-ticker.mjs";

export const MIC_ATTACK_MS = 60;

export function micDetectorOptions() {
  return {
    thresholdDb: sensitivityToThresholdDb(game.settings.get(MODULE_ID, SETTINGS.MIC_SENSITIVITY)),
    attackMs: MIC_ATTACK_MS,
    releaseMs: game.settings.get(MODULE_ID, SETTINGS.MIC_RELEASE_MS)
  };
}

/**
 * "Mic only (talk on Discord)": every client listens to its own mic (levels only) and broadcasts its own
 * start / stop over the module socket. Works with Foundry's A/V fully disabled.
 */
export class MicSource extends SpeakingSource {
  static id = "mic";
  static label = "NIXREACTIVE.Source.mic";
  static broadcast = true;

  constructor(ctx) {
    super(ctx);
    this.monitor = null;
    this.detector = new SpeakingDetector({
      ...micDetectorOptions(),
      onChange: speaking => {
        debug("mic speaking", speaking);
        this.report(this.ctx.selfId(), speaking);
      }
    });
    this._unload = () => this.detector.reset();
    // Stall guard: no level samples for ~1 s while speaking (worklet stalled, device lost, context suspended).
    this._stallTicker = new BackgroundTicker(250, () => {
      if ( this.detector.checkStall(performance.now()) ) debug("mic stalled: forced stop");
    });
  }

  get muted() {
    return game.settings.get(MODULE_ID, SETTINGS.MIC_MUTED);
  }

  /** For the Mic setup window. */
  get status() {
    return {
      running: !!this.monitor?.running,
      suspended: !!this.monitor?.suspended,
      speaking: this.detector.speaking,
      muted: this.muted
    };
  }

  async start() {
    this._stallTicker.start();
    runtime.onMicSettingsChanged = () => {
      this.detector.configure(micDetectorOptions());
      if ( this.muted ) this.detector.reset();
    };
    runtime.onMicDeviceChanged = () => this.#restart();
    window.addEventListener("beforeunload", this._unload);
    await this.#open();
  }

  async stop() {
    this._stallTicker.stop();
    window.removeEventListener("beforeunload", this._unload);
    runtime.onMicSettingsChanged = null;
    runtime.onMicDeviceChanged = null;
    // Say "stopped" while still active so other clients hear it.
    const wasActive = this.active;
    this.active = true;
    this.detector.reset();
    this.active = wasActive;
    await this.monitor?.stop();
    this.monitor = null;
  }

  async #open() {
    if ( !MicMonitor.supported ) {
      ui.notifications.error("NIXREACTIVE.Warn.NoMicSupport", {localize: true});
      return;
    }
    this.monitor = new MicMonitor({
      deviceId: game.settings.get(MODULE_ID, SETTINGS.MIC_DEVICE),
      onLevel: (db, now) => {
        if ( !this.active ) return;
        if ( this.muted ) return;
        this.detector.update(db, now);
      }
    });
    try {
      await this.monitor.start();
      if ( this.monitor.suspended ) ui.notifications.info("NIXREACTIVE.Info.ClickToStartMic", {localize: true});
    } catch(err) {
      console.warn(`${MODULE_ID} | microphone unavailable`, err);
      const key = err?.name === "NotAllowedError" ? "NIXREACTIVE.Warn.MicDenied" : "NIXREACTIVE.Warn.MicFailed";
      ui.notifications.warn(game.i18n.format(key, {error: err?.message ?? String(err)}));
      this.monitor = null;
    }
  }

  async #restart() {
    this.detector.reset();
    await this.monitor?.stop();
    this.monitor = null;
    if ( this.active ) await this.#open();
  }
}
