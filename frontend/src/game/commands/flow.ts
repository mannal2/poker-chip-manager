import { validChips } from '../settings';
import type { GameCommand, GameEvent, GameState, Hand, TransitionContext } from '../types';
import { requireRule, type CommandHandler } from '../rule';
import { emit } from '../ledger';
import { settle } from '../round';

// 핸드 흐름 명령별 핸들러 모음
export const flowHandlers: {
  UNDO: CommandHandler<'UNDO'>;
  SCHEDULE_BLINDS: CommandHandler<'SCHEDULE_BLINDS'>;
  SETTLE_HAND: CommandHandler<'SETTLE_HAND'>;
  ABORT: CommandHandler<'ABORT'>;
} = {
  UNDO: undo,
  SCHEDULE_BLINDS: scheduleBlinds,
  SETTLE_HAND: settleHand,
  ABORT: abort,
};

// ─── 핸들러 ───

// 저장된 스냅샷으로 상태를 되돌리고 되돌림 이벤트를 남긴다
function undo(s: GameState, _cmd: FlowCommand<'UNDO'>, c: TransitionContext, events: GameEvent[]) {
  inPlay(s, true);
  requireRule(s.undo, 'UNDO_LOCKED');
  const { eventIds, ...snapshot } = s.undo;
  restoreSnapshot(s, snapshot, keptPendingBlindsOf(s, snapshot));
  emit(s, c, events, 'UNDO', eventIds ? { eventIds } : {});
}

// 다음 핸드부터 적용할 블라인드를 예약한다
function scheduleBlinds(
  s: GameState,
  cmd: FlowCommand<'SCHEDULE_BLINDS'>,
  c: TransitionContext,
  events: GameEvent[],
) {
  inPlay(s);
  requireRule(validBlinds(cmd.sb, cmd.bb), 'INVALID_BLINDS');
  const blinds = reserveBlinds(s, cmd.sb, cmd.bb);
  emit(s, c, events, 'BLINDS_SCHEDULED', blinds);
}

// 승자 선택대로 팟을 정산한다
function settleHand(
  s: GameState,
  cmd: FlowCommand<'SETTLE_HAND'>,
  c: TransitionContext,
  events: GameEvent[],
) {
  const h = inPlay(s);
  requireRule(h.phase === 'settlement' && cmd.winners);
  settle(s, cmd.winners, c, events);
}

// 토너먼트를 중단 상태로 바꾼다
function abort(
  s: GameState,
  _cmd: FlowCommand<'ABORT'>,
  c: TransitionContext,
  events: GameEvent[],
) {
  const h = inPlay(s);
  abortTournament(s, h);
  emit(s, c, events, 'ABORT', {});
}

// ─── 검증 ───

// 토너먼트가 진행 중인지 확인하고 현재 핸드를 반환한다. 핸드 안의 명령은 진행 중일 때만 받고, 되돌리기만 allowEnded로 종료 직후에도 허용한다
export function inPlay(s: GameState, allowEnded = false) {
  requireRule(s.status === 'playing' || (allowEnded && s.status === 'ended'));
  return s.hand!;
}

// ─── 계산 ───

// 되돌린 뒤 남길 블라인드 예약. 같은 핸드 안에서 되돌리면 지금 예약을 유지하고, 핸드를 넘어 되돌리면 스냅샷의 예약을 쓴다
function keptPendingBlindsOf(s: GameState, snapshot: UndoSnapshot) {
  return s.hand?.id === snapshot.hand?.id ? s.pendingBlinds : snapshot.pendingBlinds;
}

// 두 블라인드가 유효한 칩 금액이고 SB가 BB보다 작은지 판단한다
function validBlinds(sb: number, bb: number) {
  return validChips(sb) && validChips(bb) && sb < bb;
}

// ─── 상태 변경 ───

// 스냅샷으로 상태를 덮어쓰되 상태 버전은 유지하고, 블라인드 예약을 정한 뒤 되돌리기 기록을 비운다
function restoreSnapshot(
  s: GameState,
  snapshot: UndoSnapshot,
  pendingBlinds: GameState['pendingBlinds'],
) {
  const version = s.version;
  Object.assign(s, snapshot);
  s.version = version;
  s.pendingBlinds = pendingBlinds;
  s.undo = null;
}

// 블라인드를 예약하고 예약한 값을 돌려준다. 되돌리기 스냅샷에도 같은 예약을 복사해 되돌려도 예약이 사라지지 않게 한다
function reserveBlinds(s: GameState, sb: number, bb: number) {
  const blinds = { sb, bb };
  s.pendingBlinds = blinds;
  if (s.undo) s.undo.pendingBlinds = structuredClone(blinds);
  return blinds;
}

// 토너먼트를 중단 상태로 바꾸고 차례와 되돌리기 기록을 지운다
function abortTournament(s: GameState, h: Hand) {
  s.status = 'aborted';
  h.actorId = null;
  s.undo = null;
}

// ─── 타입 ───

type FlowCommand<K extends GameCommand['type']> = GameCommand & { type: K };
// 되돌리기 기록에서 이벤트 id 목록을 뺀 상태 스냅샷
type UndoSnapshot = Omit<NonNullable<GameState['undo']>, 'eventIds'>;
