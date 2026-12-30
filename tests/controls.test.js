import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { assignBinding, defaultBindings, loadBindings, saveBindings } from '../src/controls.js';
import { createInput } from '../src/input.js';

beforeEach(() => {
  globalThis.window = new EventTarget();
  const stored = new Map();
  globalThis.localStorage = {
    getItem: key => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
  };
});

function key(code, down = true) {
  window.dispatchEvent(Object.assign(new Event(down ? 'keydown' : 'keyup'), { code }));
}

test('조작키를 저장하고 다시 불러오면 변경한 키로 슛을 누르고 뗄 수 있다', () => {
  const bindings = { ...defaultBindings };
  assignBinding(bindings, 'KeyD', 'KeyX');
  assert(saveBindings(bindings));
  const input = createInput(() => {}, () => {}, { bindings: loadBindings() });
  key('KeyD');
  assert.equal(input.requests.length, 0);
  key('KeyX');
  key('KeyX', false);
  assert.deepEqual(input.requests.map(r => r.action), ['press', 'release']);
});

test('이미 쓰는 키로 바꾸면 두 동작의 키를 교환하고 중복 없이 저장한다', () => {
  const bindings = { ...defaultBindings };
  assignBinding(bindings, 'KeyD', 'KeyS');
  assert.equal(bindings.KeyS, 'KeyD');
  assert.equal(bindings.KeyD, 'KeyS');
  saveBindings(bindings);
  assert.deepEqual(loadBindings(), bindings);
});

test('메뉴 중 입력은 경기에 전달하지 않고 다시 시작할 때 누른 상태를 초기화한다', () => {
  let enabled = false;
  const input = createInput(() => {}, () => {}, { isEnabled: () => enabled });
  key('KeyD');
  key('ArrowRight');
  assert.equal(input.requests.length, 0);
  assert.equal(input.keys.ArrowRight, false);
  enabled = true;
  key('KeyD');
  key('ArrowRight');
  assert(input.keys.KeyD && input.keys.ArrowRight);
  input.clear();
  assert.equal(input.requests.length, 0);
  assert(!input.keys.KeyD && !input.keys.ArrowRight);
});
