import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Scene } from 'three';
import { createWorld } from '../src/physics.js';
import { createField, getScoringTeam } from '../src/field.js';
import { createBall, resetBall } from '../src/ball.js';
import { createPlayer, resetPlayer, updatePlayer } from '../src/player.js';
import { createInput } from '../src/input.js';
import { createDribble } from '../src/dribble.js';
import { ballRadius, chargeSeconds, fieldLength, fixedDelta, goalHeight, powerTiming, shots } from '../src/config.js';

const full = Math.round(chargeSeconds / fixedDelta);
const half = full / 2;
const sweep = Math.round(shots.power.delay / fixedDelta);
const firstGreen = Math.ceil(sweep * powerTiming.greenStart);
const lastGreen = Math.floor(sweep * powerTiming.greenEnd);
const dribble = createDribble();
let world, player, ball, input;

before(async () => {
  // 공의 무늬만 생략하고 실제 키 이벤트 처리와 Rapier 물리를 함께 사용한다.
  const noop = () => {};
  const context = { fillRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  globalThis.window = Object.assign(new EventTarget(), { performance });
  input = createInput(reset, dribble.cancelShot);
  world = await createWorld();
  const scene = new Scene();
  createField(scene, world);
  player = createPlayer(scene, world).playerBody;
  ball = createBall(scene, world).ballBody;
});

function reset() {
  dribble.reset();
  resetPlayer(player);
  resetBall(ball);
  player.setTranslation({ x: 31.65, y: 0.9, z: 0 }, true);
  ball.setTranslation({ x: 32.5, y: ballRadius, z: 0 }, true);
}

beforeEach(() => {
  window.dispatchEvent(new Event('blur'));
  reset();
});
after(() => world.free());

function key(code, down = true, repeat = false) {
  const event = new Event(down ? 'keydown' : 'keyup');
  window.dispatchEvent(Object.assign(event, { code, key: code, repeat }));
}

function step(count) {
  for (let i = 0; i < count; i++) {
    updatePlayer(player, input.keys, dribble.shotMeter?.phase);
    dribble.update(player, ball);
    dribble.updateShot(player, ball, input.requests, input.keys);
    world.step();
  }
}

function charge(ticks) {
  key('KeyD');
  step(ticks);
  key('KeyD', false);
}

test('D를 떼면 강도가 고정되고 누른 시간에 따라 속도와 높이가 증가한다', () => {
  const speeds = [];
  for (const ticks of [0, full / 4, half, full]) {
    reset();
    charge(ticks);
    step(1);
    assert.equal(dribble.shotMeter.charge, Math.max(ticks, 1) / full);
    assert.equal(dribble.shotMeter.phase, 'windup');
    assert(Math.abs(ball.linvel().x) < 1);
    step(Math.round(shots.normal.delay / fixedDelta) - 1);
    assert.equal(dribble.shotMeter.phase, 'feedback');
    speeds.push(ball.linvel());
  }
  for (let i = 1; i < speeds.length; i++) {
    assert(speeds[i].x > speeds[i - 1].x);
    assert(speeds[i].y > speeds[i - 1].y);
  }
});

test('D를 계속 눌러도 완충 때 한 번만 차고 자동 반복은 DD가 되지 않는다', () => {
  key('KeyD');
  step(full);
  key('KeyD', true, true);
  step(10);
  assert.equal(dribble.shotMeter.type, 'normal');
  assert.equal(dribble.shotMeter.charge, 1);
  assert(ball.linvel().x > 30);
  step(20);
  assert.equal(dribble.shotMeter, null);
  reset();
  key('KeyD', true, true);
  key('KeyD', false);
  step(2);
  assert.equal(dribble.shotMeter, null);
});

test('DD는 한 프레임 안의 연타와 길게 누른 첫 D를 모두 처리한다', () => {
  for (const ticks of [0, half]) {
    reset();
    charge(ticks);
    charge(0);
    step(1);
    assert.equal(dribble.shotMeter.type, 'low');
    assert.equal(dribble.shotMeter.charge, Math.max(1, ticks) / full);
    assert(ball.linvel().x > 20 && ball.linvel().y < 1);
  }
});

for (const [tick, result] of [
  [firstGreen - 1, 'early'], [firstGreen, 'perfect'], [lastGreen, 'perfect'],
  [lastGreen + 1, 'late'], [sweep, 'miss'],
]) {
  test('FD 타이밍 ' + tick + '번째 눈금 → ' + result, () => {
    key('KeyF');
    // 현재 파워와 높이에서 20m 정면 슛은 한 칸을 채우면 골문 안에 들어간다.
    charge(full / 4);
    key('KeyF', false);
    step(tick);
    assert.equal(dribble.shotMeter.marker, tick / sweep);
    if (tick < sweep) {
      charge(0);
      step(1);
      charge(0); // 세 번째 D로 판정을 덮어쓸 수 없다.
      step(sweep - tick - 1);
    }
    assert.equal(dribble.shotMeter.result, result);
    assert.equal(dribble.shotMeter.marker, tick / sweep);
    assert.equal(dribble.shotMeter.charge, 0.25);
    assert(ball.linvel().x > 34);
    if (result === 'perfect') assert(Math.abs(ball.linvel().z) < 0.01);
    else assert(Math.abs(ball.linvel().z) > 1);
    let goal = null;
    for (let i = 0; i < 50; i++) {
      const before = ball.translation();
      step(1);
      goal ||= getScoringTeam(before, ball.translation());
    }
    if (result === 'perfect') assert.equal(goal, 'home');
    if (result === 'miss') assert.equal(goal, null);
    assert.equal(dribble.shotMeter, null);
  });
}

test('FD 타이밍에 성공해도 충전량이 높으면 크로스바를 넘어간다', () => {
  key('KeyF');
  const overloaded = Math.ceil(full * 0.88);
  charge(overloaded);
  step(firstGreen);
  charge(0);
  step(sweep - firstGreen);
  assert.equal(dribble.shotMeter.result, 'perfect');
  assert.equal(dribble.shotMeter.charge, overloaded / full);
  assert(Math.abs(ball.linvel().z) < 0.01);
  for (let i = 0; i < 40 && ball.translation().x < fieldLength / 2; i++) step(1);
  assert(ball.translation().x >= fieldLength / 2 && ball.translation().y > goalHeight + ballRadius);
});

test('충전 중 공을 잃거나 창 전환·초기화를 하면 나중에 D를 떼도 슛이 나가지 않는다', () => {
  for (const action of ['loss', 'blur', 'reset']) {
    key('KeyF');
    key('KeyD');
    step(half);
    if (action === 'loss') ball.setTranslation({ x: 20, y: ballRadius, z: 0 }, true);
    if (action === 'blur') window.dispatchEvent(new Event('blur'));
    if (action === 'reset') key('KeyR');
    step(1);
    assert.equal(dribble.shotMeter, null);
    ball.setTranslation({ x: 32.5, y: ballRadius, z: 0 }, true);
    key('KeyD', false);
    step(full + sweep);
    assert.equal(dribble.shotMeter, null);
    assert(Math.abs(ball.linvel().x) < 1);
  }
});
