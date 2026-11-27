import {test, eq, ok, deepEq, run} from "./_harness.mjs";
import {
  PAGE_TAG, RelayCoordinator, buildDiscordMap, buildPageMessage, validatePageMessage, FALLBACK_AFTER_MS
} from "../scripts/core/relay.mjs";
import {SpeakingManager} from "../scripts/core/speaking-manager.mjs";

const ID = "123456789012345678";
const msg = (type, payload, extra={}) => ({tag: PAGE_TAG, dir: "to-page", type, payload, ...extra});

// ---- page message validation --------------------------------------------------

test("page: valid messages are normalized", () => {
  deepEq(validatePageMessage(msg("speaking", {discordId: ID, speaking: true})),
    {type: "speaking", payload: {discordId: ID, speaking: true}});
  deepEq(validatePageMessage(msg("status", {streamkit: true, lastEventAt: 5, version: "0.2.0", junk: 1})),
    {type: "status", payload: {streamkit: true, lastEventAt: 5, version: "0.2.0"}});
  deepEq(validatePageMessage(msg("roster", {users: [{id: ID, name: " Neth ", nick: ""}, {id: "bad"}]})),
    {type: "roster", payload: {users: [{id: ID, name: "Neth", nick: null}]}});
});

test("page: wrong tag / direction / shape rejected", () => {
  eq(validatePageMessage(null), null);
  eq(validatePageMessage({...msg("speaking", {discordId: ID, speaking: true}), tag: "other"}), null);
  eq(validatePageMessage({...msg("speaking", {discordId: ID, speaking: true}), dir: "to-ext"}), null, "our own outgoing messages");
  eq(validatePageMessage(msg("speaking", {discordId: "abc", speaking: true})), null);
  eq(validatePageMessage(msg("speaking", {discordId: ID, speaking: "yes"})), null);
  eq(validatePageMessage(msg("status", {streamkit: "true"})), null);
  eq(validatePageMessage(msg("roster", {users: "x"})), null);
  eq(validatePageMessage(msg("roster", {users: new Array(500).fill({id: ID})})), null, "oversized");
  eq(validatePageMessage(msg("evil", {})), null);
  eq(validatePageMessage(msg("speaking", null)), null);
});

test("page: outgoing messages carry the tag and the to-ext direction", () => {
  deepEq(buildPageMessage("hello"), {tag: PAGE_TAG, dir: "to-ext", type: "hello", payload: {}});
});

test("discord map: invalid ids, unknown users and duplicates skipped", () => {
  const map = buildDiscordMap({u1: ID, u2: "nope", u3: ID, ghost: "999999999999999999"}, id => id !== "ghost");
  eq(map.get(ID), "u1");
  eq(map.size, 1);
});

// ---- election / heartbeat / fallback ----------------------------------------

const GMS = new Set(["gmA", "gmB", "relayUser"]);
const isGM = id => GMS.has(id);

/** Several clients joined by a fake socket. */
function makeCluster(ids, clock) {
  const nodes = {};
  for ( const id of ids ) {
    const changes = [];
    nodes[id] = {
      changes,
      coord: new RelayCoordinator({
        selfId: () => id, isGM, now: () => clock.t,
        send: m => { for ( const [other, n] of Object.entries(nodes) ) if ( other !== id ) n.coord.receiveStatus(structuredClone(m), id); },
        onChange: s => changes.push(s)
      })
    };
  }
  return nodes;
}
const tickAll = (nodes, clock) => Object.values(nodes).forEach(n => n.coord.tick(clock.t));
function advance(nodes, clock, ms, step=250) {
  const end = clock.t + ms;
  for ( ; clock.t < end; ) { clock.t += step; tickAll(nodes, clock); }
}

test("election: one GM with the extension becomes host for everyone", () => {
  const clock = {t: 0};
  const n = makeCluster(["gmA", "relayUser", "p1"], clock);
  n.relayUser.coord.setLocal({candidate: true, streamkit: true});
  advance(n, clock, 1000);
  for ( const id of ["gmA", "relayUser", "p1"] ) eq(n[id].coord.state.hostId, "relayUser", id);
  eq(n.relayUser.coord.state.isHost, true);
  eq(n.p1.coord.state.alive, true);
});

test("election: several GMs with the extension -> lowest user id hosts, others stand by", () => {
  const clock = {t: 0};
  const n = makeCluster(["gmB", "gmA", "p1"], clock);
  n.gmB.coord.setLocal({candidate: true, streamkit: true});
  n.gmA.coord.setLocal({candidate: true, streamkit: true});
  advance(n, clock, 3000);
  for ( const id of ["gmA", "gmB", "p1"] ) eq(n[id].coord.state.hostId, "gmA", id);
  eq(n.gmB.coord.state.isHost, false);
  // gmA closes Foundry: gmB takes over after the TTL
  delete n.gmA;
  advance(n, clock, 7000);
  eq(n.gmB.coord.state.isHost, true, "hand-over");
  eq(n.p1.coord.state.hostId, "gmB");
});

test("election: a candidate that leaves announces it immediately", () => {
  const clock = {t: 0};
  const n = makeCluster(["gmA", "gmB"], clock);
  n.gmA.coord.setLocal({candidate: true, streamkit: true});
  n.gmB.coord.setLocal({candidate: true, streamkit: true});
  advance(n, clock, 500);
  n.gmA.coord.setLocal({candidate: false});
  eq(n.gmB.coord.state.isHost, true, "no TTL wait");
});

test("non-GM status messages are ignored (a player can't become host)", () => {
  const clock = {t: 0};
  const n = makeCluster(["gmA", "p1"], clock);
  ok(!n.gmA.coord.receiveStatus({type: "relay-status", candidate: true, streamkit: true}, "p1"));
  n.p1.coord.setLocal({candidate: true, streamkit: true});   // a player's client can't be a candidate either
  advance(n, clock, 1000);
  eq(n.gmA.coord.state.hostId, null);
  eq(n.p1.coord.localCandidate, false);
});

test("heartbeat: alive follows the host's StreamKit state; fallback after 10 s down, off when back", () => {
  const clock = {t: 0};
  const n = makeCluster(["relayUser", "p1"], clock);
  n.relayUser.coord.setLocal({candidate: true, streamkit: true});
  advance(n, clock, 2000);
  eq(n.p1.coord.state.alive, true);
  // StreamKit tab closed: host still there but streamkit false
  n.relayUser.coord.setLocal({streamkit: false});
  advance(n, clock, 250);
  eq(n.p1.coord.state.alive, false);
  eq(n.p1.coord.state.fallback, false, "not yet");
  advance(n, clock, FALLBACK_AFTER_MS);
  eq(n.p1.coord.state.fallback, true, "fallback after 10 s");
  n.relayUser.coord.setLocal({streamkit: true});
  advance(n, clock, 250);
  eq(n.p1.coord.state.fallback, false, "back");
  eq(n.p1.coord.state.alive, true);
});

test("heartbeat: relay host disappears entirely -> fallback ~16 s later (6 s TTL + 10 s)", () => {
  const clock = {t: 0};
  const n = makeCluster(["relayUser", "p1"], clock);
  n.relayUser.coord.setLocal({candidate: true, streamkit: true});
  advance(n, clock, 2000);
  delete n.relayUser;
  advance(n, clock, 9000);
  eq(n.p1.coord.state.fallback, false);
  advance(n, clock, 8000);
  eq(n.p1.coord.state.fallback, true);
});

test("startup grace: no relay at all -> fallback only after 10 s", () => {
  const clock = {t: 0};
  const n = makeCluster(["p1"], clock);
  advance(n, clock, 9000);
  eq(n.p1.coord.state.fallback, false);
  advance(n, clock, 1500);
  eq(n.p1.coord.state.fallback, true);
});

test("status messages are sent every ~2 s by candidates only", () => {
  const clock = {t: 0};
  const sent = [];
  const c = new RelayCoordinator({selfId: () => "gmA", isGM, now: () => clock.t, send: m => sent.push(m)});
  for ( clock.t = 0; clock.t <= 10000; clock.t += 250 ) c.tick(clock.t);
  eq(sent.length, 0, "not a candidate");
  c.setLocal({candidate: true, streamkit: true});
  const start = clock.t;
  for ( ; clock.t <= start + 10000; clock.t += 250 ) c.tick(clock.t);
  ok(sent.length >= 5 && sent.length <= 7, `about every 2 s, got ${sent.length}`);
  eq(sent[0].candidate, true);
});

// ---- end-to-end relay: extension event -> host -> everyone --------------------

test("relay flow: host maps Discord ids and broadcasts; players can't relay", () => {
  const clock = {t: 0};
  const users = {gm: true, relayUser: true, neth: false, bob: false};
  const clients = {};
  for ( const id of Object.keys(users) ) {
    clients[id] = new SpeakingManager({
      selfId: () => id, isGM: u => users[u] === true, now: () => clock.t, activeSource: "discord",
      send: m => { for ( const [o, c] of Object.entries(clients) ) if ( o !== id ) c.receive(structuredClone(m), id); }
    });
  }
  const map = buildDiscordMap({neth: ID});
  // the relay host gets {discordId, speaking} from the extension
  const page = validatePageMessage(msg("speaking", {discordId: ID, speaking: true}));
  const userId = map.get(page.payload.discordId);
  clients.relayUser.report(userId, true, {source: "discord", broadcast: true});
  for ( const id of Object.keys(users) ) eq(clients[id].isSpeaking("neth"), true, id);
  // a player trying the same is local only
  clients.bob.report("gm", true, {source: "discord", broadcast: true});
  eq(clients.neth.isSpeaking("gm"), false);
});

run("relay.test.mjs");
