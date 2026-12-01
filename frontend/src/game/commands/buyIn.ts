import { normalizeName } from '../settings';
import type {
  BuyInPlacement,
  GameCommand,
  GameEvent,
  GameState,
  Player,
  TransitionContext,
} from '../types';
import { requireRule, type CommandHandler } from '../rule';
import { emit } from '../ledger';

// 바이인 명령별 핸들러 모음
export const buyInHandlers: {
  BUY_IN: CommandHandler<'BUY_IN'>;
  CANCEL_BUY_IN: CommandHandler<'CANCEL_BUY_IN'>;
} = { BUY_IN: buyIn, CANCEL_BUY_IN: cancelBuyIn };

// 한 테이블에 앉을 수 있는 최대 좌석 수
const MAX_SEATS = 10;

// ─── 핸들러 ───

// 바이인 명령을 검증해 새 플레이어를 자리에 앉히고 칩 합계를 늘린다
function buyIn(s: GameState, cmd: BuyInCommand, c: TransitionContext, events: GameEvent[]) {
  requireRule(s.status === 'playing');
  const name = cmd.reentryOf ? requireReentryName(s, cmd.reentryOf) : requireNewcomerName(cmd);
  requireUniqueActiveName(s, name);
  const index = requireSeatIndex(s, cmd.placement);
  const player = newPlayerOf(s, name, nextEntryOf(s, name, cmd.reentryOf));
  seatPlayer(s, cmd.placement, index, player);
  adjustInitialTotal(s, 1);
  s.undo = null;
  emit(s, c, events, 'BUY_IN', buyInDetailsOf(cmd, player));
}

// 첫 카드 전의 바이인을 취소해 원래 자리 상태로 되돌린다
function cancelBuyIn(
  s: GameState,
  cmd: CancelBuyInCommand,
  c: TransitionContext,
  events: GameEvent[],
) {
  requireRule(s.status === 'playing');
  const index = requireJoiningIndex(s, cmd.playerId);
  const joining = s.players[index];
  releaseSeat(s, index);
  reserveCancelledId(s, joining);
  adjustInitialTotal(s, -1);
  s.undo = null;
  emit(s, c, events, 'BUY_IN_CANCEL', { playerId: cmd.playerId });
}

// ─── 검증 ───

// 재입장 대상의 이름을 돌려준다. 대상은 아직 앉아 있는 탈락자이거나 새 참가자에게 자리를 내준 이전 플레이어다
function requireReentryName(s: GameState, playerId: string) {
  const seated = s.players.find((p) => p.id === playerId);
  if (seated) {
    requireRule(seated.eliminated);
    return seated.name;
  }
  const former = formerPlayersOf(s).find((p) => p.id === playerId && p.reason === 'replaced');
  requireRule(former);
  return former.name;
}

// 새 참가자의 이름을 정규화해 돌려주고, 쓸 수 없는 이름이면 거절한다
function requireNewcomerName(cmd: BuyInCommand) {
  const normalized = typeof cmd.name === 'string' ? normalizeName(cmd.name) : null;
  requireRule(normalized !== null, 'INVALID_NAMES');
  return normalized;
}

// 탈락하지 않은 플레이어와 이름이 겹치면 거절한다
function requireUniqueActiveName(s: GameState, name: string) {
  requireRule(!s.players.some((p) => !p.eliminated && sameName(p.name, name)), 'INVALID_NAMES');
}

// 새 플레이어가 앉을 좌석 순서를 돌려준다. 끼워 앉을 자리가 없거나 바꿔 앉을 자리가 비어 있지 않으면 거절한다
function requireSeatIndex(s: GameState, placement: BuyInPlacement) {
  if (placement?.kind === 'between') {
    const after = s.players.findIndex((p) => p.id === placement.after);
    requireRule(s.players.length < MAX_SEATS && after >= 0, 'INVALID_SEATS');
    return after + 1;
  }
  requireRule(placement?.kind === 'replace', 'INVALID_SEATS');
  const index = s.players.findIndex((p) => p.id === placement.playerId);
  requireRule(
    index >= 0 && s.players[index].eliminated && !s.players[index].joining,
    'INVALID_SEATS',
  );
  return index;
}

// 취소할 바이인 플레이어의 좌석 순서를 돌려주고, 합류 대기 중이 아니면 거절한다
function requireJoiningIndex(s: GameState, playerId: string) {
  const index = s.players.findIndex((p) => p.id === playerId);
  requireRule(index >= 0 && s.players[index].joining);
  return index;
}

// ─── 계산 ───

// 지금 플레이어와 이전 플레이어의 p<숫자> 중 최댓값에 1을 더한 새 id를 돌려준다
export function nextPlayerId(s: GameState): string {
  const ids = [...s.players, ...formerPlayersOf(s)].map((p) => /^p(\d+)$/.exec(p.id)?.[1]);
  return `p${Math.max(-1, ...ids.map((n) => (n === undefined ? -1 : Number(n)))) + 1}`;
}

// 몇 번째 참가인지 계산한다. 재입장이면 같은 이름으로 기록된 가장 큰 참가 번호 다음이며, 취소된 바이인은 세지 않는다
function nextEntryOf(s: GameState, name: string, reentryOf: string | undefined) {
  if (!reentryOf) return 1;
  const counted = [...s.players, ...formerPlayersOf(s).filter((p) => p.reason !== 'cancelled')];
  return 1 + Math.max(...counted.filter((p) => sameName(p.name, name)).map((p) => p.entry ?? 1));
}

// 다음 핸드부터 합류할 새 플레이어를 시작 칩으로 만든다
function newPlayerOf(s: GameState, name: string, entry: number): Player {
  return {
    id: nextPlayerId(s),
    name,
    stack: s.settings.initial,
    eliminated: false,
    folded: true,
    B: 0,
    H: 0,
    actedAt: null,
    reopenAt: 0,
    entry,
    joining: 'next-hand',
  };
}

// 바이인 이벤트에 남길 내용. 재입장과 자리 바꿈은 해당할 때만 넣는다
function buyInDetailsOf(cmd: BuyInCommand, player: Player) {
  return {
    playerId: player.id,
    entry: player.entry,
    ...(cmd.reentryOf ? { reentryOf: cmd.reentryOf } : {}),
    ...(player.replaced ? { replaced: player.replaced.id } : {}),
  };
}

// 자리를 떠난 플레이어를 이전 플레이어 기록 한 건으로 만든다
function formerRecordOf(player: Player, reason: FormerPlayer['reason']): FormerPlayer {
  return { id: player.id, name: player.name, entry: player.entry ?? 1, reason };
}

// 이전 플레이어 기록 목록(없으면 빈 목록)
function formerPlayersOf(s: GameState) {
  return s.formerPlayers ?? [];
}

// 대소문자를 무시하고 두 이름이 같은지 판단한다
function sameName(a: string, b: string) {
  return a.toLowerCase() === b.toLowerCase();
}

// ─── 상태 변경 ───

// 배치 방식에 맞춰 새 플레이어를 끼워 앉히거나 탈락자 자리에 앉힌다
function seatPlayer(s: GameState, placement: BuyInPlacement, index: number, player: Player) {
  if (placement.kind === 'between') insertPlayer(s, index, player);
  else replacePlayer(s, index, player);
}

// 새 플레이어를 좌석 사이에 끼워 넣고 뒤쪽 핸드 좌석 번호를 민다
function insertPlayer(s: GameState, index: number, player: Player) {
  s.players.splice(index, 0, player);
  shiftSeats(s, index, 1);
}

// 탈락자 자리에 새 플레이어를 앉히고, 원래 플레이어를 이전 플레이어로 기록한다
function replacePlayer(s: GameState, index: number, player: Player) {
  const [old] = s.players.splice(index, 1, player);
  player.replaced = old;
  s.formerPlayers = [...formerPlayersOf(s), formerRecordOf(old, 'replaced')];
}

// 취소한 바이인의 자리를 원래 플레이어에게 돌려주거나, 끼워 앉은 자리를 없앤다
function releaseSeat(s: GameState, index: number) {
  const { replaced } = s.players[index];
  if (replaced) s.players[index] = replaced;
  else {
    s.players.splice(index, 1);
    shiftSeats(s, index + 1, -1);
  }
}

// 취소한 id를 기록해 이후 바이인이 이벤트 기록의 id를 다시 쓰지 않게 하고, 자리를 돌려받은 플레이어는 이전 플레이어 기록에서 뺀다
function reserveCancelledId(s: GameState, joining: Player) {
  const former = formerPlayersOf(s).filter((p) => p.id !== joining.replaced?.id);
  s.formerPlayers = [...former, formerRecordOf(joining, 'cancelled')];
}

// 바이인 한 건만큼 토너먼트 시작 칩 합계를 늘리거나 줄인다
function adjustInitialTotal(s: GameState, by: 1 | -1) {
  s.initialTotal += by * s.settings.initial;
}

// 기준 좌석 이상을 가리키는 핸드 좌석 번호를 by만큼 옮긴다
function shiftSeats(s: GameState, from: number, by: 1 | -1) {
  const h = s.hand;
  if (!h) return;
  for (const key of ['buttonSeat', 'sbSeat', 'bbSeat'] as const) if (h[key] >= from) h[key] += by;
}

// ─── 타입 ───

type BuyInCommand = GameCommand & { type: 'BUY_IN' };
type CancelBuyInCommand = GameCommand & { type: 'CANCEL_BUY_IN' };
type FormerPlayer = NonNullable<GameState['formerPlayers']>[number];
