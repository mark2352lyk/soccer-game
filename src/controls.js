export const controlActions = [
  ['ArrowUp', '위로 이동', 'ArrowUp'],
  ['ArrowDown', '아래로 이동', 'ArrowDown'],
  ['ArrowLeft', '왼쪽으로 이동', 'ArrowLeft'],
  ['ArrowRight', '오른쪽으로 이동', 'ArrowRight'],
  ['Shift', '질주', 'ShiftLeft'],
  ['KeyD', '슛 / 압박', 'KeyD'],
  ['KeyS', '패스 / 선수 전환', 'KeyS'],
  ['KeyW', '스루 패스 / 키퍼 전진', 'KeyW'],
  ['KeyA', '크로스 / 슬라이딩', 'KeyA'],
  ['Space', '스탠딩 태클', 'Space'],
  ['KeyZ', '감아차기·강한 패스 조합', 'KeyZ'],
  ['KeyQ', '침투·로빙 조합 / 협력 수비', 'KeyQ'],
  ['KeyF', '파워슛 조합 / 하드 태클', 'KeyF'],
  ['KeyC', '견제 / 수신 보조 취소 조합', 'KeyC'],
  ['KeyV', '카메라 전환', 'KeyV'],
  ['KeyR', '경기 초기화', 'KeyR'],
];

export const defaultBindings = Object.fromEntries(controlActions.map(([action, , code]) => [action, code]));
const storageKey = 'soccer-controls-v1';

export function isBindable(code) {
  return /^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Space|ShiftLeft)$/.test(code);
}

export function loadBindings() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && controlActions.every(([action]) => isBindable(saved[action]))) {
      const bindings = Object.fromEntries(controlActions.map(([action]) => [action, saved[action]]));
      if (new Set(Object.values(bindings)).size === controlActions.length) return bindings;
    }
  } catch { /* 저장이 차단된 브라우저에서는 기본 키를 사용한다. */ }
  return { ...defaultBindings };
}

export function saveBindings(bindings) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(bindings));
    return true;
  } catch {
    return false;
  }
}

export function keyLabel(code) {
  const names = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    ShiftLeft: 'Shift', Shift: 'Shift', Space: 'Space',
  };
  return names[code] || code.replace(/^Key|^Digit/, '');
}

export function assignBinding(bindings, action, code) {
  const previous = bindings[action];
  const occupied = controlActions.find(([other]) => other !== action && bindings[other] === code);
  if (occupied) bindings[occupied[0]] = previous;
  bindings[action] = code;
  return occupied?.[1];
}
