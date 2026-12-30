import { Vector3 } from 'three';
import { playerHeight, powerTiming } from './config.js';

const shotNames = { normal: '일반 슛', low: '낮은 슛', finesse: '감아차기', power: '파워슛' };
const timingNames = { early: '너무 빠름', perfect: '타이밍 성공!', late: '너무 늦음', miss: '입력 없음' };

export function createHud(label = action => action.replace('Key', '')) {
  const hud = document.createElement('div');

  hud.id = 'hud';

  hud.setAttribute('role', 'status');
  hud.setAttribute('aria-atomic', 'true');
  hud.setAttribute('aria-description', '방향키 이동, Shift 질주, D 슛, DD 낮은 슛, ZD 감아차기, FD 후 녹색에서 D 파워슛, S 패스, W 스루, A 크로스, 수비 시 S 선수 변경, 방향키와 S로 방향 지정, D 압박, Space 태클, F 하드 태클, A 슬라이딩, V 카메라, R 초기화');
  hud.innerHTML = `
    <div class="scoreboard">
      <span class="team home">홈</span>
      <strong class="home-score"></strong>
      <span class="divider">–</span>
      <strong class="away-score"></strong>
      <span class="team away">원정</span>
    </div>
    <div class="goal-banner" hidden></div>
  `;

  document.body.appendChild(hud);
  const home = hud.querySelector('.home-score');
  const away = hud.querySelector('.away-score');
  const banner = hud.querySelector('.goal-banner');
  const scoreboard = hud.querySelector('.scoreboard');
  const restartBanner = document.createElement('div');
  restartBanner.id = 'restart-banner';
  restartBanner.hidden = true;
  restartBanner.setAttribute('role', 'status');
  document.body.appendChild(restartBanner);
  const menuHint = document.createElement('button');
  menuHint.id = 'pause-hint';
  menuHint.textContent = 'Esc  메뉴 · 조작키';
  menuHint.addEventListener('click', () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })));
  document.body.appendChild(menuHint);

  // 강도는 왼쪽 아래에, FD의 타이밍만 선수 위에 같은 바 하나로 표시한다.
  const meter = document.createElement('div');
  meter.id = 'shot-meter';
  meter.hidden = true;
  meter.setAttribute('role', 'meter');
  meter.setAttribute('aria-valuemin', '0');
  meter.setAttribute('aria-valuemax', '100');
  meter.style.setProperty('--green-start', powerTiming.greenStart * 100 + '%');
  meter.style.setProperty('--green-end', powerTiming.greenEnd * 100 + '%');
  document.body.appendChild(meter);
  const anchor = new Vector3();
  const pointer = document.createElement('div');
  pointer.id = 'pass-pointer';
  pointer.hidden = true;
  document.body.appendChild(pointer);

  function showReceiver(receiver, camera) {
    if (!receiver) {
      if (!pointer.hidden) pointer.hidden = true;
      return false;
    }
    anchor.copy(receiver.player.position);
    anchor.y = 0;
    anchor.project(camera);
    const x = anchor.x * window.innerWidth / 2;
    const y = -anchor.y * window.innerHeight / 2;
    const scale = Math.max(1, Math.abs(x) / (window.innerWidth / 2 - 16), Math.abs(y) / (window.innerHeight / 2 - 16));
    pointer.hidden = scale === 1;
    if (!pointer.hidden) {
      pointer.style.left = (window.innerWidth / 2 + x / scale) + 'px';
      pointer.style.top = (window.innerHeight / 2 + y / scale) + 'px';
      pointer.style.transform = 'translate(-50%, -50%) rotate(' + Math.atan2(y, x) + 'rad)';
    }
    return Math.abs(x / scale) < 120 && y / scale + window.innerHeight / 2 < 83;
  }

  function updateShot(shot, position, camera, players = [], ballPosition) {
    showReceiver(shot?.receiver, camera);
    // 카메라가 보는 선수의 머리 위치를 화면 픽셀 좌표로 바꾼다.
    anchor.copy(position);
    anchor.y += playerHeight / 2;
    anchor.project(camera);
    const x = (1 + anchor.x) * window.innerWidth / 2;
    const headY = (1 - anchor.y) * window.innerHeight / 2;
    const box = scoreboard.getBoundingClientRect();
    function overlaps(point) {
      anchor.copy(point).project(camera);
      const px = (1 + anchor.x) * window.innerWidth / 2;
      const py = (1 - anchor.y) * window.innerHeight / 2;
      return anchor.z < 1 && px > box.left - 15 && px < box.right + 15 &&
        py > box.top - 20 && py < box.bottom + 24;
    }
    const nearScore = players.some(p => overlaps(p.player.position)) || (ballPosition && overlaps(ballPosition));
    hud.classList.toggle('near-player', Boolean(nearScore));

    if (!shot) {
      if (!meter.hidden) meter.hidden = true;
      return;
    }
    meter.hidden = false;
    const timing = shot.type === 'power' && (shot.phase === 'timing' || shot.phase === 'feedback');
    const progress = timing ? shot.marker : shot.charge;
    meter.classList.toggle('timing', timing);
    meter.dataset.result = shot.result || '';
    meter.style.setProperty('--progress', progress * 100 + '%');
    meter.setAttribute('aria-label', timing ? '파워슛 타이밍' : (shotNames[shot.type] || '패스') + ' 강도');
    meter.setAttribute('aria-valuenow', Math.round(progress * 100));
    meter.setAttribute('aria-valuetext', timing
      ? (timingNames[shot.result] || '녹색에서 D')
      : Math.round(progress * 100) + '%');
    if (!timing) return;

    // 화면 위쪽에 공간이 부족하면 발 아래에 표시한다.
    let y = headY - 10;
    if (y < 14 || (y > box.top - 5 && y < box.bottom + 16 && x > box.left - 70 && x < box.right + 70)) {
      anchor.copy(position);
      anchor.y -= playerHeight / 2;
      anchor.project(camera);
      y = Math.max(16, (1 - anchor.y) * window.innerHeight / 2 + 19);
    }
    meter.style.setProperty('--x', Math.round(x) + 'px');
    meter.style.setProperty('--y', Math.round(y) + 'px');
  }

  function update(score, team) {
    home.textContent = score.home;
    away.textContent = score.away;
    banner.hidden = !team;
    banner.textContent = team ? (team === 'home' ? '홈 득점!' : '원정 득점!') : '';
  }

  function updateRestart(restart) {
    restartBanner.hidden = !restart;
    if (!restart) return;
    const titles = { throwIn: '스로인', corner: '코너킥', goalKick: '골킥' };
    const title = (restart.side === 1 ? '홈 ' : '원정 ') + titles[restart.type];
    let hint = '상대 팀이 준비하고 있습니다';
    if (restart.side === 1) {
      hint = restart.type === 'throwIn' ? label('KeyS') + ' 짧게 던지기 · ' + label('KeyA') + ' 길게 던지기'
        : restart.type === 'corner' ? label('KeyA') + ' 크로스 · ' + label('KeyS') + ' 짧은 패스'
        : label('KeyS') + ' 짧은 패스 · ' + label('KeyA') + ' 긴 골킥';
    }
    const text = title + '  ·  ' + hint;
    if (restartBanner.textContent !== text) restartBanner.textContent = text;
  }

  return { update, updateShot, updateRestart };
}
