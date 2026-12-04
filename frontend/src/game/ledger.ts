import type { GameEvent, GameState, Player, TransitionContext } from './types';

// 핸드 진행과 명령 핸들러가 함께 쓰는 칩 장부 이동과 이벤트 기록

// 플레이어의 스택에서 팟으로 칩을 옮겨 베팅 기록에 반영한다
export function pay(s: GameState, index: number, amount: number) {
  const p = s.players[index];
  p.stack -= amount;
  p.B += amount;
  p.H += amount;
  s.pot += amount;
}

// 이벤트 목록에 새 이벤트를 추가한다
export function emit(
  s: GameState,
  c: TransitionContext,
  events: GameEvent[],
  type: string,
  details: GameEvent['details'],
) {
  events.push({
    id: `${c.id}:${events.length}`,
    at: c.at,
    tournamentId: s.tournamentId,
    hand: s.hand?.number ?? 0,
    type,
    details,
  });
}

// 현재 라운드의 최고 베팅액 중 두 번째로 높은 베팅액을 초과한 금액을 베팅한 플레이어에게 돌려준다
export function returnUncalled(s: GameState): { playerId: string; amount: number } | null {
  const uncalled = uncalledOf(s);
  if (!uncalled) return null;
  refund(s, uncalled.player, uncalled.amount);
  return { playerId: uncalled.player.id, amount: uncalled.amount };
}

// 받지 않은 베팅액이 있으면 돌려주고 RETURN 이벤트를 남긴다
export function returnUncalledWithEvent(s: GameState, c: TransitionContext, events: GameEvent[]) {
  const returned = returnUncalled(s);
  if (returned) emit(s, c, events, 'RETURN', returned);
}

// ─── 계산 ───

// 가장 많이 베팅한 플레이어와, 두 번째로 많은 베팅액을 넘는 금액(넘지 않으면 null)
function uncalledOf(s: GameState) {
  const sorted = [...s.players].sort((a, b) => b.B - a.B);
  if (sorted[0].B <= sorted[1].B) return null;
  return { player: sorted[0], amount: sorted[0].B - sorted[1].B };
}

// ─── 상태 변경 ───

// pay의 반대로, 팟에서 플레이어 스택으로 칩을 되돌리고 베팅 기록에서 뺀다
function refund(s: GameState, p: Player, amount: number) {
  p.stack += amount;
  p.B -= amount;
  p.H -= amount;
  s.pot -= amount;
}
