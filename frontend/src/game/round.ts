import type {
  GameEvent,
  GameState,
  Hand,
  Player,
  TransitionContext,
  WinnerSelection,
} from './types';
import { nextSeat } from './positions';
import { buildPots, previewSettlement } from './settlement';
import { requireRule } from './rule';
import { emit, pay, returnUncalledWithEvent } from './ledger';
import { playingSeatsOf, seatJoiners } from './seating';

// 핸드 진행 흐름: 핸드 시작 → 차례 결정 → 라운드 마감 → 다음 스트리트 → 팟 지급 → 다음 핸드

// 새 핸드를 만들고 블라인드를 낸 뒤 첫 차례를 정한다
export function startHand(s: GameState, c: TransitionContext, events: GameEvent[]) {
  const previous = s.hand;
  const position = seatJoiners(s, previous);
  const alive = playingSeatsOf(s);
  const blinds = nextBlindsOf(s, previous);
  s.pendingBlinds = null;
  resetForNewHand(s);
  s.hand = newHandOf(s, c, previous, position, blinds, alive);
  postBlinds(s, position, blinds, alive);
  emit(s, c, events, 'HAND_START', { ...position, ...blinds });
  resolveRound(s, position.bbSeat, c, events);
}

// 행동 후 다음 차례를 정하거나 라운드 종료/단독 승리를 처리한다
export function resolveRound(
  s: GameState,
  after: number,
  c: TransitionContext,
  events: GameEvent[],
) {
  const h = s.hand!;
  const live = s.players.filter(inHand);
  h.pending = remainingPendingOf(h.pending, live);
  if (live.length === 1) return awardLastPlayer(s, live[0], c, events);
  if (h.pending.length) {
    h.actorId = nextActorOf(s, h, after);
    return;
  }
  finishRound(s, c, events);
}

// 베팅 라운드를 마감하고 쇼다운 또는 다음 스트리트로 진행한다
export function finishRound(s: GameState, c: TransitionContext, events: GameEvent[]) {
  const h = s.hand!;
  returnUncalledWithEvent(s, c, events);
  h.actorId = null;
  h.showdown = isShowdown(s, h);
  s.undo = null;
  emit(s, c, events, 'REVEAL', { showdown: h.showdown });
  if (h.showdown) h.phase = 'settlement';
  else advanceStreet(s, c, events);
}

// 다음 스트리트로 넘어가며 라운드 베팅 상태를 초기화한다
export function advanceStreet(s: GameState, c: TransitionContext, events: GameEvent[]) {
  const h = s.hand!;
  openNextStreet(h);
  s.players.forEach(resetBettingRound);
  h.pending = s.players.filter(canAct).map((p) => p.id);
  emit(s, c, events, 'STREET', { street: h.street });
  resolveRound(s, h.buttonSeat, c, events);
}

// 선택된 승자에게 팟을 지급하고 탈락 처리 후 다음 핸드 또는 종료로 이어간다
export function settle(
  s: GameState,
  winners: WinnerSelection,
  c: TransitionContext,
  events: GameEvent[],
) {
  const payouts = requirePayouts(s, winners);
  emit(s, c, events, 'PAYOUT', { pot: s.pot, payouts });
  s.players.forEach((p) => {
    receivePayout(p, payouts[p.id]);
    eliminateIfBroke(s, p, c, events);
  });
  s.pot = 0;
  s.undo = null;
  if (survivorsOf(s).length === 1) endTournament(s, c, events);
  else startHand(s, c, events);
}

// ─── 검증 ───

// 승자 선택으로 플레이어별 지급액을 계산하고, 선택이 맞지 않으면 정산 거절 코드로 거절한다
function requirePayouts(s: GameState, winners: WinnerSelection): Record<string, number> {
  // 모든 칩이 이미 돌아간 경우(예: 죽은 SB, 모두 폴드해 BB만 남음)는 고를 승자가 없지만 PAYOUT으로 핸드 끝을 표시한다
  if (s.pot === 0) return Object.fromEntries(s.players.map((p) => [p.id, 0]));
  const preview = previewSettlement(s, winners);
  requireRule(preview.ok, preview.error);
  return preview.payouts;
}

// ─── 계산 ───

// 예약한 블라인드, 없으면 이전 핸드의 블라인드, 첫 핸드면 설정한 블라인드
function nextBlindsOf(s: GameState, previous: Hand | null): Blinds {
  if (s.pendingBlinds) return s.pendingBlinds;
  return previous ? { sb: previous.sb, bb: previous.bb } : { sb: s.settings.sb, bb: s.settings.bb };
}

// 새 핸드 기록. 카드를 받고 칩이 남은 플레이어가 행동 대기 목록에 들어간다
function newHandOf(
  s: GameState,
  c: TransitionContext,
  previous: Hand | null,
  position: Positions,
  blinds: Blinds,
  alive: boolean[],
): Hand {
  const number = (previous?.number ?? 0) + 1;
  return {
    id: `${c.id}:hand:${number}`,
    number,
    street: 0,
    phase: 'betting',
    ...position,
    ...blinds,
    actorId: null,
    W: blinds.bb,
    R: blinds.bb,
    pending: s.players.filter((p, i) => alive[i] && p.stack > 0).map((p) => p.id),
    showdown: false,
  };
}

// 행동할 수 있는 플레이어만 남긴 대기 목록. 행동 가능한 사람이 한 명뿐이면 남의 베팅액에 못 미칠 때만 그 사람을 남긴다
function remainingPendingOf(pending: string[], live: Player[]) {
  const able = live.filter((p) => p.stack > 0);
  if (able.length !== 1) return pending.filter((id) => able.some((p) => p.id === id));
  const p = able[0];
  const maxOther = Math.max(0, ...live.filter((o) => o !== p).map((o) => o.B));
  return p.B < maxOther ? [p.id] : [];
}

// 직전 좌석 다음으로 대기 목록에 있는 플레이어
function nextActorOf(s: GameState, h: Hand, after: number) {
  return s.players[
    nextSeat(
      after,
      s.players.map((p) => h.pending.includes(p.id)),
    )
  ].id;
}

// 마지막 스트리트이거나 행동할 수 있는 사람이 한 명 이하이면 쇼다운이다
function isShowdown(s: GameState, h: Hand) {
  return h.street === 3 || s.players.filter(canAct).length <= 1;
}

// 폴드하지 않고 탈락하지 않은 플레이어인지 판단한다
function inHand(p: Player) {
  return !p.folded && !p.eliminated;
}

// 핸드에 남아 있고 칩도 남은, 행동할 수 있는 플레이어인지 판단한다
function canAct(p: Player) {
  return inHand(p) && p.stack > 0;
}

// 탈락하지 않은 플레이어 목록
function survivorsOf(s: GameState) {
  return s.players.filter((p) => !p.eliminated);
}

// ─── 상태 변경 ───

// 한 명만 남으면 받지 않은 베팅액을 돌려주고 모든 팟을 그 사람에게 정산한다
function awardLastPlayer(s: GameState, winner: Player, c: TransitionContext, events: GameEvent[]) {
  returnUncalledWithEvent(s, c, events);
  const winners = Object.fromEntries(buildPots(s).map((p) => [p.id, [winner.id]]));
  settle(s, winners, c, events);
}

// 새 핸드 전에 플레이어 베팅 기록과 팟, 되돌리기 기록을 비운다. 대기자는 이번 핸드에서 폴드 상태로 둔다
function resetForNewHand(s: GameState) {
  s.players.forEach((p) => {
    resetBettingRound(p);
    p.H = 0;
    p.folded = !!p.joining;
  });
  s.pot = 0;
  s.undo = null;
}

// 라운드마다 새로 시작하는 플레이어 베팅 상태를 비운다
function resetBettingRound(p: Player) {
  p.B = 0;
  p.actedAt = null;
  p.reopenAt = 0;
}

// 스트리트 번호를 올리고 베팅액과 최소 레이즈 폭을 새 라운드 값으로 되돌린다
function openNextStreet(h: Hand) {
  h.street++;
  h.W = 0;
  h.R = h.bb;
  h.phase = 'betting';
}

// 카드를 받는 SB·BB 좌석이 남은 칩 안에서 블라인드를 낸다
function postBlinds(s: GameState, position: Positions, blinds: Blinds, alive: boolean[]) {
  for (const [seat, amount] of [
    [position.sbSeat, blinds.sb],
    [position.bbSeat, blinds.bb],
  ]) {
    if (alive[seat]) pay(s, seat, Math.min(s.players[seat].stack, amount));
  }
}

// 지급액을 스택에 더하고 이번 핸드 베팅 기록을 비운다
function receivePayout(p: Player, amount: number) {
  p.stack += amount;
  p.B = 0;
  p.H = 0;
}

// 칩이 바닥난 플레이어를 탈락시키고 ELIMINATED 이벤트를 남긴다
function eliminateIfBroke(s: GameState, p: Player, c: TransitionContext, events: GameEvent[]) {
  if (p.stack !== 0 || p.eliminated) return;
  p.eliminated = true;
  emit(s, c, events, 'ELIMINATED', { playerId: p.id });
}

// 토너먼트를 종료 상태로 바꾸고 우승자를 이벤트로 남긴다
function endTournament(s: GameState, c: TransitionContext, events: GameEvent[]) {
  s.status = 'ended';
  s.hand!.actorId = null;
  s.hand!.phase = 'settlement';
  emit(s, c, events, 'TOURNAMENT_END', { winner: survivorsOf(s)[0].id });
}

// ─── 타입 ───

// 한 핸드의 버튼과 블라인드 좌석
type Positions = { buttonSeat: number; sbSeat: number; bbSeat: number };
// 한 핸드의 스몰·빅 블라인드 금액
type Blinds = { sb: number; bb: number };
