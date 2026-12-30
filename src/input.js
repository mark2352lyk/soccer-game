import { defaultBindings } from './controls.js';

export function createInput(onReset, onCancel, options = {}) {
  const keys = {
    ArrowRight: false,
    ArrowLeft: false,
    ArrowUp: false,
    ArrowDown: false,
    Shift: false,
    KeyZ: false,
    KeyF: false,
    KeyQ: false,
    KeyC: false,
    KeyW: false,
    KeyD: false,
  };

  const requests = [];
  let dHeld = false;
  const view = { overview: false };
  const bindings = options.bindings || defaultBindings;
  const isEnabled = options.isEnabled || (() => true);
  function actionFor(event) {
    const physical = event.code === 'ShiftRight' || event.code === 'Shift' ? 'ShiftLeft' : event.code;
    return Object.keys(bindings).find(action => bindings[action] === physical);
  }
  const passKeys = { KeyS: 'short', KeyW: 'through', KeyA: 'lob' };
  function passType(code) {
    if (keys.KeyQ) return { KeyS: 'oneTwo', KeyW: 'lofted', KeyA: 'early' }[code];
    if (keys.KeyZ) return { KeyS: 'driven', KeyW: 'fastThrough', KeyA: 'bounce' }[code];
    return passKeys[code];
  }
  function aim() {
    return {
      x: Number(keys.ArrowRight) - Number(keys.ArrowLeft),
      z: Number(keys.ArrowDown) - Number(keys.ArrowUp),
    };
  }

  window.addEventListener('keydown', function (event) {
    if (!isEnabled() || event.ctrlKey || event.metaKey || event.altKey) return;
    const code = actionFor(event);
    if (!code) return;
    event.preventDefault();
    const canCancel = keys.Shift && keys.KeyC;
    if (code in keys && !event.repeat) keys[code] = true;
    if (code in passKeys && !event.repeat) {
      requests.push({ action: 'passStart', code, type: passType(code), ...aim() });
    }
    if (code === 'Space' || code === 'KeyF') {
      if (!event.repeat) requests.push({ action: 'challenge', hard: code === 'KeyF', ...aim() });
    }
    if (code.startsWith('Arrow') && !event.repeat) {
      requests.push({ action: 'receiveMove', ...aim(), sprint: keys.Shift });
    }
    if (!canCancel && keys.Shift && keys.KeyC) requests.push({ action: 'cancelReceive' });

    // V 키로 카메라 변경
    if (code === 'KeyV' && !event.repeat) {
      view.overview = !view.overview;
    }

    // R 키로 공과 선수 초기화
    if (code === 'KeyR' && !event.repeat) {
      requests.length = 0;
      dHeld = false;
      keys.KeyD = false;
      onReset();
    }

    // 물리 계산 사이에 짧게 눌렀다 떼어도 두 입력의 순서를 보존한다.
    if (code === 'KeyD' && !event.repeat && !dHeld) {
      dHeld = true;
      requests.push({
        action: 'press',
        type: keys.KeyF ? 'power' : keys.KeyZ ? 'finesse' : 'normal',
        ...aim(),
      });
    }
  });

  window.addEventListener('keyup', function (event) {
    const code = actionFor(event);
    if (!code) return;
    if (isEnabled()) event.preventDefault();
    if (code === 'KeyD' && dHeld) {
      dHeld = false;
      requests.push({ action: 'release' });
    }
    if (code in passKeys && isEnabled()) requests.push({ action: 'passEnd', code });
    if (code in keys) keys[code] = false;
  });

  // 다른 창으로 이동하면 입력 초기화
  function clear() {
    dHeld = false;
    requests.length = 0;
    onCancel();
    for (const key in keys) {
      keys[key] = false;
    }
  }
  window.addEventListener('blur', clear);
  return { keys, view, requests, clear };
}
