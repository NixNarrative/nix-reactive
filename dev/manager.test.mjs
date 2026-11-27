import {test, eq, ok, deepEq, run} from "./_harness.mjs";
import {SpeakingManager} from "../scripts/core/speaking-manager.mjs";
import {authorizeMessage, buildMessage, API_SOURCE} from "../scripts/core/protocol.mjs";
import {SourceController, SourceRegistry, SpeakingSource} from "../scripts/core/sources.mjs";

const USERS = {gm: true, nethtari: false, bob: false};
const isGM = id => USERS[id] === true;

/** A fake Foundry world: several clients joined by a fake module socket (never echoes to the sender). */
function makeWorld(activeSource="mic", clock={t: 0}) {
  const clients = {};
  for ( const id of Object.keys(USERS) ) {
    const sent = [];
    const mgr = new SpeakingManager({
      selfId: () => id,
      isGM,
      now: () => clock.t,
      userExists: u => u in USERS,
      send: msg => {
        sent.push(msg);
        for ( const [otherId, other] of Object.entries(clients) ) {
          if ( otherId !== id ) other.mgr.receive(structuredClone(msg), id);   // server appends the real sender
        }
      },
      activeSource
    });
    const log = [];
    mgr.onChange((u, s) => log.push(`${u}:${s}`));
    clients[id] = {mgr, sent, log};
  }
  return clients;
}

// ---- protocol ---------------------------------------------------------------

test("protocol: own report accepted from active source", () => {
  deepEq(authorizeMessage(buildMessage("bob", true, "mic"), "bob", {isGM, activeSource: "mic"}), {ok: true});
});

test("protocol: malformed messages rejected", () => {
  const ctx = {isGM, activeSource: "mic"};
  eq(authorizeMessage(null, "bob", ctx).reason, "malformed");
  eq(authorizeMessage({type: "x"}, "bob", ctx).reason, "unknown-type");
  eq(authorizeMessage({type: "speaking", userId: "bob", speaking: "yes", source: "mic"}, "bob", ctx).reason, "malformed");
  eq(authorizeMessage({type: "speaking", userId: "", speaking: true, source: "mic"}, "bob", ctx).reason, "malformed");
  eq(authorizeMessage(buildMessage("bob", true, "mic"), undefined, ctx).reason, "no-sender");
});

test("protocol: relay for another user only from a GM", () => {
  const ctx = {isGM, activeSource: "discord"};
  eq(authorizeMessage(buildMessage("nethtari", true, "discord"), "bob", ctx).reason, "relay-not-gm");
  deepEq(authorizeMessage(buildMessage("nethtari", true, "discord"), "gm", ctx), {ok: true});
});

test("protocol: stale source rejected; API accepted only from GM, whatever the source", () => {
  eq(authorizeMessage(buildMessage("bob", true, "mic"), "bob", {isGM, activeSource: "foundry"}).reason, "inactive-source");
  deepEq(authorizeMessage(buildMessage("bob", true, API_SOURCE), "gm", {isGM, activeSource: "off"}), {ok: true});
  eq(authorizeMessage(buildMessage("bob", true, API_SOURCE), "bob", {isGM, activeSource: "off"}).reason, "api-not-gm");
});

test("protocol: unknown user rejected", () => {
  const r = authorizeMessage(buildMessage("ghost", true, "mic"), "gm", {isGM, activeSource: "mic", userExists: u => u in USERS});
  eq(r.reason, "unknown-user");
});

// ---- manager ---------------------------------------------------------------

test("mic flow: a player's own report applies locally AND reaches every other client", () => {
  const w = makeWorld("mic");
  const r = w.bob.mgr.report("bob", true, {source: "mic", broadcast: true});
  deepEq(r, {applied: true, sent: true});
  for ( const id of Object.keys(USERS) ) eq(w[id].mgr.isSpeaking("bob"), true, `${id} sees bob`);
  eq(w.bob.log.join(), "bob:true", "sender applied its own state (socket does not echo)");
  w.bob.mgr.report("bob", false, {source: "mic", broadcast: true});
  for ( const id of Object.keys(USERS) ) eq(w[id].mgr.isSpeaking("bob"), false, `${id} sees bob stop`);
});

test("duplicate reports do not re-fire listeners", () => {
  const w = makeWorld("mic");
  w.bob.mgr.report("bob", true, {source: "mic", broadcast: true});
  w.bob.mgr.report("bob", true, {source: "mic", broadcast: true});
  eq(w.gm.log.join(), "bob:true");
});

test("reports from an inactive source are ignored", () => {
  const w = makeWorld("foundry");
  const r = w.bob.mgr.report("bob", true, {source: "mic", broadcast: true});
  deepEq(r, {applied: false, sent: false});
  eq(w.gm.mgr.isSpeaking("bob"), false);
});

test("foundry flow: broadcast=false never touches the socket", () => {
  const w = makeWorld("foundry");
  // Foundry already delivers state to every client; each client reports locally.
  for ( const id of Object.keys(USERS) ) w[id].mgr.report("nethtari", true, {source: "foundry", broadcast: false});
  for ( const id of Object.keys(USERS) ) { eq(w[id].sent.length, 0); eq(w[id].mgr.isSpeaking("nethtari"), true); }
});

test("relay: GM reporting for another user is broadcast and accepted everywhere", () => {
  const w = makeWorld("discord");
  const r = w.gm.mgr.report("nethtari", true, {source: "discord", broadcast: true});
  deepEq(r, {applied: true, sent: true});
  eq(w.nethtari.mgr.isSpeaking("nethtari"), true);
  eq(w.bob.mgr.isSpeaking("nethtari"), true);
});

test("relay: a player cannot relay for someone else (local only, nothing sent)", () => {
  const w = makeWorld("discord");
  const r = w.bob.mgr.report("nethtari", true, {source: "discord", broadcast: true});
  deepEq(r, {applied: true, sent: false});
  eq(w.gm.mgr.isSpeaking("nethtari"), false);
  // and a forged message straight onto the socket is rejected by receivers
  const res = w.gm.mgr.receive(buildMessage("nethtari", true, "discord"), "bob");
  eq(res.reason, "relay-not-gm");
  eq(w.gm.mgr.isSpeaking("nethtari"), false);
});

test("API: GM setSpeaking broadcasts even when the source is off; player API is local only", () => {
  const w = makeWorld("off");
  w.gm.mgr.report("bob", true, {source: API_SOURCE, broadcast: true});
  eq(w.nethtari.mgr.isSpeaking("bob"), true);
  const r = w.bob.mgr.report("nethtari", true, {source: API_SOURCE, broadcast: true});
  eq(r.sent, false);
  eq(w.gm.mgr.isSpeaking("nethtari"), false);
  eq(w.bob.mgr.isSpeaking("nethtari"), true);
});

test("switching source clears all speaking state", () => {
  const w = makeWorld("mic");
  w.bob.mgr.report("bob", true, {source: "mic", broadcast: true});
  w.gm.mgr.setActiveSource("foundry");
  eq(w.gm.mgr.isSpeaking("bob"), false);
  eq(w.gm.log.join(), "bob:true,bob:false");
});

test("clearUser silences a disconnected user", () => {
  const w = makeWorld("mic");
  w.bob.mgr.report("bob", true, {source: "mic", broadcast: true});
  w.gm.mgr.clearUser("bob");
  eq(w.gm.mgr.isSpeaking("bob"), false);
  deepEq(w.gm.mgr.speakingUsers(), []);
});

// ---- sources ---------------------------------------------------------------

class FakeSelfSource extends SpeakingSource {
  static id = "fake";
  static label = "Fake";
  static broadcast = true;
  start() { this.started = true; }
  stop() { this.stopped = true; }
}

class FakeRelaySource extends SpeakingSource {
  static id = "relay";
  static label = "Relay";
  static broadcast = true;
  start() { this.isGMClient = this.ctx.isSelfGM(); }
}

test("registry: ids unique, choices include off", () => {
  const reg = new SourceRegistry();
  reg.register(FakeSelfSource);
  let threw = false;
  try { reg.register(FakeSelfSource); } catch { threw = true; }
  ok(threw, "duplicate id rejected");
  deepEq(reg.choices("Off"), {fake: "Fake", off: "Off"});
});

test("controller: switching starts/stops sources and stale instances cannot report", async () => {
  const reg = new SourceRegistry();
  reg.register(FakeSelfSource);
  reg.register(FakeRelaySource);
  const w = makeWorld("off");
  const ctl = new SourceController({registry: reg, manager: w.bob.mgr, ctx: {selfId: () => "bob", isSelfGM: () => false}});
  await ctl.activate("fake");
  const first = ctl.current;
  ok(first.started);
  eq(w.bob.mgr.activeSource, "fake");
  // other clients must also be on "fake" to accept it (world setting is shared)
  w.gm.mgr.setActiveSource("fake");
  first.report("bob", true);
  eq(w.gm.mgr.isSpeaking("bob"), true, "source -> manager -> socket -> other client");
  await ctl.activate("off");
  ok(first.stopped);
  eq(ctl.current, null);
  eq(w.bob.mgr.isSpeaking("bob"), false, "cleared on switch");
  const r = first.report("bob", true);
  eq(r.applied, false, "a stopped source is ignored");
});

test("relay source on a player client cannot broadcast for others", async () => {
  const reg = new SourceRegistry();
  reg.register(FakeRelaySource);
  const w = makeWorld("relay");
  const ctl = new SourceController({registry: reg, manager: w.bob.mgr, ctx: {selfId: () => "bob", isSelfGM: () => false}});
  await ctl.activate("relay");
  eq(ctl.current.isGMClient, false);
  ctl.current.report("nethtari", true);
  eq(w.gm.mgr.isSpeaking("nethtari"), false);
});

// ---- keepalive / timeout ----------------------------------------------------

function tickAll(w, clock) {
  for ( const c of Object.values(w) ) c.mgr.tick(clock.t);
}

test("keepalive: a long speech keeps the speaker lit everywhere (resent every 2 s)", () => {
  const clock = {t: 0};
  const w = makeWorld("mic", clock);
  w.bob.mgr.report("bob", true, {source: "mic", broadcast: true});
  for ( clock.t = 250; clock.t <= 20000; clock.t += 250 ) tickAll(w, clock);
  eq(w.gm.mgr.isSpeaking("bob"), true, "still speaking after 20 s");
  eq(w.nethtari.mgr.isSpeaking("bob"), true);
  const keepalives = w.bob.sent.filter(m => m.speaking).length - 1;
  ok(keepalives >= 9 && keepalives <= 10, `about one keepalive per 2 s, got ${keepalives}`);
});

test("keepalive stops once the speaker stops", () => {
  const clock = {t: 0};
  const w = makeWorld("mic", clock);
  w.bob.mgr.report("bob", true, {source: "mic", broadcast: true});
  clock.t = 1000;
  w.bob.mgr.report("bob", false, {source: "mic", broadcast: true});
  const before = w.bob.sent.length;
  for ( clock.t = 1250; clock.t <= 10000; clock.t += 250 ) tickAll(w, clock);
  eq(w.bob.sent.length, before, "no messages after stop");
});

test("timeout: a crashed sender (no stop, no keepalive) goes silent after ~5 s on receivers", () => {
  const clock = {t: 0};
  const w = makeWorld("mic", clock);
  w.bob.mgr.report("bob", true, {source: "mic", broadcast: true});
  // bob's tab dies: bob never ticks again; the others keep ticking
  for ( clock.t = 250; clock.t < 5000; clock.t += 250 ) { w.gm.mgr.tick(clock.t); w.nethtari.mgr.tick(clock.t); }
  eq(w.gm.mgr.isSpeaking("bob"), true, "still lit before 5 s");
  clock.t = 5000;
  const r = w.gm.mgr.tick(clock.t);
  deepEq(r.expired, ["bob"]);
  eq(w.gm.mgr.isSpeaking("bob"), false);
  w.nethtari.mgr.tick(clock.t);
  eq(w.nethtari.mgr.isSpeaking("bob"), false);
});

test("timeout applies to relayed users; the relay host's keepalives hold them on", () => {
  const clock = {t: 0};
  const w = makeWorld("discord", clock);
  w.gm.mgr.report("nethtari", true, {source: "discord", broadcast: true});
  for ( clock.t = 250; clock.t <= 12000; clock.t += 250 ) tickAll(w, clock);
  eq(w.bob.mgr.isSpeaking("nethtari"), true, "held on by GM keepalives");
  // relay host disappears
  for ( ; clock.t <= 18000; clock.t += 250 ) { w.bob.mgr.tick(clock.t); w.nethtari.mgr.tick(clock.t); }
  eq(w.bob.mgr.isSpeaking("nethtari"), false, "dropped after the relay went quiet");
  eq(w.nethtari.mgr.isSpeaking("nethtari"), false);
});

test("timeout never drops a user this client reports locally (own mic, Foundry A/V)", () => {
  const clock = {t: 0};
  const w = makeWorld("foundry", clock);
  w.gm.mgr.report("nethtari", true, {source: "foundry", broadcast: false});
  for ( clock.t = 250; clock.t <= 30000; clock.t += 250 ) w.gm.mgr.tick(clock.t);
  eq(w.gm.mgr.isSpeaking("nethtari"), true);
});

run("manager.test.mjs");
