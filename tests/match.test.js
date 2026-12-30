import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { createWorld } from '../src/physics.js';
import { createField } from '../src/field.js';
import { createBall } from '../src/ball.js';
import { createInput } from '../src/input.js';
import { createMatch } from '../src/match.js';
import { advancePass, launchPass, planPass } from '../src/passing.js';
import { ballRadius, fieldLength, fieldWidth, playerHeight } from '../src/config.js';

const noop = () => {};
const ctx = { fillRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop };
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
let world, match, ball, input;

beforeEach(async () => {
  globalThis.window = Object.assign(new EventTarget(), { performance });
  const scene = new Scene();
  world = await createWorld();
  createField(scene, world);
  ball = createBall(scene, world).ballBody;
  let seed = 33;
  match = createMatch(scene, world, ball, () => {
    seed = seed * 16807 % 2147483647;
    return seed / 2147483647;
  });
  input = createInput(() => match.kickOff(), match.cancel);
});

afterEach(() => {
  match.dispose();
  world.free();
});

function key(code, down = true) {
  window.dispatchEvent(Object.assign(new Event(down ? 'keydown' : 'keyup'), { code, key: code }));
}
function tap(code) { key(code); key(code, false); }

function step(count = 1) {
  for (let i = 0; i < count; i++) {
    match.step(input.keys, input.requests);
    const goal = match.advancePhysics();
    if (goal) return goal;
  }
}

function place(p, x, z) {
  p.body.setTranslation({ x, y: playerHeight / 2, z }, true);
}

function waitForOwner() {
  for (let i = 0; i < 130 && !match.owner; i++) step();
}
function wing() {
  place(match.owner, 33, -24);
  place(match.players[10], 36, 3);
  ball.setTranslation({ x: 33.85, y: ballRadius, z: -24 }, true);
}

test('양 팀 11명과 서로 다른 출발 위치, 첫 입력 대기 및 재시작', () => {
  step(300);
  assert.equal(match.players.length, 22);
  for (const side of [1, -1]) {
    const team = match.players.filter(p => p.side === side);
    assert.equal(new Set(team.map(p => p.number)).size, 11);
    assert.equal(team.filter(p => p.keeper).length, 1);
    assert(team.every(p => side * p.body.translation().x < 0));
  }
  assert.equal(match.selected, match.owner);
  assert.equal(ball.translation().x, 0);
  key('KeyA');
  step(6);
  assert(match.shotMeter.charge > 0);
  tap('KeyR');
  key('KeyA', false);
  step(3);
  assert.equal(match.shotMeter, null);
  assert.equal(match.flight, null);
  assert.equal(match.owner.number, 9);
});

test('킥오프 패스가 수신자를 선택하고 닿은 뒤에만 소유권이 넘어간다', () => {
  const passer = match.owner;
  key('KeyQ');
  tap('KeyS');
  step();
  assert.equal(match.owner, null);
  assert.equal(match.flight.receiver, match.selected);
  assert(passer.run > 0);
  const receiver = match.selected;
  step(49);
  assert.equal(match.owner, receiver);
  assert(passer.body.translation().x > 2);
});

test('Shift와 방향키를 유지해도 패스를 받고 첫 터치 뒤 질주한다', () => {
  tap('KeyS');
  step();
  const receiver = match.flight.receiver;
  key('Shift');
  key('ArrowRight');
  waitForOwner();
  assert.equal(match.owner, receiver);
  assert(receiver.body.linvel().x > 8);
  step(6);
  assert.equal(match.owner, receiver);
  assert(ball.linvel().x > 3);
});

test('받기 직전에 누르고 뗀 최신 방향이 첫 터치에 반영된다', () => {
  tap('KeyS');
  step();
  const receiver = match.flight.receiver;
  key('ArrowRight');
  for (let i = 0; i < 80 && !match.owner; i++) {
    const p = receiver.body.translation();
    const b = ball.translation();
    if (Math.hypot(p.x - b.x, p.z - b.z) < 2.6) break;
    step();
  }
  assert.equal(match.owner, null);
  key('ArrowRight', false);
  tap('ArrowDown');
  waitForOwner();
  assert.equal(match.owner, receiver);
  assert(receiver.body.linvel().z > 5);
  assert(ball.linvel().z > 0);
});

test('Shift+C의 입력 순서와 관계없이 수신 이동만 수동으로 바뀐다', () => {
  for (const order of [['KeyC', 'ShiftLeft'], ['ShiftLeft', 'KeyC']]) {
    window.dispatchEvent(new Event('blur'));
    match.kickOff();
    tap('KeyS');
    step();
    for (const code of order) {
      window.dispatchEvent(Object.assign(new Event('keydown'), {
        code, key: code === 'ShiftLeft' ? 'Shift' : code,
      }));
    }
    key('ArrowRight');
    step();
    assert.equal(match.flight.manual, true);
    assert(match.selected.body.linvel().x > 5);
    assert.equal(match.owner, null);
  }
});

test('D 압박과 A 슬라이딩은 상대에게 접근해야 성공하며 일어나는 시간이 있다', () => {
  match.kickOff(-1);
  tap('KeyD');
  step();
  assert.equal(match.owner.side, -1);
  place(match.selected, -1.2, 0);
  tap('KeyD');
  step();
  assert.equal(match.owner, match.selected);
  assert.equal(match.shotMeter, null);
  match.kickOff(-1);
  place(match.selected, -1.2, 0);
  tap('KeyA');
  step();
  assert.equal(match.owner, null);
  assert.equal(match.flight.kind, 'loose');
  assert(match.selected.slide > 0);
  step(23);
  assert(match.selected.recovery > 0);
});

test('수비 S 전환과 우리 팀의 자율 이동은 슛이나 패스를 발생시키지 않는다', () => {
  match.kickOff(-1);
  const old = match.selected;
  tap('KeyS');
  step();
  assert.notEqual(match.selected, old);
  assert.equal(match.selected.side, 1);
  assert.equal(match.flight, null);
  assert.equal(match.owner.side, -1);
});

test('방향키와 S로 먼 쪽 선수를 지정하고 S 연타로 세 번째 후보까지 전환한다', () => {
  match.kickOff(-1);
  const initial = match.selected;
  const winger = match.players[10];
  place(initial, -15, 0);
  place(winger, -14, 8);
  for (const p of match.players.slice(1, 11)) {
    if (p !== initial && p !== winger) place(p, -25 - p.number, -8);
  }
  key('ArrowDown');
  tap('KeyS');
  key('ArrowDown', false);
  step();
  assert.equal(match.selected, winger);

  const selections = new Set();
  for (let i = 0; i < 3; i++) {
    tap('KeyS');
    step();
    selections.add(match.selected);
  }
  assert.equal(selections.size, 3);
});

test('공에 가장 가까운 우리 선수를 조작해도 동료가 압박하고 커버한다', () => {
  match.kickOff(-1);
  place(match.selected, -2.3, 0);
  const presser = match.players[6];
  const cover = match.players[5];
  place(presser, -7, 0);
  place(cover, -11, 7);
  step(11);
  assert.equal(match.owner.side, -1);
  assert(Math.abs(match.selected.body.linvel().x) < 0.1);
  assert(presser.body.linvel().x > 3);
  assert(cover.body.linvel().z < -1);
});

test('짧은 입력은 가까운 동료, 반 이상 채운 패스는 같은 방향의 먼 동료를 고른다', () => {
  for (const hold of [3, 15]) {
    match.kickOff();
    const near = match.players[5];
    const far = match.players[6];
    for (const p of match.players.slice(0, 11)) {
      if (p !== match.owner) place(p, -14 - p.number, 22);
    }
    place(near, -10, 0);
    place(far, -30, 0);
    key('ArrowLeft');
    key('KeyS');
    step(hold);
    const expected = hold < 12 ? near : far;
    assert.equal(match.shotMeter.charge, hold / 24);
    assert.equal(match.shotMeter.receiver, expected);
    key('KeyS', false);
    key('ArrowLeft', false);
    step();
    assert.equal(match.flight.receiver, expected);
  }
});

test('Space로 가까운 공을 빼앗고 F로는 강하게 걷어내며 공격 중에는 FD를 보존한다', () => {
  match.kickOff(-1);
  place(match.selected, -1.5, 0);
  tap('Space');
  step();
  assert.equal(match.owner, match.selected);
  match.kickOff(-1);
  place(match.selected, -2.1, 0);
  tap('KeyF');
  step(6);
  assert.equal(match.flight?.kind, 'loose');
  assert(match.selected.lunge > 0);
  match.kickOff();
  key('KeyF');
  key('KeyD');
  step(9);
  key('KeyD', false);
  step(25);
  tap('KeyD');
  step(8);
  assert.equal(match.shotMeter.result, 'perfect');
  assert.equal(match.flight.kind, 'shot');
});

test('방해 없는 12m 패스와 24m 크로스의 도착 시간, 높이 및 굴곡', () => {
  // 실제 공과 잔디를 유지하고 선수는 경로에서 치운다.
  for (const p of match.players) place(p, -35, 29);
  function travel(type, cross) {
    const from = { x: cross ? 43 : 0, z: cross ? -24 : 0, side: 1 };
    const target = { x: cross ? 43 : 12, z: 0, vx: 0, vz: 0 };
    ball.setTranslation({ x: from.x, y: ballRadius, z: from.z }, true);
    const pass = planPass(from, target, ball.translation(), type, 0.4);
    launchPass(ball, pass);
    let peak = 0, bend = 0;
    for (let i = 0; i < 150; i++) {
      if (i) advancePass(ball, { ...pass, age: i });
      world.step();
      const pos = ball.translation();
      peak = Math.max(peak, pos.y);
      bend = Math.max(bend, Math.abs(pos.x - from.x));
      if (cross ? pos.z >= -0.5 : pos.x >= 11.5) return { peak, bend, seconds: (i + 1) / 60 };
    }
    assert.fail(type + ' 패스가 도착하지 않음');
  }
  const short = travel('short', false), driven = travel('driven', false);
  assert(short.seconds > driven.seconds && driven.seconds < 0.55);
  assert(short.peak < 0.3 && driven.peak < 0.3);
  const cross = travel('lob', true), early = travel('early', true);
  assert(cross.seconds > early.seconds && early.seconds < 1.15);
  assert(cross.peak > 2.3 && cross.peak > early.peak && early.bend > 0.7);
  const ground = travel('groundCross', true), low = travel('lowCross', true);
  assert(ground.peak < 0.3 && low.peak > 0.5 && low.peak < 1);
});

for (const [command, type] of Object.entries({
  S: 'short', ZS: 'driven', W: 'through', ZW: 'fastThrough', QW: 'lofted',
  A: 'lob', QA: 'early', ZA: 'bounce', AA: 'groundCross', AAA: 'lowCross',
})) {
  test(command + ' 키 입력과 실제 공의 발사 방식', () => {
    wing();
    const mod = command[0] === 'Z' || command[0] === 'Q';
    if (mod) key('Key' + command[0]);
    for (const c of command.slice(mod ? 1 : 0)) {
      tap('Key' + c);
      step(3);
    }
    step(9);
    assert.equal(match.flight?.type, type);
    assert.equal(match.owner, null);
    assert.equal(match.selected.side, 1);
    assert.equal(match.selected, match.flight.receiver);
    assert(ball.translation().y >= ballRadius - 0.02);
    if (match.flight.air) assert(ball.linvel().y > 1);
  });
}

test('측면 크로스에 맞춰 D 입력 후 공중에서 헤딩으로 득점', () => {
  wing();
  tap('KeyA');
  step(67);
  assert(match.flight.cross && ball.translation().y > 1);
  tap('KeyD');
  step(16);
  assert.equal(match.flight.kind, 'shot');
  assert(match.selected.jump > 0);
  assert.equal(step(50), 'home');
});

test('20m 안쪽에서 정면으로 찬 슛을 골키퍼가 잡고 동료에게 배급', () => {
  place(match.owner, 34, 0);
  ball.setTranslation({ x: 34.85, y: ballRadius, z: 0 }, true);
  key('KeyD');
  step(10);
  key('KeyD', false);
  step(55);
  assert.equal(match.owner?.keeper, true);
  assert.equal(match.owner.side, -1);
  step(36);
  assert.equal(match.flight?.kind, 'pass');
  assert.equal(match.flight.receiver.side, -1);
});

test('22m에서 구석을 노린 일반 슛은 골키퍼를 통과할 수 있다', () => {
  place(match.owner, 29.65, 0);
  ball.setTranslation({ x: 30.5, y: ballRadius, z: 0 }, true);
  for (const p of match.players) {
    if (p !== match.owner && !p.keeper) place(p, -15 - p.number * 2, p.side * 20);
  }
  key('ArrowUp');
  key('KeyD');
  key('ArrowUp', false);
  step(18);
  key('KeyD', false);
  assert.equal(step(90), 'home');
});

test('상대 AI가 공을 빼앗아 패스와 슛까지 진행한다', () => {
  key('ArrowRight');
  key('Shift');
  step(55);
  key('ArrowRight', false);
  key('Shift', false);
  for (let i = 0; i < 180 && match.owner?.side !== -1; i++) step();
  assert.equal(match.owner?.side, -1);
  window.dispatchEvent(new Event('blur'));
  match.kickOff(-1);
  const actions = new Set();
  for (let i = 0; i < 2700; i++) {
    if (match.flight) actions.add(match.flight.kind);
    if (match.owner?.side === 1) assert.equal(match.selected, match.owner);
    assert((match.flight?.age || 0) < 360);
    if (step() === 'away') break;
  }
  assert(actions.has('pass') && actions.has('shot'));
});

for (const side of [1, -1]) {
  test('터치라인 아웃 뒤 ' + side + ' 팀이 스로인으로 재개한다', () => {
    match.kickOff(-side);
    ball.setTranslation({ x: 8, y: ballRadius, z: fieldWidth / 2 - 0.1 }, true);
    ball.setLinvel({ x: 0, y: 0, z: 18 }, true);
    step(3);
    assert.equal(match.restart.type, 'throwIn');
    assert.equal(match.restart.side, side);
    assert.equal(match.owner, null);
    const taker = match.restart.taker;
    step(35);
    assert(ball.translation().y > 1.8);
    if (side === 1) {
      tap('KeyS');
      step();
    } else step(68);
    assert.equal(match.restart, null);
    assert.equal(match.flight.directThrow, true);
    assert.equal(match.flight.receiver.side, side);
    assert(ball.linvel().z < 0);
    assert(taker.throwing > 0);
    waitForOwner();
    assert.equal(match.owner?.side, side);
  });

  test('골라인 아웃은 마지막 터치 팀에 따라 코너나 골킥으로 재개한다 ' + side, () => {
    for (const lastSide of [-side, side]) {
      match.kickOff(lastSide);
      ball.setTranslation({ x: side * (fieldLength / 2 - 0.1), y: ballRadius, z: -12 }, true);
      ball.setLinvel({ x: side * 17, y: 0, z: 0 }, true);
      step(3);
      const type = lastSide === -side ? 'corner' : 'goalKick';
      assert.equal(match.restart.type, type);
      assert.equal(match.restart.side, -lastSide);
      assert.equal(match.restart.taker.keeper, type === 'goalKick');
      step(35);
      if (match.restart.side === 1) {
        tap(type === 'corner' ? 'KeyA' : 'KeyS');
        step(10);
      } else step(68);
      assert.equal(match.restart, null);
      assert.equal(match.flight.kind, 'pass');
      assert.equal(match.flight.cross, type === 'corner');
    }
  });
}

test('재개 중 R을 누르면 공의 중력과 충돌, 킥오프 위치가 복구된다', () => {
  match.kickOff(-1);
  ball.setTranslation({ x: 0, y: ballRadius, z: fieldWidth / 2 }, true);
  ball.setLinvel({ x: 0, y: 0, z: 18 }, true);
  step(2);
  assert.equal(match.restart.type, 'throwIn');
  tap('KeyR');
  step();
  assert.equal(match.restart, null);
  assert.equal(match.owner.side, 1);
  assert.equal(ball.translation().x, 0);
  assert(ball.translation().y <= ballRadius + 0.01);
  assert.notEqual(ball.collider(0).collisionGroups(), 0);
});

test('상대 몸에 맞고 나간 공은 마지막 접촉을 반영해 우리 팀 스로인이 된다', () => {
  const defender = match.players[15];
  place(defender, 0, 33.6);
  ball.setTranslation({ x: 0, y: ballRadius, z: 32.7 }, true);
  ball.setLinvel({ x: 0, y: 0, z: 30 }, true);
  for (let i = 0; i < 3; i++) match.advancePhysics();
  ball.setTranslation({ x: 0, y: ballRadius, z: 34.1 }, true);
  ball.setLinvel({ x: 0, y: 0, z: 20 }, true);
  match.advancePhysics();
  assert.equal(match.restart.type, 'throwIn');
  assert.equal(match.restart.side, 1);
});

test('스로인한 공이 바로 상대 골문에 들어가면 득점 대신 골킥이다', () => {
  match.kickOff(-1);
  ball.setTranslation({ x: 10, y: ballRadius, z: 34 }, true);
  ball.setLinvel({ x: 0, y: 0, z: 18 }, true);
  step(2);
  step(35);
  tap('KeyS');
  step();
  assert.equal(match.flight.directThrow, true);
  ball.setTranslation({ x: 52.5, y: 1, z: 0 }, true);
  ball.setLinvel({ x: 24, y: 0, z: 0 }, true);
  assert.equal(match.advancePhysics(), null);
  assert.equal(match.restart.type, 'goalKick');
  assert.equal(match.restart.side, -1);
});
