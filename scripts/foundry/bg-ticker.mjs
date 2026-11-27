/**
 * A repeating timer that keeps running in background tabs.
 *
 * Chrome throttles main-thread timers in hidden tabs (to 1/s, and after 5 minutes hidden to as little as
 * 1/min). Players often have Discord in front and Foundry hidden, and the keepalive / timeout / stall logic needs
 * ticks every ~250 ms. Timers inside a dedicated Worker are not subject to that intensive throttling, so the
 * worker posts a tick and the page reacts to the message. Falls back to setInterval if a Worker can't be made.
 */
const WORKER_SRC = `let t=null;onmessage=e=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data);};`;

export class BackgroundTicker {
  constructor(intervalMs, fn) {
    this.intervalMs = intervalMs;
    this.fn = fn;
    this._worker = null;
    this._timer = null;
    this._url = null;
  }

  start() {
    this.stop();
    const tick = () => {
      try { this.fn(); } catch(err) { console.error("nix-reactive | ticker callback failed", err); }
    };
    try {
      this._url = URL.createObjectURL(new Blob([WORKER_SRC], {type: "text/javascript"}));
      this._worker = new Worker(this._url);
      this._worker.onmessage = tick;
      this._worker.onerror = () => this.#fallback(tick);
      this._worker.postMessage(this.intervalMs);
    } catch {
      this.#fallback(tick);
    }
    return this;
  }

  #fallback(tick) {
    this.#killWorker();
    if ( !this._timer ) this._timer = setInterval(tick, this.intervalMs);
  }

  #killWorker() {
    if ( this._worker ) {
      this._worker.onmessage = null;
      this._worker.terminate();
      this._worker = null;
    }
    if ( this._url ) {
      URL.revokeObjectURL(this._url);
      this._url = null;
    }
  }

  stop() {
    this.#killWorker();
    if ( this._timer ) clearInterval(this._timer);
    this._timer = null;
  }
}
