import test from 'node:test';
import assert from 'node:assert/strict';
import { DrivingKeys, allowRepeat } from '../src/vehicle/DrivingKeys.ts';

test('releasing one binding keeps the other active', () => {
  const keys = new DrivingKeys();
  for (const [field, key, arrow] of [
    ['forward', 'KeyW', 'ArrowUp'], ['backward', 'KeyS', 'ArrowDown'],
    ['left', 'KeyA', 'ArrowLeft'], ['right', 'KeyD', 'ArrowRight'],
  ]) {
    keys.update(key, true);
    keys.update(arrow, true);
    keys.update(key, false);
    assert.equal(keys[field], true);
    keys.update(arrow, false);
    assert.equal(keys[field], false);
  }
});

test('focus loss cancels steering, throttle and braking until fresh presses', () => {
  const keys = new DrivingKeys();
  for (const code of ['KeyW', 'ArrowLeft', 'Space']) keys.update(code, true);
  assert.equal(keys.handbrake, true);
  keys.clear();
  keys.update('KeyW', true, true);
  assert.deepEqual([keys.forward, keys.left, keys.handbrake], [false, false, false]);
  keys.update('KeyW', true);
  assert.equal(keys.forward, true);
});

test('only radio tuning repeats among shortcuts', () => {
  for (const code of ['KeyR', 'KeyT']) assert.equal(allowRepeat(code), true);
  for (const code of ['KeyC', 'KeyM', 'KeyH', 'KeyU', 'KeyF', 'KeyL', 'Slash'])
    assert.equal(allowRepeat(code), false);
});
