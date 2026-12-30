export const fieldLength = 105;
export const fieldWidth = 68;
export const fieldMargin = 6;
export const lineWidth = 0.12;

export const goalWidth = 7.32;
export const goalHeight = 2.44;
export const goalDepth = 2;
export const postSize = 0.12;
export const goalPauseSeconds = 1.5;

export const penaltyDepth = 16.5;
export const penaltyWidth = 40.32;

export const goalAreaDepth = 5.5;
export const goalAreaWidth = 18.32;

export const centerRadius = 9.15;
export const penaltyDistance = 11;

export const playerHeight = 1.8;
export const playerWidth = 0.6;
export const playerSpeed = 6;

export const ballRadius = 0.2;
export const ballDamping = 0.35;
export const gravity = 9.81;

export const fixedDelta = 1 / 60;

// 드리블 설정
export const captureDistance = 1.1;
export const releaseDistance = 1.8;
export const dribbleOffset = 0.85;
export const dribbleStrength = 10;
export const dribbleMaxSpeed = 12;

// D를 누르는 시간(초)과 파워슛 타이밍 바의 성공 구간(0~1)
export const chargeSeconds = 0.6;
export const passChargeSeconds = 0.4;
export const powerTiming = { greenStart: 0.68, greenEnd: 0.86 };

// 50% 충전 시 수평·수직 충격량(N·s), 충전 후 준비 시간(초)
export const shots = {
  normal: { power: 18, lift: 1.95, delay: 0.17 },
  low: { power: 15, lift: 0.48, delay: 0 },
  finesse: {
    power: 18, lift: 2.6, delay: 0.1,
    maxBendDegrees: 30, // 골문을 잇는 직선에서 벗어날 수 있는 발사각
    maxCurveDistance: 26, // 공중에서 감기는 구간의 최대 길이(m)
  },
  power: { power: 25, lift: 3, delay: 0.55 }, // 준비 시간 동안 타이밍 바가 한 번 이동
};
export const shotCooldown = 0.35;
export const playerGroup = 1 << 1;
