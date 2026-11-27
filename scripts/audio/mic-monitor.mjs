import {MODULE_ID} from "../constants.mjs";
import {rmsToDb} from "../core/speaking-detector.mjs";

const WORKLET_URL = `modules/${MODULE_ID}/scripts/audio/level-worklet.js`;

/**
 * Listens to this browser's microphone and reports its level in dBFS. Levels only: no recording,
 * nothing leaves the browser. Uses an AudioWorklet (keeps running in background tabs); falls back to an
 * AnalyserNode polled on a timer if worklets are unavailable.
 */
export class MicMonitor {
  /**
   * @param {object} options
   * @param {string} [options.deviceId]
   * @param {(db: number, now: number) => void} options.onLevel
   */
  constructor({deviceId="", onLevel}) {
    this.deviceId = deviceId;
    this.onLevel = onLevel;
    this.stream = null;
    this.context = null;
    this._nodes = [];
    this._timer = null;
    this._resumeHandler = null;
    this.running = false;
  }

  static get supported() {
    return !!(navigator.mediaDevices?.getUserMedia && (globalThis.AudioContext || globalThis.webkitAudioContext));
  }

  /** List audio input devices. Labels are only filled in once mic permission was granted. */
  static async listDevices() {
    if ( !navigator.mediaDevices?.enumerateDevices ) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter(d => d.kind === "audioinput");
  }

  async start() {
    if ( this.running ) return;
    if ( !MicMonitor.supported ) throw new Error("This browser has no microphone / Web Audio support.");
    const audio = {echoCancellation: true, noiseSuppression: true, autoGainControl: false};
    if ( this.deviceId ) audio.deviceId = {exact: this.deviceId};
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({audio, video: false});
    } catch(err) {
      // A saved device that was unplugged: fall back to the default mic.
      if ( this.deviceId && (err?.name === "OverconstrainedError" || err?.name === "NotFoundError") ) {
        delete audio.deviceId;
        this.stream = await navigator.mediaDevices.getUserMedia({audio, video: false});
      } else throw err;
    }
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
    this.context = new Ctx();
    const sourceNode = this.context.createMediaStreamSource(this.stream);
    this._nodes.push(sourceNode);
    this.running = true;

    let usedWorklet = false;
    if ( this.context.audioWorklet ) {
      try {
        await this.context.audioWorklet.addModule(WORKLET_URL);
        const node = new AudioWorkletNode(this.context, "nix-reactive-level", {numberOfOutputs: 1});
        node.port.onmessage = ev => this.#emit(rmsToDb(ev.data));
        // The worklet must be connected to the graph to run; route it through a muted gain so nothing is heard.
        const mute = this.context.createGain();
        mute.gain.value = 0;
        sourceNode.connect(node).connect(mute).connect(this.context.destination);
        this._nodes.push(node, mute);
        usedWorklet = true;
      } catch(err) {
        console.warn(`${MODULE_ID} | AudioWorklet unavailable, using AnalyserNode fallback`, err);
      }
    }
    if ( !usedWorklet ) {
      const analyser = this.context.createAnalyser();
      analyser.fftSize = 1024;
      sourceNode.connect(analyser);
      this._nodes.push(analyser);
      const buf = new Float32Array(analyser.fftSize);
      this._timer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for ( let i = 0; i < buf.length; i++ ) sum += buf[i] * buf[i];
        this.#emit(rmsToDb(Math.sqrt(sum / buf.length)));
      }, 50);
    }

    // Browsers start an AudioContext "suspended" until the user clicks or presses a key on the page.
    if ( this.context.state === "suspended" ) {
      this._resumeHandler = () => this.context?.resume().catch(() => {});
      for ( const ev of ["pointerdown", "keydown"] ) document.addEventListener(ev, this._resumeHandler, {capture: true});
      this.context.resume().catch(() => {});
    }
  }

  get suspended() {
    return this.context?.state === "suspended";
  }

  async stop() {
    this.running = false;
    if ( this._timer ) clearInterval(this._timer);
    this._timer = null;
    if ( this._resumeHandler ) {
      for ( const ev of ["pointerdown", "keydown"] ) document.removeEventListener(ev, this._resumeHandler, {capture: true});
      this._resumeHandler = null;
    }
    for ( const n of this._nodes ) {
      try { n.disconnect(); } catch { /* already disconnected */ }
      if ( n.port ) n.port.onmessage = null;
    }
    this._nodes = [];
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    const ctx = this.context;
    this.context = null;
    if ( ctx && (ctx.state !== "closed") ) await ctx.close().catch(() => {});
  }

  #emit(db) {
    if ( !this.running ) return;
    try { this.onLevel?.(db, performance.now()); } catch(err) { console.error(`${MODULE_ID} | level handler failed`, err); }
  }
}
