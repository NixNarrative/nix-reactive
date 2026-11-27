import {test, eq, near, ok, deepEq, run} from "./_harness.mjs";
import {PortraitAnimator, BOUNCE_BASE_MS, MAX_HOP, MAX_POP} from "../scripts/core/animator.mjs";
import {createMeshRecord, reconcileMesh} from "../scripts/core/mesh-reconcile.mjs";
import {deriveTalkingPath, resolveLinkedUserId, scaleRgb, textureSwapRatio} from "../scripts/core/helpers.mjs";
import {SpeakingManager} from "../scripts/core/speaking-manager.mjs";

// ---- helpers ---------------------------------------------------------------

test("deriveTalkingPath", () => {
  eq(deriveTalkingPath("portraits/nethtari.webp"), "portraits/nethtari-talking.webp");
  eq(deriveTalkingPath("a/b.c/neth.png?v=2"), "a/b.c/neth-talking.png?v=2");
  eq(deriveTalkingPath("https://x.com/p/img.final.jpg"), "https://x.com/p/img.final-talking.jpg");
  eq(deriveTalkingPath("folder.v1/noext"), null);
  eq(deriveTalkingPath("p/neth-talking.webp"), null);
  eq(deriveTalkingPath(""), null);
  eq(deriveTalkingPath(undefined), null);
});

test("resolveLinkedUserId: flag > user.character (player) > non-GM owner", () => {
  const users = [
    {id: "gm", isGM: true, characterId: null, isOwner: true},
    {id: "p1", isGM: false, characterId: "actorA", isOwner: true},
    {id: "p2", isGM: false, characterId: null, isOwner: true}
  ];
  eq(resolveLinkedUserId({flagUserId: "", actorId: "actorA", users}), "p1");
  eq(resolveLinkedUserId({flagUserId: "gm", actorId: "actorA", users}), "gm", "GM override");
  eq(resolveLinkedUserId({flagUserId: "deleted", actorId: "actorA", users}), "p1", "stale override ignored");
  // isOwner is per actor: for actorB only the GM and p2 own it
  const actorBUsers = users.map(u => ({...u, isOwner: u.id !== "p1"}));
  eq(resolveLinkedUserId({flagUserId: "", actorId: "actorB", users: actorBUsers}), "p2", "owner fallback skips GM");
  eq(resolveLinkedUserId({flagUserId: "", actorId: null, users}), null);
  const noOwner = users.map(u => ({...u, isOwner: u.isGM}));
  eq(resolveLinkedUserId({flagUserId: "", actorId: "actorZ", users: noOwner}), null, "GM is not picked automatically");
});

test("scaleRgb", () => {
  eq(scaleRgb(0xFFFFFF, 1), 0xFFFFFF);
  eq(scaleRgb(0xFFFFFF, 0.5), 0x808080);
  eq(scaleRgb(0xFF0000, 0.5), 0x800000);
  eq(scaleRgb(0x123456, 0), 0);
});

test("textureSwapRatio: same aspect exact, different aspect contain", () => {
  deepEq(textureSwapRatio(400, 400, 800, 800), {x: 0.5, y: 0.5});
  deepEq(textureSwapRatio(400, 400, 400, 800), {x: 0.5, y: 0.5}, "taller talking image fits inside");
  deepEq(textureSwapRatio(0, 0, 100, 100), {x: 1, y: 1});
});

// ---- animator --------------------------------------------------------------

test("fade: idle -> full -> idle over fadeMs", () => {
  const a = new PortraitAnimator({idleBrightness: 0.5, fadeMs: 200, bounceMode: "off"}, 0);
  eq(a.sample(0).brightness, 0.5);
  a.setSpeaking(true, 1000);
  near(a.sample(1000).brightness, 0.5);
  near(a.sample(1100).brightness, 0.75, 1e-9, "eased midpoint");
  near(a.sample(1200).brightness, 1);
  eq(a.sample(1200).talking, true);
  a.setSpeaking(false, 2000);
  near(a.sample(2200).brightness, 0.5);
  eq(a.sample(2200).talking, false);
});

test("fade: reversing mid-fade starts from the current brightness (no jump)", () => {
  const a = new PortraitAnimator({idleBrightness: 0.5, fadeMs: 200, bounceMode: "off"}, 0);
  a.setSpeaking(true, 0);
  const mid = a.sample(100).brightness;
  a.setSpeaking(false, 100);
  near(a.sample(100).brightness, mid);
});

test("bounce once: one hop at start, none while still talking", () => {
  const a = new PortraitAnimator({fadeMs: 0, bounceMode: "once", bounceStrength: 1, bounceSpeed: 1}, 0);
  a.setSpeaking(true, 0);
  const peak = a.sample(BOUNCE_BASE_MS / 2);
  near(peak.hop, MAX_HOP);
  near(peak.pop, 1 + MAX_POP);
  eq(a.sample(BOUNCE_BASE_MS + 1).hop, 0);
  eq(a.sample(BOUNCE_BASE_MS * 2.5).hop, 0, "no loop");
  ok(!a.isAnimating(BOUNCE_BASE_MS * 3));
});

test("bounce loop: repeats while talking, finishes after stop", () => {
  const a = new PortraitAnimator({fadeMs: 0, bounceMode: "loop", bounceStrength: 1, bounceSpeed: 2}, 0);
  const d = BOUNCE_BASE_MS / 2;
  a.setSpeaking(true, 0);
  near(a.sample(d * 0.5).hop, MAX_HOP);
  ok(a.sample(d * 1.25).hop > 0, "second cycle");
  ok(a.sample(d * 3.5).hop > 0, "fourth cycle");
  a.setSpeaking(false, d * 3.5);
  eq(a.sample(d * 4 + 1).hop, 0, "stops at end of cycle");
  eq(a.sample(d * 6).hop, 0);
});

test("bounce strength 0 / mode off = no movement", () => {
  const a = new PortraitAnimator({fadeMs: 0, bounceMode: "once", bounceStrength: 0}, 0);
  a.setSpeaking(true, 0);
  eq(a.sample(100).hop, 0);
  eq(a.sample(100).pop, 1);
  const b = new PortraitAnimator({fadeMs: 0, bounceMode: "off", bounceStrength: 1}, 0);
  b.setSpeaking(true, 0);
  eq(b.sample(100).hop, 0);
});

test("configure: changing idle brightness retargets smoothly", () => {
  const a = new PortraitAnimator({idleBrightness: 0.5, fadeMs: 100, bounceMode: "off"}, 0);
  a.configure({idleBrightness: 0.3}, 500);
  near(a.sample(500).brightness, 0.5);
  near(a.sample(600).brightness, 0.3);
});

// ---- mesh reconcile (fake PIXI mesh) ---------------------------------------

function point(x, y) {
  return {x, y, set(nx, ny=nx) { this.x = nx; this.y = ny; }};
}
function fakeMesh(tex) {
  return {scale: point(0.5, 0.5), position: point(100, 200), tint: 0xFFFFFF, texture: tex};
}
const IDLE = {width: 200, height: 200};
const TALK = {width: 400, height: 400};
const TALL = {width: 200, height: 400};

/** What Foundry's refreshes do (v13): _refreshMesh -> resize from texture dims + tint; _refreshPosition -> position. */
function foundryRefresh(mesh, {box=100, tint=0xFFFFFF, pos=[100, 200]}={}) {
  mesh.scale.set(box / mesh.texture.width, box / mesh.texture.height);
  mesh.tint = tint;
  mesh.position.set(...pos);
}

test("reconcile: applies brightness/hop/pop on top of the baseline", () => {
  const mesh = fakeMesh(IDLE);
  const rec = createMeshRecord();
  reconcileMesh(mesh, rec, {texture: IDLE, brightness: 0.5, pop: 1.1, hopPx: 10});
  near(mesh.scale.x, 0.55);
  eq(mesh.position.y, 190);
  eq(mesh.tint, 0x808080);
});

test("reconcile: effects never compound across frames", () => {
  const mesh = fakeMesh(IDLE);
  const rec = createMeshRecord();
  for ( let i = 0; i < 100; i++ ) reconcileMesh(mesh, rec, {texture: IDLE, brightness: 0.5, pop: 1.1, hopPx: 10});
  near(mesh.scale.x, 0.55);
  eq(mesh.position.y, 190);
  eq(mesh.tint, 0x808080);
});

test("reconcile: survives a Foundry refresh (new baseline is taken, effect re-applied)", () => {
  const mesh = fakeMesh(IDLE);
  const rec = createMeshRecord();
  reconcileMesh(mesh, rec, {texture: IDLE, brightness: 0.5, pop: 1, hopPx: 0});
  foundryRefresh(mesh, {box: 300, tint: 0xFF0000, pos: [50, 60]});   // token resized + tinted red + moved
  reconcileMesh(mesh, rec, {texture: IDLE, brightness: 0.5, pop: 1, hopPx: 0});
  near(mesh.scale.x, 1.5);
  eq(mesh.tint, 0x800000, "document tint kept, dimmed");
  eq(mesh.position.x, 50);
  // back to idle full brightness restores exactly Foundry's values
  reconcileMesh(mesh, rec, {texture: IDLE, brightness: 1, pop: 1, hopPx: 0});
  eq(mesh.tint, 0xFF0000);
  near(mesh.scale.x, 1.5);
});

test("reconcile: talking texture of a different size keeps the same on-screen box", () => {
  const mesh = fakeMesh(IDLE);
  const rec = createMeshRecord();
  foundryRefresh(mesh);                     // 100px box -> scale 0.5 for a 200px idle texture
  reconcileMesh(mesh, rec, {texture: TALK, brightness: 1, pop: 1, hopPx: 0});
  eq(mesh.texture, TALK);
  near(mesh.scale.x * TALK.width, 100, 1e-9, "same width on screen");
  reconcileMesh(mesh, rec, {texture: IDLE, brightness: 1, pop: 1, hopPx: 0});
  near(mesh.scale.x * IDLE.width, 100, 1e-9, "back to idle");
});

test("reconcile: Foundry refresh WHILE the talking texture is shown", () => {
  const mesh = fakeMesh(IDLE);
  const rec = createMeshRecord();
  foundryRefresh(mesh);
  reconcileMesh(mesh, rec, {texture: TALK, brightness: 1, pop: 1, hopPx: 0});
  foundryRefresh(mesh);                     // resize computed from the talking texture's dims
  reconcileMesh(mesh, rec, {texture: TALK, brightness: 1, pop: 1, hopPx: 0});
  near(mesh.scale.x * TALK.width, 100, 1e-9);
  reconcileMesh(mesh, rec, {texture: IDLE, brightness: 1, pop: 1, hopPx: 0});
  near(mesh.scale.x * IDLE.width, 100, 1e-9);
});

test("reconcile: different aspect talking image is not stretched", () => {
  const mesh = fakeMesh(IDLE);
  const rec = createMeshRecord();
  foundryRefresh(mesh);
  reconcileMesh(mesh, rec, {texture: TALL, brightness: 1, pop: 1, hopPx: 0});
  eq(mesh.scale.x, mesh.scale.y, "uniform scale");
  ok(mesh.scale.y * TALL.height <= 100 + 1e-9, "fits in the box");
});

test("reconcile: never swaps to an empty texture", () => {
  const mesh = fakeMesh(IDLE);
  const rec = createMeshRecord();
  reconcileMesh(mesh, rec, {texture: {width: 0, height: 0}, brightness: 1, pop: 1, hopPx: 0});
  eq(mesh.texture, IDLE);
});

// ---- end-to-end: source -> manager -> animator -> mesh ----------------------

test("flow: a speaking report lights, swaps and bounces the linked portrait only", () => {
  const mgr = new SpeakingManager({selfId: () => "gm", isGM: () => true, send: () => {}, activeSource: "mic"});
  const portraits = {
    nethtari: {animator: new PortraitAnimator({idleBrightness: 0.5, fadeMs: 100, bounceMode: "once", bounceStrength: 1}, 0),
      mesh: fakeMesh(IDLE), rec: createMeshRecord()},
    bob: {animator: new PortraitAnimator({idleBrightness: 0.5, fadeMs: 100, bounceMode: "once", bounceStrength: 1}, 0),
      mesh: fakeMesh(IDLE), rec: createMeshRecord()}
  };
  let now = 0;
  mgr.onChange((u, s) => portraits[u]?.animator.setSpeaking(s, now));
  const frame = () => {
    for ( const p of Object.values(portraits) ) {
      const s = p.animator.sample(now);
      reconcileMesh(p.mesh, p.rec, {texture: s.talking ? TALK : IDLE, brightness: s.brightness, pop: s.pop, hopPx: s.hop * 100});
    }
  };
  frame();
  eq(portraits.nethtari.mesh.tint, 0x808080, "idle dimmed");
  now = 1000;
  mgr.receive({type: "speaking", userId: "nethtari", speaking: true, source: "mic"}, "nethtari");
  now = 1000 + BOUNCE_BASE_MS / 2;
  frame();
  eq(portraits.nethtari.mesh.texture, TALK);
  eq(portraits.nethtari.mesh.tint, 0xFFFFFF, "lit");
  ok(portraits.nethtari.mesh.position.y < 200, "hopping");
  eq(portraits.bob.mesh.texture, IDLE, "bob untouched");
  eq(portraits.bob.mesh.tint, 0x808080);
  eq(portraits.bob.mesh.position.y, 200);
  now = 2000;
  mgr.receive({type: "speaking", userId: "nethtari", speaking: false, source: "mic"}, "nethtari");
  now = 2200;
  frame();
  eq(portraits.nethtari.mesh.texture, IDLE);
  eq(portraits.nethtari.mesh.tint, 0x808080);
  eq(portraits.nethtari.mesh.position.y, 200);
});

run("visuals.test.mjs");
