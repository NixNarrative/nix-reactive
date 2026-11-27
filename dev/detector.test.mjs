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

run("detector.test.mjs");
