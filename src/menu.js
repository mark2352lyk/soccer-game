import { assignBinding, controlActions, defaultBindings, isBindable, keyLabel, saveBindings } from './controls.js';

export function createMenu(bindings, onPause, onResume) {
  const overlay = document.createElement('section');
  overlay.id = 'game-menu';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'menu-title');
  overlay.innerHTML = `
    <div class="menu-card">
      <div class="menu-home">
        <p class="menu-eyebrow">3D FOOTBALL</p>
        <h1 id="menu-title">11대11 축구</h1>
        <p class="menu-description">패스로 공간을 만들고<br>직접 골을 완성하세요.</p>
        <div class="menu-actions">
          <button class="button-primary" data-menu="play">경기 시작 <span aria-hidden="true">→</span></button>
          <button class="button-secondary" data-menu="settings">조작키 설정</button>
        </div>
        <p class="menu-help">빨간 팀을 조작합니다.<br>경기 중 Esc를 누르면 이 화면을 열 수 있어요.</p>
      </div>
      <div class="menu-settings" hidden>
        <div class="settings-heading">
          <div><p class="menu-eyebrow">CONTROLS</p><h2>조작키 설정</h2></div>
          <button class="button-text" data-menu="back">돌아가기</button>
        </div>
        <p class="settings-description">바꾸고 싶은 키를 선택한 뒤 새 키를 누르세요.</p>
        <div class="binding-grid"></div>
        <p class="binding-status" role="status">변경한 키는 이 브라우저에 자동 저장됩니다.</p>
        <div class="combo-guide"></div>
        <div class="settings-footer">
          <button class="button-text" data-menu="defaults">기본 키로 복원</button>
          <button class="button-primary" data-menu="done">설정 완료</button>
        </div>
      </div>
    </div>
    <div class="menu-scene-label" aria-hidden="true"><i></i> 홈 <span>vs</span> 원정 <i></i></div>
  `;
  document.body.appendChild(overlay);
  const home = overlay.querySelector('.menu-home');
  const settings = overlay.querySelector('.menu-settings');
  const play = overlay.querySelector('[data-menu="play"]');
  const grid = overlay.querySelector('.binding-grid');
  const status = overlay.querySelector('.binding-status');
  const guide = overlay.querySelector('.combo-guide');
  const buttons = new Map();
  let playing = false;
  let started = false;
  let editing = null;

  for (const [action, title] of controlActions) {
    const row = document.createElement('div');
    row.className = 'binding-row';
    const label = document.createElement('span');
    label.textContent = title;
    const button = document.createElement('button');
    button.className = 'binding-key';
    button.dataset.action = action;
    button.setAttribute('aria-label', title + ' 키 변경');
    button.addEventListener('click', () => {
      editing = action;
      status.textContent = title + '에 사용할 키를 누르세요. Esc로 취소합니다.';
      renderBindings();
    });
    row.append(label, button);
    grid.appendChild(row);
    buttons.set(action, button);
  }

  function renderBindings() {
    for (const [action, button] of buttons) {
      button.textContent = action === editing ? '입력 대기…' : keyLabel(bindings[action]);
      button.classList.toggle('listening', action === editing);
      button.setAttribute('aria-pressed', String(action === editing));
    }
    const label = action => keyLabel(bindings[action]);
    guide.textContent = [
      label('KeyD') + '를 길게 눌러 슛 강도 조절',
      label('KeyZ') + '+' + label('KeyD') + ' 감아차기',
      label('KeyF') + '+' + label('KeyD') + ' 후 녹색에서 ' + label('KeyD') + ' 파워슛',
      label('KeyQ') + '+' + label('KeyW') + ' 로빙 스루',
      '방향키+' + label('KeyS') + ' 수비 선수 지정',
      label('Shift') + '+' + label('KeyC') + ' 수신 보조 취소',
    ].join(' · ');
  }

  function showHome() {
    editing = null;
    home.hidden = false;
    settings.hidden = true;
    play.focus();
  }

  function resume() {
    started = playing = true;
    overlay.hidden = true;
    document.body.classList.remove('menu-open');
    onResume();
  }

  function open() {
    playing = false;
    overlay.hidden = false;
    document.body.classList.add('menu-open');
    overlay.querySelector('#menu-title').textContent = started ? '잠시 쉬어가기' : '11대11 축구';
    play.childNodes[0].textContent = started ? '경기 계속 ' : '경기 시작 ';
    showHome();
    onPause();
  }

  overlay.addEventListener('click', event => {
    const action = event.target.closest('[data-menu]')?.dataset.menu;
    if (action === 'play') resume();
    if (action === 'settings') {
      home.hidden = true;
      settings.hidden = false;
      renderBindings();
      overlay.querySelector('[data-menu="back"]').focus();
    }
    if (action === 'back' || action === 'done') showHome();
    if (action === 'defaults') {
      Object.assign(bindings, defaultBindings);
      editing = null;
      const saved = saveBindings(bindings);
      status.textContent = saved ? '기본 조작키로 복원했습니다.' : '기본 조작키를 이번 실행에 적용했습니다.';
      renderBindings();
    }
  });

  window.addEventListener('keydown', event => {
    if (playing) {
      if (event.code === 'Escape' && !event.repeat) {
        event.preventDefault();
        open();
      }
      return;
    }
    if (editing) {
      event.preventDefault();
      if (event.repeat) return;
      if (event.code === 'Escape') {
        editing = null;
        renderBindings();
        status.textContent = '키 변경을 취소했습니다.';
        return;
      }
      const code = event.code === 'ShiftRight' ? 'ShiftLeft' : event.code;
      if (!isBindable(code) || event.ctrlKey || event.metaKey || event.altKey) {
        status.textContent = '영문 키, 숫자, 방향키, Shift, Space 중에서 선택하세요.';
        return;
      }
      const swapped = assignBinding(bindings, editing, code);
      editing = null;
      const saved = saveBindings(bindings);
      status.textContent = swapped ? swapped + '의 키와 서로 바꿨습니다.' : '조작키를 변경했습니다.';
      if (!saved) status.textContent += ' 이번 실행에 적용됩니다.';
      renderBindings();
      return;
    }
    if (event.code === 'Escape' && !event.repeat) {
      event.preventDefault();
      if (!settings.hidden) showHome();
      else if (started) resume();
    }
    if (event.code === 'Tab') {
      const focusable = [...overlay.querySelectorAll('button')].filter(button => button.offsetParent);
      const first = focusable[0], last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  renderBindings();
  open();
  return { open, get playing() { return playing; } };
}
