import {MODULE_ID, SETTINGS} from "../constants.mjs";
import {MicMonitor} from "../audio/mic-monitor.mjs";
import {SpeakingDetector, sensitivityToThresholdDb} from "../core/speaking-detector.mjs";
import {MIC_ATTACK_MS} from "../sources/mic.mjs";
import {runtime} from "../runtime.mjs";

const {ApplicationV2} = foundry.applications.api;

/** dBFS range shown on the level meter. */
const METER_MIN = -80;
const METER_MAX = -10;
const toPct = db => Math.round(100 * Math.min(1, Math.max(0, (db - METER_MIN) / (METER_MAX - METER_MIN))));

/**
 * Per-player microphone setup: device, sensitivity, hang time, live level meter and a "speaking" light.
 * Uses its own temporary mic monitor while open (levels only), stopped when the window closes.
 */
export class MicSetupApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "nix-reactive-mic-setup",
    tag: "form",
    classes: ["nix-reactive-mic-setup"],
    window: {title: "NIXREACTIVE.MicSetup.Title", icon: "fa-solid fa-microphone", contentClasses: ["standard-form"]},
    position: {width: 460, height: "auto"},
    form: {handler: MicSetupApp.#onSubmit, closeOnSubmit: true},
    actions: {test: MicSetupApp.#onTest}
  };

  #monitor = null;
  #detector = null;
  #devices = [];

  async _prepareContext() {
    try { this.#devices = await MicMonitor.listDevices(); } catch { this.#devices = []; }
    return {
      deviceId: game.settings.get(MODULE_ID, SETTINGS.MIC_DEVICE),
      sensitivity: game.settings.get(MODULE_ID, SETTINGS.MIC_SENSITIVITY),
      releaseMs: game.settings.get(MODULE_ID, SETTINGS.MIC_RELEASE_MS),
      muted: game.settings.get(MODULE_ID, SETTINGS.MIC_MUTED),
      source: game.settings.get(MODULE_ID, SETTINGS.SOURCE)
    };
  }

  async _renderHTML(context) {
    const t = k => game.i18n.localize(`NIXREACTIVE.MicSetup.${k}`);
    const esc = foundry.utils.escapeHTML ?? (s => String(s));
    const devices = [`<option value="">${esc(t("DefaultDevice"))}</option>`].concat(this.#devices.map((d, i) => {
      const label = d.label || `${t("Microphone")} ${i + 1}`;
      return `<option value="${esc(d.deviceId)}"${d.deviceId === context.deviceId ? " selected" : ""}>${esc(label)}</option>`;
    })).join("");
    const html = document.createElement("div");
    html.innerHTML = `
      ${context.source !== "mic" ? `<p class="notification warning">${esc(t("NotMicSource"))}</p>` : ""}
      <p class="hint">${esc(t("Privacy"))}</p>
      <div class="form-group">
        <label>${esc(t("Device"))}</label>
        <div class="form-fields"><select name="deviceId">${devices}</select></div>
        <p class="hint">${esc(t("DeviceHint"))}</p>
      </div>
      <div class="form-group">
        <label>${esc(t("Sensitivity"))}</label>
        <div class="form-fields"><range-picker name="sensitivity" value="${context.sensitivity}" min="0" max="100" step="1"></range-picker></div>
      </div>
      <div class="form-group">
        <label>${esc(t("Release"))}</label>
        <div class="form-fields"><range-picker name="releaseMs" value="${context.releaseMs}" min="150" max="800" step="10"></range-picker></div>
        <p class="hint">${esc(t("ReleaseHint"))}</p>
      </div>
      <div class="form-group">
        <label>${esc(t("Muted"))}</label>
        <div class="form-fields"><input type="checkbox" name="muted"${context.muted ? " checked" : ""}></div>
        <p class="hint">${esc(t("MutedHint"))}</p>
      </div>
      <div class="nix-reactive-meter-row">
        <button type="button" data-action="test"><i class="fa-solid fa-play"></i> <span>${esc(t("Test"))}</span></button>
        <div class="nix-reactive-meter"><div class="bar"></div><div class="threshold"></div></div>
        <span class="nix-reactive-light" data-tooltip="${esc(t("SpeakingLight"))}"></span>
      </div>
      <div class="nix-reactive-live">
        <span class="nix-reactive-light live" data-tooltip="${esc(t("LiveLight"))}"></span>
        <span class="nix-reactive-live-text"></span>
      </div>
      <p class="notification warning nix-reactive-suspended" hidden>${esc(t("Suspended"))}</p>
      <footer class="form-footer">
        <button type="submit"><i class="fa-solid fa-floppy-disk"></i> ${esc(t("Save"))}</button>
      </footer>`;
    return html;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(...result.children);
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.#updateThresholdMarker();
    this.element.addEventListener("input", () => {
      this.#updateThresholdMarker();
      this.#detector?.configure(this.#formDetectorOptions());
    });
    this.element.querySelector('[name="deviceId"]')?.addEventListener("change", () => {
      if ( this.#monitor ) this.#startTest();   // restart the test on the new device
    });
    // Live state of the REAL speaking source (what everyone else sees), refreshed while the window is open.
    clearInterval(this.#statusTimer);
    this.#statusTimer = setInterval(() => this.#updateLiveStatus(), 200);
    this.#updateLiveStatus();
  }

  async _onClose(options) {
    clearInterval(this.#statusTimer);
    this.#statusTimer = null;
    await this.#stopTest();
    return super._onClose?.(options);
  }

  #statusTimer = null;

  #updateLiveStatus() {
    const el = this.element;
    if ( !el ) return;
    const t = k => game.i18n.localize(`NIXREACTIVE.MicSetup.${k}`);
    const source = runtime.controller?.current ?? null;
    const status = source?.status ?? null;          // MicSource (or the Discord fallback mic) exposes .status
    const portraitTalking = !!runtime.manager?.isSpeaking(game.user.id);
    let text;
    if ( !source ) text = t("LiveOff");
    else if ( !status ) text = game.i18n.format("NIXREACTIVE.MicSetup.LiveOther", {source: source.id});
    else if ( status.muted ) text = t("LiveMuted");
    else if ( !status.running ) text = t("LiveNoMic");
    else text = portraitTalking ? t("LiveTalking") : t("LiveQuiet");
    if ( source && !status ) text += ` ${portraitTalking ? t("LiveTalking") : t("LiveQuiet")}`;
    el.querySelector(".nix-reactive-live-text").textContent = text;
    el.querySelector(".nix-reactive-light.live")?.classList.toggle("on", portraitTalking);
    const suspended = !!status?.suspended || !!this.#monitor?.suspended;
    const hint = el.querySelector(".nix-reactive-suspended");
    if ( hint ) hint.hidden = !suspended;
  }

  #formValues() {
    const form = this.element;
    return {
      deviceId: form.querySelector('[name="deviceId"]')?.value ?? "",
      sensitivity: Number(form.querySelector('[name="sensitivity"]')?.value ?? 60),
      releaseMs: Number(form.querySelector('[name="releaseMs"]')?.value ?? 320),
      muted: !!form.querySelector('[name="muted"]')?.checked
    };
  }

  #formDetectorOptions() {
    const v = this.#formValues();
    return {thresholdDb: sensitivityToThresholdDb(v.sensitivity), attackMs: MIC_ATTACK_MS, releaseMs: v.releaseMs};
  }

  #updateThresholdMarker() {
    const marker = this.element?.querySelector(".nix-reactive-meter .threshold");
    if ( marker ) marker.style.left = `${toPct(this.#formDetectorOptions().thresholdDb)}%`;
  }

  async #startTest() {
    await this.#stopTest();
    const bar = this.element.querySelector(".nix-reactive-meter .bar");
    const light = this.element.querySelector(".nix-reactive-light");
    this.#detector = new SpeakingDetector({
      ...this.#formDetectorOptions(),
      onChange: s => light?.classList.toggle("on", s)
    });
    this.#monitor = new MicMonitor({
      deviceId: this.#formValues().deviceId,
      onLevel: (db, now) => {
        if ( bar ) bar.style.width = `${toPct(db)}%`;
        this.#detector?.update(db, now);
      }
    });
    try {
      await this.#monitor.start();
      this.#setTestButton(true);
      // Labels appear once permission is granted: refresh the device list (keeps the test running).
      if ( this.#devices.every(d => !d.label) ) {
        this.#devices = await MicMonitor.listDevices();
        const select = this.element.querySelector('[name="deviceId"]');
        const current = select?.value ?? "";
        if ( select ) {
          for ( const [i, d] of this.#devices.entries() ) {
            const opt = [...select.options].find(o => o.value === d.deviceId);
            if ( opt ) opt.textContent = d.label || opt.textContent;
            else if ( d.deviceId ) select.add(new Option(d.label || `Microphone ${i + 1}`, d.deviceId));
          }
          select.value = current;
        }
      }
    } catch(err) {
      ui.notifications.warn(game.i18n.format("NIXREACTIVE.Warn.MicFailed", {error: err?.message ?? String(err)}));
      await this.#stopTest();
    }
  }

  async #stopTest() {
    const m = this.#monitor;
    this.#monitor = null;
    this.#detector = null;
    await m?.stop();
    this.#setTestButton(false);
    this.element?.querySelector(".nix-reactive-light")?.classList.remove("on");
    const bar = this.element?.querySelector(".nix-reactive-meter .bar");
    if ( bar ) bar.style.width = "0%";
  }

  #setTestButton(running) {
    const btn = this.element?.querySelector('[data-action="test"]');
    if ( !btn ) return;
    btn.querySelector("i").className = running ? "fa-solid fa-stop" : "fa-solid fa-play";
    btn.querySelector("span").textContent = game.i18n.localize(`NIXREACTIVE.MicSetup.${running ? "StopTest" : "Test"}`);
  }

  static async #onTest() {
    if ( this.#monitor ) await this.#stopTest();
    else await this.#startTest();
  }

  static async #onSubmit() {
    const v = this.#formValues();
    await this.#stopTest();
    const set = (k, val) => game.settings.set(MODULE_ID, k, val);
    if ( v.deviceId !== game.settings.get(MODULE_ID, SETTINGS.MIC_DEVICE) ) await set(SETTINGS.MIC_DEVICE, v.deviceId);
    await set(SETTINGS.MIC_SENSITIVITY, v.sensitivity);
    await set(SETTINGS.MIC_RELEASE_MS, v.releaseMs);
    await set(SETTINGS.MIC_MUTED, v.muted);
  }
}
