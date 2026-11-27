/* nix-reactive: AudioWorklet that measures mic level only (RMS). It never records, stores or sends audio:
 * it posts one number (linear RMS 0..1) to the page every ~50 ms. Runs on the audio thread, so it keeps
 * reporting while the Foundry tab is in the background (page timers get throttled there, this does not). */
class NixReactiveLevelProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._sum = 0;
    this._count = 0;
    this._interval = Math.round(sampleRate * 0.05);
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if ( channel ) {
      for ( let i = 0; i < channel.length; i++ ) this._sum += channel[i] * channel[i];
      this._count += channel.length;
    }
    if ( this._count >= this._interval ) {
      this.port.postMessage(Math.sqrt(this._sum / this._count));
      this._sum = 0;
      this._count = 0;
    }
    return true;
  }
}

registerProcessor("nix-reactive-level", NixReactiveLevelProcessor);
