import RAPIER from '@dimforge/rapier3d-compat';
import { ballRadius, gravity, goalWidth, passChargeSeconds, fieldLength, fieldWidth, fixedDelta, penaltyDepth, penaltyWidth, playerHeight } from './config.js';
import { getScoringTeam } from './field.js';
import { getRestart, restartLineup } from './restarts.js';
import { createDribble } from './dribble.js';
import { resetBall } from './ball.js';
import { updatePlayer } from './player.js';
import { createSquads, moveSquads } from './squads.js';
import { distance, clamp, chooseReceiver, planPass, launchPass, advancePass, receptionPoint } from './passing.js';
import { nearest, steer, support, carry, decide, keeperMove, contain, switchOrder, defensiveRoles, coverLane } from './tactics.js';

const end = fieldLength / 2;
const full = Math.round(passChargeSeconds / fixedDelta);
const timers = ['slide', 'lunge', 'recovery', 'tackleWait', 'run', 'kick', 'dive', 'jump', 'throwing'];
const receiveBuffer = Math.round(0.22 / fixedDelta);

export function createMatch(scene, world, ballBody, random = Math.random) {
  const squad = createSquads(scene, world);
  const players = squad.players;
  const teams = { 1: players.slice(0, 11), '-1': players.slice(11) };
  const dribble = createDribble();
  const pressure = new Map();
  const ballCollider = ballBody.collider(0);
  const playerColliders = new Map(players.map(p => [p.body.collider(0).handle, p]));
  ballCollider.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
  const contacts = new RAPIER.EventQueue(true);
  let selected, owner, last, flight, pass, volley, shotBy;
  let restart, pinnedBall, lastTouch;
  let held, nextDecision, waiting, shotWindup, firstTouch;
  let ball, velocity, switchCycle;

  function cancel() {
    dribble.cancelShot();
    pass = volley = null;
    firstTouch = null;
    switchCycle = null;
    if (flight) flight.move = null;
  }

  function select(p) {
    if (selected === p) return;
    selected = p;
  }

  function take(p) {
    const move = flight?.receiver === p && !flight.manual ? flight.move : null;
    const touch = move && flight.age - move.at <= receiveBuffer ? move : null;
    cancel();
    firstTouch = touch ? { ...touch, ticks: 6 } : null;
    dribble.take(p.body, p.side, touch);
    lastTouch = p;
    owner = last = p;
    held = 0;
    p.run = 0;
    flight = shotWindup = null;
    nextDecision = p.keeper ? 44 : 17 + Math.floor(13 * random());
    if (p.side === 1) select(p);
    else if (selected.keeper) select(nearest(teams[1], p));
    // 첫 터치로 수평 속도를 흡수한다.
    ballBody.setLinvel({ x: p.vx, y: 0, z: p.vz }, true);
    ballBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  function kickOff(side = 1) {
    flight = null;
    restart = null;
    unpinBall();
    pressure.clear();
    squad.reset(side);
    resetBall(ballBody);
    select(teams[1][9]);
    take(teams[side][9]);
    waiting = side === 1;
    shotBy = null;
    squad.sync(selected);
  }

  function pinBall(position) {
    if (!pinnedBall) pinnedBall = { groups: ballCollider.collisionGroups() };
    ballCollider.setCollisionGroups(0);
    ballBody.setGravityScale(0, true);
    ballBody.setTranslation(position, true);
    ballBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    ballBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  function unpinBall() {
    if (!pinnedBall) return;
    ballCollider.setCollisionGroups(pinnedBall.groups);
    ballBody.setGravityScale(1, true);
    pinnedBall = null;
  }

  function beginRestart(info) {
    cancel();
    dribble.reset();
    unpinBall();
    flight = null;
    owner = null;
    pressure.clear();
    const layout = restartLineup(info, teams[info.side], teams[-info.side]);
    restart = { ...info, ...layout, ticks: 0 };
    last = layout.taker;
    lastTouch = last;
    if (info.type === 'throwIn') last.throwing = 17;
    waiting = false;
    shotWindup = null;
    for (const [p, position] of layout.positions) {
      Object.assign(p, position, { vx: 0, vz: 0, intentX: 0, intentZ: 0, yaw: Math.atan2(position.dx, position.dz) });
      for (const timer of timers) p[timer] = 0;
      p.body.setTranslation({ x: p.x, y: playerHeight / 2, z: p.z }, true);
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    if (info.side === 1) select(last);
    else select(nearest(teams[1], info));
    const height = info.type === 'throwIn' ? 1.96 : ballRadius;
    ball = { x: info.x, y: height, z: info.z };
    pinBall(ball);
    squad.sync(selected);
  }

  // 물리 충돌에서 닿은 선수도 마지막 터치로 기록한다. 골대와 잔디는 제외한다.
  function advancePhysics() {
    const before = ballBody.translation();
    world.step(contacts);
    contacts.drainCollisionEvents((a, b, started) => {
      if (!started || restart || (a !== ballCollider.handle && b !== ballCollider.handle)) return;
      const p = playerColliders.get(a === ballCollider.handle ? b : a);
      if (p) {
        lastTouch = p;
        if (flight && p !== last) flight.directThrow = false;
      }
    });
    if (restart) return null;
    const after = ballBody.translation();
    const scoring = getScoringTeam(before, after);
    // 스로인한 공이 다른 선수에게 닿지 않고 골문에 들어가면 골킥이나 코너로 재개한다.
    const directThrow = scoring && flight?.directThrow;
    const from = directThrow ? { ...before, y: 4 } : before;
    const to = directThrow ? { ...after, y: 4 } : after;
    const out = getRestart(from, to, lastTouch.side);
    if (out) {
      beginRestart(out);
      return null;
    }
    return scoring;
  }

  function restartReceiver(command) {
    const { type, targets, taker } = restart;
    if (type === 'corner') {
      if (['short', 'driven', 'through'].includes(command.type)) return targets[0];
      return targets[command.charge < 0.56 ? 1 : 2] || targets[0];
    }
    if (type === 'throwIn') {
      const options = teams[taker.side].filter(p => p !== taker && !p.keeper && distance(p, taker) < 27);
      const aim = { ...command, type: 'short' };
      return chooseReceiver(taker, options, teams[-taker.side], aim) || targets[0];
    }
    if (['short', 'driven'].includes(command.type)) return targets[command.z > 0 ? 1 : 0];
    const options = teams[taker.side].filter(p => !p.keeper && distance(p, taker) > 14);
    return chooseReceiver(taker, options, teams[-taker.side], command) || targets[0];
  }

  function updateRestart(keys, requests) {
    restart.ticks++;
    if (restart.ticks <= 32) {
      requests.length = 0;
      return;
    }
    const { taker, side, type } = restart;
    if (side === -1) {
      requests.length = 0;
      if (restart.ticks >= 100) {
        const command = { type: type === 'corner' ? 'lob' : type === 'goalKick' ? 'lob' : 'short',
          charge: type === 'corner' ? 0.45 : 0.38, x: side, z: 0 };
        command.receiver = restartReceiver(command);
        if (type === 'throwIn') command.type = 'lob';
        send(taker, command);
      }
      return;
    }
    for (const r of requests) {
      if (!pass && (r.action === 'passStart' || r.action === 'press')) {
        const code = r.action === 'press' ? 'KeyD' : r.code;
        pass = { ...r, type: r.action === 'press' ? 'lob' : r.type, code, ticks: 0,
          charge: 1 / full, taps: 1, wait: -1 };
      } else if (pass && r.action === 'passStart' && r.code === 'KeyA' && pass.code === 'KeyA' && pass.wait >= 0) {
        pass.taps++;
        pass.type = pass.taps === 2 ? 'lowCross' : 'groundCross';
        pass.wait = pass.taps === 2 ? 8 : 0;
      } else if (pass && ((r.action === 'passEnd' && r.code === pass.code) || (r.action === 'release' && pass.code === 'KeyD'))) {
        pass.wait = type === 'corner' && pass.code === 'KeyA' ? 8 : 0;
      }
    }
    requests.length = 0;
    if (!pass) return;
    if (pass.wait < 0) {
      pass.charge = Math.min(1, ++pass.ticks / full);
      const x = Number(!!keys.ArrowRight) - Number(!!keys.ArrowLeft);
      const z = Number(!!keys.ArrowDown) - Number(!!keys.ArrowUp);
      if (x || z) { pass.x = x; pass.z = z; }
      if (pass.charge === 1) pass.wait = type === 'corner' && pass.code === 'KeyA' ? 8 : 0;
    }
    pass.receiver = restartReceiver(pass);
    if (pass.wait === 0) {
      if (type === 'throwIn') pass.type = 'lob';
      send(taker, pass);
    } else if (pass.wait > 0) pass.wait--;
  }

  function rememberDirection(x, z, sprint) {
    const length = Math.hypot(x, z);
    if (length && flight?.receiver === selected && !flight.manual) {
      flight.move = { x: x / length, z: z / length, at: flight.age, sprint };
    }
  }

  function switchDefender(aim) {
    const target = flight?.receiver?.side === -1 ? flight : {
      x: ball.x + velocity.x * 0.22,
      z: ball.z + velocity.z * 0.22,
    };
    if (aim.x || aim.z) {
      switchCycle = null;
      const [next] = switchOrder(teams[1], selected, target, aim);
      if (next) select(next);
      return;
    }
    const order = switchCycle?.order ?? switchOrder(teams[1], selected, target, aim);
    const current = order.indexOf(selected);
    const start = switchCycle ? current + 1 : current === 0 ? 1 : 0;
    for (let i = 0; i < order.length; i++) {
      const next = order[(start + i) % order.length];
      if (next === selected || next.recovery || next.slide || next.lunge) continue;
      select(next);
      switchCycle = { order, ticks: 36 };
      break;
    }
  }

  function stop() {
    cancel();
    for (const p of players) p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  }

  function kicked(p, kind, plan = {}) {
    owner = null;
    lastTouch = p;
    last = p;
    flight = { ...plan, kind, age: 0, origin: ballBody.translation(), previous: ballBody.linvel() };
    shotWindup = pass = volley = firstTouch = null;
    if (kind !== 'loose') p.kick = 12;
    if (kind === 'shot') shotBy = p;
    if (p.side === 1 && plan.receiver) select(plan.receiver);
  }

  function send(p, command) {
    const receiver = command.receiver || chooseReceiver(p, teams[p.side], teams[-p.side], command);
    if (!receiver) { pass = null; return; }
    const setPiece = restart?.type;
    const plan = planPass(p, receiver, ball, command.type, command.charge, setPiece !== 'goalKick' && setPiece !== 'throwIn');
    if (setPiece === 'throwIn') {
      plan.directThrow = true;
      p.throwing = 17;
    }
    restart = null;
    unpinBall();
    dribble.release(p.body);
    launchPass(ballBody, plan);
    if (command.type === 'oneTwo') p.run = 125;
    kicked(p, 'pass', plan);
  }

  function strike(p, aim) {
    dribble.shoot(p.body, ballBody, aim);
    kicked(p, 'shot');
  }

  function parry(p) {
    dribble.reset();
    ballBody.setLinvel({ x: p.side * 7, y: 3.2, z: (Math.sign(ball.z) || 1) * 12 }, true);
    kicked(p, 'loose');
    p.recovery = 20;
  }

  function crossContact() {
    if (flight?.kind !== 'pass' || !flight.cross || flight.age < flight.steps * 0.56) return false;
    if (velocity.y > 0.6 || ball.y > 2.18) return false;
    const attacker = flight.receiver;
    const attackGap = distance(attacker, ball);
    const high = ball.y >= 1.12;
    const mark = nearest(teams[-attacker.side], ball);
    const markGap = distance(mark, ball);
    // 공에 먼저 닿을 수 있는 위치를 잡은 수비수는 헤딩으로 걷어낸다.
    if (high && mark.side === -1 && !mark.recovery && !mark.slide && !mark.lunge && markGap < 1.04 &&
        (markGap < attackGap - 0.10 || attackGap > 1.15)) {
      mark.jump = 24;
      dribble.reset();
      dribble.release(mark.body);
      const flank = Math.sign(ball.z || velocity.z || 1);
      ballBody.setLinvel({ x: mark.side * 13, y: 4.1, z: flank * 5.2 }, true);
      ballBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
      kicked(mark, 'loose');
      return true;
    }
    if (attackGap > 1.14 || attacker.recovery || attacker.slide || attacker.lunge ||
        (!volley && attacker.side === 1)) return false;
    if (!high && markGap + 0.22 < attackGap) return false;

    const dx = attacker.side * end - ball.x;
    if (dx * attacker.side < 1) return false;
    const aim = volley?.z || -Math.sign(flight.origin.z || attacker.z || 1);
    const contested = clamp((1.85 - distance(mark, attacker)) / 1.1, 0, 1);
    const reaching = clamp((attackGap - 0.63) / 0.51, 0, 1);
    const corner = volley?.z ? goalWidth / 2 - 0.95 : high ? 2.25 : 1.9;
    const dz = aim * (corner - 0.45 * contested) - ball.z;
    const angle = Math.atan2(dz, dx);
    const pace = (high ? 21.5 : 24) - 2.6 * contested - 1.2 * reaching;
    const time = Math.max(0.13, Math.abs(dx / (Math.cos(angle) * pace)));
    const height = high ? 1.07 : 0.66;
    const y = clamp((height - ball.y) / time + gravity * time / 2, -4.1, 4.9);
    if (high) attacker.jump = 24;
    dribble.reset();
    dribble.release(attacker.body);
    ballBody.setLinvel({ x: Math.cos(angle) * pace, y, z: Math.sin(angle) * pace }, true);
    ballBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    kicked(attacker, 'shot', { crossFinish: true });
    return true;
  }

  // 골키퍼는 자기 페널티 구역 안에서 팔이 닿는 공만 처리한다.
  function trySave(p, speed) {
    const depth = end + p.side * ball.x;
    if (p.recovery || depth < 0 || depth > penaltyDepth || Math.abs(ball.z) > penaltyWidth / 2) return false;
    const diving = p.dive > 5 && p.dive <= 27;
    const diveRange = diving ? 0.34 * Math.sin(Math.PI * (32 - p.dive) / 32) : 0;
    const sideways = ball.z - p.z;
    const reach = 0.83 + (sideways * p.diveSign * p.side > 0 ? diveRange : 0);
    const lateral = sideways / reach;
    const height = Math.max(0, ball.y - 0.94) / (1.17 + diveRange * 0.3);
    if (Math.abs(p.x - ball.x) > 0.83 || lateral * lateral + height * height > 1) return false;
    if (speed > 35 || (diving && speed > 23)) parry(p);
    else {
      p.dive = 0;
      ball = { x: p.x + p.side * 0.72, y: ballRadius, z: p.z };
      ballBody.setTranslation(ball, true);
      take(p);
    }
    return true;
  }

  function looseBall() {
    const speed = Math.hypot(velocity.x, velocity.z);
    if (flight) {
      flight.age++;
      const v = flight.previous;
      // 충돌로 방향이 바뀌면 원래의 궤적 보정과 수신자 지정을 중단한다.
      if (v.x * velocity.x + v.z * velocity.z < speed * Math.hypot(v.x, v.z) * 0.86 ||
          (flight.kind === 'pass' && flight.age > flight.steps + 25)) {
        flight.kind = 'loose';
        flight.receiver = null;
        flight.turn = 0;
        volley = null;
        dribble.reset();
      }
      if (flight.kind === 'pass') {
        if (ball.y <= ballRadius + 0.015 && velocity.y <= 0.8) flight.turn = 0;
        advancePass(ballBody, flight);
      }
      flight.previous = ballBody.linvel();
    }
    if (Math.abs(ball.x) > end) return;
    for (const side of [1, -1]) {
      const keeper = teams[side][0];
      if (last !== keeper || flight?.age > 22) {
        if (trySave(keeper, speed)) return;
      }
    }
    if (crossContact()) return;
    const target = flight?.receiver;
    // 내려오는 로빙 패스를 가슴이나 허벅지로 받아 발 앞에 떨군다.
    if (ball.y > ballRadius + 0.34 && velocity.y < 0.4 && ball.y <= 2.04) {
      const receiving = target && flight.air && !target.recovery && flight.age > flight.steps * 0.6 &&
        distance(target, ball) < 1.05 && ball.y <= 1.75;
      const trap = receiving ? target : speed < 7 && players.find(p => !p.recovery && distance(p, ball) < 0.66);
      if (trap) {
        take(trap);
        return;
      }
    }
    if (ball.y > ballRadius + 0.34 || (flight?.kind === 'shot' && speed > 12)) return;
    let closest, range = 1.06;
    for (const p of players) {
      if (p.recovery || p.slide || (p === last && flight?.age < 19)) continue;
      const d = distance(p, ball);
      if (d < range) { closest = p; range = d; }
    }
    if (closest) take(closest);
  }

  function tackle(p, manual = false) {
    if (!owner || p.side === owner.side || p.tackleWait || p.recovery || (owner.keeper && held < 40)) return;
    const extended = p.slide || p.lunge;
    const reach = extended ? 1.65 : manual ? 1.58 : p.side === -1 ? 1.08 : 1.42;
    if (ball.y > 0.65 || distance(p, ball) > reach) return;
    const facing = (ball.x - p.x) * p.dx + (ball.z - p.z) * p.dz;
    if ((extended && facing < -0.35) || distance(p, owner) + 0.55 < distance(p, ball)) return;
    owner.recovery = 17;
    p.tackleWait = 40;
    if (extended) {
      dribble.reset();
      const speed = p.lunge ? 13 : 10;
      ballBody.setLinvel({ x: p.dx * speed, y: 1.1, z: p.dz * speed }, true);
      kicked(p, 'loose');
    } else {
      take(p);
      p.kick = 10;
    }
  }

  function extendLeg(p, dx, dz, hard = false) {
    if (p.slide || p.lunge || p.recovery || p.tackleWait) return;
    const len = Math.hypot(dx, dz) || 1;
    p.dx = dx / len;
    p.dz = dz / len;
    if (hard) {
      p.lunge = 11;
      p.kick = 12;
    } else p.slide = 23;
  }

  function handleInput(keys, requests) {
    const shots = [];
    const defending = (owner || last).side === -1;
    for (const r of requests) {
      const receiving = flight?.receiver === selected && !flight.manual;
      if (r.action === 'cancelReceive' && receiving) {
        flight.manual = true;
        flight.move = null;
        volley = null;
        continue;
      }
      if (r.action === 'receiveMove') {
        rememberDirection(r.x, r.z, r.sprint);
        continue;
      }
      if (receiving && r.action === 'press' && flight.cross) {
        volley = { z: r.z, ticks: 26 };
        continue;
      }
      if (owner === selected) {
        if (r.action === 'passStart' && !dribble.shotMeter) {
          if (!pass) {
            pass = { ...r, ticks: 0, charge: 1 / full, taps: 1, wait: -1 };
          } else if (r.code === 'KeyA' && pass.code === r.code && pass.wait >= 0) {
            pass.taps++;
            pass.type = pass.taps === 2 ? 'groundCross' : 'lowCross';
            pass.receiver = null;
            pass.wait = pass.taps === 2 ? 9 : 0;
          }
        } else if (r.action === 'passEnd' && pass?.code === r.code && pass.wait === -1) {
          pass.wait = r.code === 'KeyA' && pass.type === 'lob' ? 10 : 0;
        } else if (!pass && (r.action === 'press' || r.action === 'release')) {
          shots.push(r);
        }
      } else if (r.action === 'challenge' && defending && !selected.recovery && !selected.tackleWait) {
        if (r.hard) {
          if (r.x || r.z) extendLeg(selected, r.x, r.z, true);
          else extendLeg(selected, ball.x - selected.x, ball.z - selected.z, true);
        } else if (!selected.slide && !selected.lunge) {
          selected.kick = 10;
          tackle(selected, true);
          if (owner !== selected) selected.tackleWait = 16;
        }
      } else if (r.action === 'passStart' && !receiving) {
        if (r.code === 'KeyS') switchDefender(r);
        if (r.code === 'KeyA' && defending) {
          if (r.x || r.z) extendLeg(selected, r.x, r.z);
          else extendLeg(selected, ball.x - selected.x, ball.z - selected.z);
        }
      }
    }
    requests.length = 0;
    if (volley && --volley.ticks <= 0) volley = null;
    if (volley) {
      const z = Number(!!keys.ArrowDown) - Number(!!keys.ArrowUp);
      if (z) volley.z = z;
    }
    if (pass && pass.wait < 0) {
      pass.charge = Math.min(1, ++pass.ticks / full);
      const x = Number(!!keys.ArrowRight) - Number(!!keys.ArrowLeft);
      const z = Number(!!keys.ArrowDown) - Number(!!keys.ArrowUp);
      if (x || z) { pass.x = x; pass.z = z; }
      if (pass.charge === 1) {
        pass.receiver = null;
        pass.wait = pass.type === 'lob' ? 10 : 0;
      }
    }
    return shots;
  }

  function positionPlayers(keys) {
    const inPlay = owner || last;
    const forecast = {
      x: clamp(ball.x + velocity.x * 0.23, -end, end),
      z: clamp(ball.z + velocity.z * 0.23, -33.8, 33.8),
    };
    for (const side of [1, -1]) {
      const team = teams[side], opponents = teams[-side];
      const attacking = inPlay.side === side;
      const manual = side === 1 ? selected : null;
      const role = attacking ? null : defensiveRoles(team, ball, velocity, owner, flight, manual, pressure.get(side));
      pressure.set(side, role?.press);
      const chase = role?.press || nearest(team, forecast, manual);
      for (const p of team) {
        if (p.slide || p.lunge) {
          const speed = p.lunge ? 8 : 5 + 0.30 * p.slide;
          p.vx = p.dx * speed;
          p.vz = p.dz * speed;
        } else if (p.recovery) {
          p.vx = p.vz = 0;
        } else if (p.keeper && p !== owner) {
          keeperMove(p, ball, velocity, side === 1 && !attacking && keys.KeyW, flight);
        } else if (flight?.receiver === p && !flight.manual) {
          const target = receptionPoint(p, flight, ball, velocity);
          steer(p, target.x, target.z, 8.4);
        } else if (p === selected) {
          if (owner && !attacking && keys.KeyD) steer(p, ball.x, ball.z, keys.Shift ? 8.4 : 7.4);
          else updateManual(p, keys);
        } else if (owner === p) {
          if (p.keeper || shotWindup) steer(p, p.x, p.z, 0);
          else carry(p, opponents);
        } else if (!owner && p === chase && (!attacking || !flight?.receiver)) {
          const point = role && flight?.cross ? role.point : forecast;
          const speed = flight?.receiver ? (flight.cross ? 7.5 : 6.1) : 8;
          steer(p, point.x, point.z, speed);
        } else if (role && p === role.press && owner) {
          contain(p, owner, ball, held, role, side === 1 && keys.KeyQ);
        } else if (role && p === role.cover) {
          coverLane(p, role, ball, opponents);
        } else {
          support(p, ball, attacking, opponents);
        }
      }
    }
    moveSquads(players, ball);
  }

  function updateManual(p, keys) {
    const phase = pass ? 'charging' : dribble.shotMeter?.phase;
    const moving = keys.ArrowRight || keys.ArrowLeft || keys.ArrowUp || keys.ArrowDown;
    const touch = p === owner && !moving && firstTouch;
    const movement = touch ? {
      ArrowRight: touch.x > 0, ArrowLeft: touch.x < 0,
      ArrowDown: touch.z > 0, ArrowUp: touch.z < 0, Shift: touch.sprint,
    } : keys;
    updatePlayer(p.body, movement, phase);
    if (firstTouch && (moving || --firstTouch.ticks === 0)) firstTouch = null;
    const v = p.body.linvel();
    const slow = keys.KeyC && p !== owner ? 0.62 : 1;
    p.vx = v.x * slow;
    p.vz = v.z * slow;
  }

  function opponentTurn() {
    if (shotWindup) {
      if (--shotWindup.ticks <= 0) strike(owner, shotWindup.aim);
      return;
    }
    if (held < nextDecision) return;
    nextDecision = held + 13 + Math.floor(random() * 12);
    const choice = decide(owner, teams[-1], teams[1], held, random);
    if (choice?.shot) shotWindup = { ticks: 9 + Math.floor(random() * 7), aim: choice.shot };
    else if (choice) send(owner, choice);
  }

  function step(keys, requests) {
    if (restart) {
      ball = ballBody.translation();
      updateRestart(keys, requests);
      return;
    }
    if (waiting && !requests.length && !keys.ArrowRight && !keys.ArrowLeft && !keys.ArrowUp && !keys.ArrowDown) return;
    waiting = false;
    ball = ballBody.translation();
    velocity = ballBody.linvel();
    if (switchCycle && --switchCycle.ticks <= 0) switchCycle = null;
    for (const p of players) {
      const pos = p.body.translation();
      p.x = pos.x;
      p.z = pos.z;
      if (p.slide === 1) p.recovery = 32;
      if (p.lunge === 1) p.recovery = 15;
      if (p.dive === 1) p.recovery = 17;
      for (const key of timers) if (p[key]) p[key]--;
    }

    // 수치 오류로 바닥 아래에 빠지는 공만 복구한다. 아웃은 물리 계산 직후 판정한다.
    if (ball.y < -2) {
      requests.length = 0;
      kickOff(-last.side);
      return;
    }
    const pressedD = requests.some(r => r.action === 'press');
    const shots = handleInput(keys, requests);
    if (!owner) {
      if (flight?.receiver === selected && !flight.manual) {
        const x = Number(!!keys.ArrowRight) - Number(!!keys.ArrowLeft);
        const z = Number(!!keys.ArrowDown) - Number(!!keys.ArrowUp);
        rememberDirection(x, z, keys.Shift);
      }
      dribble.update(last.body, ballBody, false);
      looseBall();
    }
    if (owner) held++;
    positionPlayers(keys);

    if (owner?.side === -1 && (keys.KeyD || selected.slide || selected.lunge || pressedD)) {
      tackle(selected);
    } else if (owner?.side === 1 && held >= 20 && pressure.get(-1)) {
      const defender = pressure.get(-1);
      const gap = distance(defender, ball);
      if (defender.slide) tackle(defender);
      else if (held % 11 === 0) {
        // 위급한 뒷공간에서만 긴 태클을 시도한다. 실패하면 일어나는 동안 빈틈이 생긴다.
        if (ball.x > 30 && gap > 1.6 && gap < 2.8 && velocity.x > 3 &&
            distance(owner, ball) > 1.25 && random() < 0.24) {
          extendLeg(defender, ball.x + 0.14 * velocity.x - defender.x, ball.z + 0.14 * velocity.z - defender.z);
        } else tackle(defender);
      }
    }
    if (owner && !owner.keeper && held > 15 && end - owner.side * ball.x < 10) {
      trySave(teams[-owner.side][0], 0);
    }

    if (owner) {
      dribble.update(owner.body, ballBody, false);
      if (!dribble.hasBall) {
        cancel();
        kicked(owner, 'loose');
      } else if (owner.side === -1) {
        opponentTurn();
      } else if (pass) {
        if (pass.wait < 0 || !pass.receiver) pass.receiver = chooseReceiver(owner, teams[1], teams[-1], pass);
        if (pass.wait === 0) send(owner, pass);
        else if (pass.wait > 0) pass.wait--;
      } else {
        dribble.updateShot(owner.body, ballBody, shots, keys);
        if (!dribble.hasBall) kicked(owner, 'shot');
      }
    } else {
      dribble.updateShot(last.body, ballBody, [], keys);
    }
  }

  kickOff();
  return {
    players, step, advancePhysics, cancel, kickOff, stop,
    dispose: () => contacts.free(),
    sync() {
      const meter = dribble.shotMeter;
      const timing = meter?.type === 'power' && meter.phase !== 'charging';
      squad.sync(selected, pass?.receiver, timing);
    },
    get selected() { return selected; },
    get owner() { return owner; },
    get flight() { return flight; },
    get restart() { return restart; },
    get shotMeter() { return pass || dribble.shotMeter; },
    get meterPlayer() { return dribble.shotMeter?.phase === 'feedback' && shotBy ? shotBy : selected; },
  };
}
