// Tiny test harness: no dependencies. Exits non-zero if any test fails.
let failed = 0;
let passed = 0;
const queue = [];

export function test(name, fn) {
  queue.push([name, fn]);
}

export function eq(actual, expected, msg="") {
  if ( !Object.is(actual, expected) ) throw new Error(`${msg} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

export function near(actual, expected, eps=1e-6, msg="") {
  if ( !(Math.abs(actual - expected) <= eps) ) throw new Error(`${msg} expected ~${expected}, got ${actual}`);
}

export function ok(value, msg="") {
  if ( !value ) throw new Error(`${msg} expected truthy, got ${JSON.stringify(value)}`);
}

export function deepEq(actual, expected, msg="") {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if ( a !== b ) throw new Error(`${msg} expected ${b}, got ${a}`);
}

export async function run(file) {
  for ( const [name, fn] of queue ) {
    try {
      await fn();
      passed++;
    } catch(err) {
      failed++;
      console.error(`FAIL ${name}\n  ${err.stack ?? err}`);
    }
  }
  console.log(`${file}: ${passed} passed, ${failed} failed`);
  if ( failed ) process.exit(1);
}
