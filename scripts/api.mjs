import {MODULE_ID} from "./constants.mjs";
import {API_SOURCE} from "./core/protocol.mjs";
import {runtime} from "./runtime.mjs";

/** Accept a User, a user id or a user name. */
function resolveUser(user) {
  if ( !user ) return null;
  if ( typeof user === "object" && user.id ) return game.users.get(user.id) ?? null;
  return game.users.get(user) ?? game.users.getName(user) ?? null;
}

const timers = new Map();

/**
 * Testing API: game.modules.get("nix-reactive").api
 *   setSpeaking(user, true|false)  – GM: shown on every client. Player: only on their own screen.
 *   simulate(user, ms=2000)        – speak for ms, then stop.
 *   speaking()                     – names of users currently speaking (this client).
 */
export function buildApi() {
  return {
    setSpeaking(user, speaking=true) {
      const u = resolveUser(user);
      if ( !u ) throw new Error(`${MODULE_ID} | unknown user: ${user}`);
      if ( !runtime.manager ) throw new Error(`${MODULE_ID} | not ready yet`);
      clearTimeout(timers.get(u.id));
      timers.delete(u.id);
      return runtime.manager.report(u.id, !!speaking, {source: API_SOURCE, broadcast: game.user.isGM});
    },

    simulate(user, ms=2000) {
      const u = resolveUser(user);
      if ( !u ) throw new Error(`${MODULE_ID} | unknown user: ${user}`);
      this.setSpeaking(u.id, true);
      const t = setTimeout(() => {
        timers.delete(u.id);
        this.setSpeaking(u.id, false);
      }, Math.max(50, Number(ms) || 2000));
      timers.set(u.id, t);
      return t;
    },

    speaking() {
      return (runtime.manager?.speakingUsers() ?? []).map(id => game.users.get(id)?.name ?? id);
    },

    /** Register an additional speaking source (must be called during init, before settings exist). */
    registerSource(SourceClass) {
      if ( !runtime.registry ) throw new Error(`${MODULE_ID} | registry not available`);
      return runtime.registry.register(SourceClass);
    },

    /** Discord relay state on this client (host, alive, fallback, extension status, roster), or null. */
    relay() {
      const r = runtime.relay;
      if ( !r ) return null;
      const s = r.state;
      return {
        ...s,
        hostName: s.hostId ? (game.users.get(s.hostId)?.name ?? s.hostId) : null,
        extension: r.extension,
        roster: r.roster,
        fallbackMic: !!r.fallbackMic
      };
    },

    get manager() { return runtime.manager; },
    get visuals() { return runtime.visuals; },
    get source() { return runtime.controller?.current ?? null; }
  };
}
