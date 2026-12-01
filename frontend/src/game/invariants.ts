import type { GameState, Hand } from './types';

// 칩 합계, 팟 장부, 중복 플레이어, 차례 유효성을 검사해 위반 시 예외를 던진다
export function assertInvariants(s: GameState): void {
  ensure(validChipValues(s), 'INVALID_CHIPS');
  ensure(chipTotalMatches(s), 'CHIP_TOTAL');
  ensure(potLedgerMatches(s), 'POT_LEDGER');
  ensure(uniquePlayers(s), 'DUPLICATE_PLAYER');
  if (s.hand) {
    ensure(validBettingActor(s, s.hand), 'INVALID_ACTOR');
    ensure(s.hand.phase === 'betting' || s.hand.actorId === null, 'UNEXPECTED_ACTOR');
  }
}

// ─── 검사 ───

// 팟, 시작 칩 합계, 플레이어 칩 값이 모두 5칩 단위의 0 이상 정수인지 판단한다
function validChipValues(s: GameState) {
  const chips = [s.pot, s.initialTotal, ...s.players.flatMap((p) => [p.stack, p.B, p.H])];
  return chips.every((n) => Number.isSafeInteger(n) && n >= 0 && n % 5 === 0);
}

// 플레이어 스택과 팟의 합이 시작 칩 합계와 같은지 판단한다
function chipTotalMatches(s: GameState) {
  return s.players.reduce((n, p) => n + p.stack, 0) + s.pot === s.initialTotal;
}

// 핸드 누적 베팅액의 합이 팟과 같고, 라운드 베팅액이 핸드 누적 베팅액을 넘지 않는지 판단한다
function potLedgerMatches(s: GameState) {
  return s.players.reduce((n, p) => n + p.H, 0) === s.pot && s.players.every((p) => p.B <= p.H);
}

// 플레이어 id가 서로 겹치지 않는지 판단한다
function uniquePlayers(s: GameState) {
  return new Set(s.players.map((p) => p.id)).size === s.players.length;
}

// 진행 중인 베팅 단계라면 차례인 플레이어가 행동할 수 있고 대기 목록에 있어야 한다
function validBettingActor(s: GameState, h: Hand) {
  if (h.phase !== 'betting' || s.status !== 'playing') return true;
  const p = s.players.find((p) => p.id === h.actorId);
  return !!p && !p.folded && !p.eliminated && p.stack > 0 && h.pending.includes(p.id);
}

// 조건이 거짓이면 불변식 위반 코드로 예외를 던진다
function ensure(condition: boolean, code: string) {
  if (!condition) throw Error(code);
}
