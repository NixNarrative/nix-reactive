import {MODULE_ID} from "../constants.mjs";
import {SpeakingSource} from "../core/sources.mjs";

/**
 * "Foundry voice chat": reuse Foundry's own speaking detection (the one that lights the camera dock).
 *
 * v13 source (client/av/master.mjs, av/settings.mjs, applications/apps/av/cameras.mjs):
 *  - Each client analyses only its OWN mic (AVMaster#onAudioLevel). On a change, AVMaster#broadcast sends
 *    game.user.broadcastActivity({av: {speaking}}) over the core "userActivity" socket and calls
 *    ui.webrtc.setUserIsSpeaking(selfId, speaking).
 *  - Every other client gets it in AVSettings#handleUserActivity, which calls ui.webrtc.setUserIsSpeaking(userId, …).
 *  So CameraViews#setUserIsSpeaking is the one point where every client learns every user's state, and this source
 *  never needs to broadcast. Note: Foundry only does this in "Voice Activity" and "Push to Talk" modes; in
 *  "Always on" it computes the state but never calls broadcast().
 */
export class FoundryAVSource extends SpeakingSource {
  static id = "foundry";
  static label = "NIXREACTIVE.Source.foundry";
  static broadcast = false;

  /** The source instance currently listening (the wrapper is installed once and forwards here). */
  static listener = null;
  static installed = false;

  /** Install the wrapper on CameraViews#setUserIsSpeaking. Call once during init/setup. */
  static install() {
    if ( this.installed ) return;
    const forward = (userId, speaking) => {
      try { FoundryAVSource.listener?.report(userId, !!speaking); }
      catch(err) { console.error(`${MODULE_ID} | Foundry A/V forward failed`, err); }
    };

    // v13: foundry.applications.apps.av.CameraViews; CONFIG.ui.webrtc points to it. Fall back to CONFIG in case
    // a later version moves the class.
    const nsPath = "foundry.applications.apps.av.CameraViews.prototype.setUserIsSpeaking";
    const nsClass = foundry.applications?.apps?.av?.CameraViews;
    const target = nsClass?.prototype?.setUserIsSpeaking ? {path: nsPath, cls: nsClass}
      : (CONFIG.ui?.webrtc?.prototype?.setUserIsSpeaking
        ? {path: "CONFIG.ui.webrtc.prototype.setUserIsSpeaking", cls: CONFIG.ui.webrtc} : null);
    if ( !target ) {
      console.warn(`${MODULE_ID} | could not find CameraViews#setUserIsSpeaking; Foundry voice chat source disabled`);
      return;
    }

    if ( globalThis.libWrapper ) {
      libWrapper.register(MODULE_ID, target.path, function(wrapped, userId, speaking, ...rest) {
        const result = wrapped(userId, speaking, ...rest);
        forward(userId, speaking);
        return result;
      }, "WRAPPER");
    } else {
      const proto = target.cls.prototype;
      const original = proto.setUserIsSpeaking;
      proto.setUserIsSpeaking = function(userId, speaking, ...rest) {
        const result = original.call(this, userId, speaking, ...rest);
        forward(userId, speaking);
        return result;
      };
    }
    this.installed = true;
  }

  start() {
    FoundryAVSource.listener = this;
    // Seed with whatever Foundry already knows (e.g. someone is mid-sentence when the GM switches source).
    const activity = game.webrtc?.settings?.activity ?? {};
    for ( const [userId, data] of Object.entries(activity) ) {
      if ( data?.speaking ) this.report(userId, true);
    }
    const settings = game.webrtc?.settings;
    if ( (settings?.world?.mode === 0) && game.user.isGM ) {   // AVSettings.AV_MODES.DISABLED
      ui.notifications.warn("NIXREACTIVE.Warn.FoundryAVDisabled", {localize: true});
    }
    else if ( (settings?.world?.mode > 0) && (settings?.client?.voice?.mode === "always") ) {
      ui.notifications.warn("NIXREACTIVE.Warn.FoundryAVAlwaysOn", {localize: true});
    }
  }

  stop() {
    if ( FoundryAVSource.listener === this ) FoundryAVSource.listener = null;
  }
}
