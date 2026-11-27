import {test, eq, near, ok, run} from "./_harness.mjs";
import {SpeakingDetector, rmsToDb, sensitivityToThresholdDb} from "../scripts/core/speaking-detector.mjs";

const LOUD = -30;
const QUIET = -70;

function feed(det, samples, start=0, step=50) {
  let t = start;
  for ( const db of samples ) { det.update(db, t); t += step; }
  return t;
}

test("sensitivity maps to threshold (higher = more sensitive)", () => {
  eq(sensitivityToThresholdDb(0), -20);
  eq(sensitivityToThresholdDb(50), -45);
  eq(sensitivityToThresholdDb(100), -70);
  eq(sensitivityToThresholdDb(150), -70, "clamped");
  ok(sensitivityToThresholdDb(80) < sensitivityToThresholdDb(20));
});

test("rmsToDb", () => {
  eq(rmsToDb(0), -100);
  near(rmsToDb(1), 0);
  near(rmsToDb(0.1), -20);
});

test("attack: a single loud sample (click) does not trigger", () => {
  const changes = [];
  const det = new SpeakingDetector({thresholdDb: -45, attackMs: 60, releaseMs: 300, onChange: s => changes.push(s)});
  feed(det, [QUIET, LOUD, QUIET, QUIET, QUIET]);
  eq(changes.length, 0);
  eq(det.speaking, false);
});

test("attack: sustained level triggers after attackMs", () => {
  const changes = [];
  const det = new SpeakingDetector({thresholdDb: -45, attackMs: 60, releaseMs: 300, onChange: s => changes.push(s)});
  det.update(LOUD, 0);
  eq(det.speaking, false, "t=0");
  det.update(LOUD, 50);
  eq(det.speaking, false, "t=50");
  det.update(LOUD, 100);
  eq(det.speaking, true, "t=100");
  eq(changes.join(), "true");
});

test("release: short gaps between words keep speaking (no flicker)", () => {
  const changes = [];
  const det = new SpeakingDetector({thresholdDb: -45, attackMs: 60, releaseMs: 320, onChange: s => changes.push(s)});
  // speech, 200 ms gap, speech, 250 ms gap, speech
  const pattern = [LOUD, LOUD, LOUD, LOUD, QUIET, QUIET, QUIET, QUIET, LOUD, LOUD, QUIET, QUIET, QUIET, QUIET, QUIET, LOUD, LOUD];
  feed(det, pattern);
  eq(changes.join(), "true", "only one start, no stop");
  eq(det.speaking, true);
});

test("release: stops after releaseMs of quiet", () => {
  const changes = [];
  const det = new SpeakingDetector({thresholdDb: -45, attackMs: 60, releaseMs: 320, onChange: s => changes.push(s)});
  let t = feed(det, [LOUD, LOUD, LOUD, LOUD]);   // last loud at t=150
  // quiet samples from 200 onward; stop must happen at the first sample >= 150 + 320 = 470 -> t=500
  for ( ; t < 470; t += 50 ) { det.update(QUIET, t); eq(det.speaking, true, `still speaking at ${t}`); }
  det.update(QUIET, 500);
  eq(det.speaking, false);
  eq(changes.join(), "true,false");
});

test("reset forces silent and reports once", () => {
  const changes = [];
  const det = new SpeakingDetector({thresholdDb: -45, attackMs: 0, releaseMs: 300, onChange: s => changes.push(s)});
  det.update(LOUD, 0);
  eq(det.speaking, true);
  det.reset();
  det.reset();
  eq(det.speaking, false);
  eq(changes.join(), "true,false");
});

test("configure changes threshold live", () => {
  const det = new SpeakingDetector({thresholdDb: -20, attackMs: 0, releaseMs: 300});
  det.update(-30, 0);
  eq(det.speaking, false);
  det.configure({thresholdDb: -40});
  det.update(-30, 50);
  eq(det.speaking, true);
});

test("hysteresis: stop threshold is 6 dB below start by default", () => {
  const det = new SpeakingDetector({thresholdDb: -45});
  eq(det.stopThresholdDb, -51);
  det.configure({hysteresisDb: 10});
  eq(det.stopThresholdDb, -55);
});

test("hysteresis: a noise floor hovering around the start threshold cannot hold the portrait on", () => {
  // Without hysteresis, noise flickering at -44/-46 around a -45 threshold keeps refreshing "last above"
  // and never releases. With hysteresis the floor must stay above -51 to count; -46.. is below -45 but the
  // noise floor in a real room after speech sits lower, e.g. -52 with peaks at -46.
  const changes = [];
  const det = new SpeakingDetector({thresholdDb: -45, attackMs: 0, releaseMs: 300, hysteresisDb: 6,
    onChange: s => changes.push(s)});
  det.update(-30, 0);                       // speech starts
  eq(det.speaking, true);
  // Room noise after speech: mostly -53, occasional -52; all below the stop threshold (-51)
  let t = 50;
  for ( let i = 0; i < 20; i++, t += 50 ) det.update(i % 3 ? -53 : -52, t);
  eq(det.speaking, false, "released despite noise near the start threshold");
  // Noise peaks at -46 (above stop, below start) do not RESTART speaking
  for ( let i = 0; i < 20; i++, t += 50 ) det.update(-46, t);
  eq(det.speaking, false, "noise below the start threshold never starts it");
  eq(changes.join(), "true,false");
});

test("hysteresis: speech dipping between start and stop thresholds keeps speaking", () => {
  const det = new SpeakingDetector({thresholdDb: -45, attackMs: 0, releaseMs: 300, hysteresisDb: 6});
  det.update(-30, 0);
  let t = 50;
  for ( let i = 0; i < 20; i++, t += 50 ) det.update(-48, t);   // quieter syllables, above -51
  eq(det.speaking, true);
});

test("stall guard: no samples for stallMs while speaking forces stop", () => {
  const changes = [];
  const det = new SpeakingDetector({thresholdDb: -45, attackMs: 0, releaseMs: 300, stallMs: 1000,
    onChange: s => changes.push(s)});
  det.update(-30, 0);
  eq(det.checkStall(500), false, "not stalled yet");
  eq(det.speaking, true);
  eq(det.checkStall(1000), true, "stalled after 1 s without samples");
  eq(det.speaking, false);
  eq(changes.join(), "true,false");
});

test("stall guard: samples keep arriving -> no forced stop; idle -> nothing to do", () => {
  const det = new SpeakingDetector({thresholdDb: -45, attackMs: 0, releaseMs: 5000, stallMs: 1000});
  eq(det.checkStall(99999), false, "not speaking");
  det.update(-30, 0);
  for ( let t = 200; t <= 3000; t += 200 ) {
    det.update(-30, t);
    eq(det.checkStall(t + 100), false);
  }
  eq(det.speaking, true);
});

run("detector.test.mjs");
