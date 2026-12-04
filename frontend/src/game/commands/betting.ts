import { getLegalActions } from '../legal';
import { requireRule, type CommandHandler } from '../rule';
import { emit, pay } from '../ledger';
import { resolveRound } from '../round';
import { inPlay } from './flow';
import type {
  GameCommand,
  GameEvent,
  GameState,
  Hand,
  LegalActions,
  Player,
  TransitionContext,
} from '../types';

// 베팅 명령별 핸들러 모음
export const bettingHandlers: Record<BettingType, CommandHandler<BettingType>> = {
  CHECK: bet,
  CALL: bet,
  FOLD: bet,
  ALL_IN: bet,
  BET: bet,
  RAISE: bet,
};

// ─── 핸들러 ───

// 베팅 행동 하나를 검증하고 칩을 지불한 뒤 라운드를 진행한다
function bet(s: GameState, cmd: BettingCommand, c: TransitionContext, events: GameEvent[]) {
  const h = inPlay(s);
  requireRule(h.phase === 'betting');
  const legal = getLegalActions(s);
  const p = requireActor(legal, cmd.playerId);
  const amount = requireAmount(cmd, h, legal, p);
  applyAction(cmd.type, h, p, amount);
  pay(s, s.players.indexOf(p), amount);
  markActed(h, p);
  h.pending = nextPendingOf(s.players, h, p.id);
  emit(s, c, events, cmd.type, { playerId: p.id, additional: amount });
  resolveRound(s, s.players.indexOf(p), c, events);
}

// ─── 검증 ───

// 차례인 플레이어를 돌려준다. 차례가 없거나 요청한 플레이어가 차례가 아니면 거절한다
function requireActor(legal: LegalActions, playerId: string | undefined) {
  const p = legal.actor;
  requireRule(p && (!playerId || playerId === p.id));
  return p;
}

// 행동 종류별로 허용 여부를 확인하고 이번에 낼 추가 금액을 돌려준다
function requireAmount(cmd: BettingCommand, h: Hand, legal: LegalActions, p: Player) {
  if (cmd.type === 'CHECK') {
    requireRule(legal.canCheck);
    return 0;
  }
  if (cmd.type === 'CALL') {
    requireRule(legal.canCall);
    return legal.callAdditional;
  }
  if (cmd.type === 'FOLD') return 0;
  return requireWagerAmount(cmd, h, legal, p);
}

// 베팅·레이즈·올인 금액이 칩 단위와 남은 칩 안에 있고, 콜 이하이거나 최소 레이즈를 넘는지 확인한다
function requireWagerAmount(cmd: BettingCommand, h: Hand, legal: LegalActions, p: Player) {
  requireRule(wagerAllowed(cmd.type, h.W));
  const amount = wagerAmountOf(cmd, p);
  requireRule(validChipAmount(amount, p.stack), 'INVALID_AMOUNT');
  const target = p.B + amount;
  if (target <= h.W) {
    requireRule(amount === p.stack && amount <= legal.callAdditional);
  } else {
    requireRule(legal.canRaise, 'RAISE_CLOSED');
    requireRule(amount === p.stack || target >= h.W + h.R, 'MIN_RAISE');
  }
  return amount;
}

// ─── 계산 ───

// 올인은 언제나, 베팅은 아무도 걸지 않았을 때만, 레이즈는 누군가 걸었을 때만 허용한다
function wagerAllowed(type: BettingType, currentBet: number) {
  return (
    type === 'ALL_IN' ||
    (type === 'BET' && currentBet === 0) ||
    (type === 'RAISE' && currentBet > 0)
  );
}

// 올인이면 남은 칩 전부, 아니면 요청한 추가 금액. 저장소에서 다시 읽은 요청에는 금액이 없을 수 있어 NaN으로 두고 금액 검사에서 거절한다
function wagerAmountOf(cmd: BettingCommand, p: Player) {
  if (cmd.type === 'ALL_IN') return p.stack;
  return 'additional' in cmd ? cmd.additional : NaN;
}

// 5칩 단위의 양의 정수이고 남은 칩을 넘지 않는지 판단한다
function validChipAmount(amount: number, stack: number) {
  return Number.isSafeInteger(amount) && amount > 0 && amount % 5 === 0 && amount <= stack;
}

// 베팅 계열 행동인지 판단한다
function isWager(type: BettingType) {
  return type === 'ALL_IN' || type === 'BET' || type === 'RAISE';
}

// 행동한 플레이어를 빼고, 아직 현재 베팅액에 못 미친 채 행동할 수 있는 플레이어를 좌석 순서대로 뒤에 붙인 대기 목록
function nextPendingOf(players: Player[], h: Hand, actorId: string) {
  const pending = h.pending.filter((id) => id !== actorId);
  for (const other of players)
    if (owesAction(other, h.W) && !pending.includes(other.id)) pending.push(other.id);
  return pending;
}

// 탈락·폴드하지 않았고 칩이 남았는데 현재 베팅액에 못 미친 플레이어인지 판단한다
function owesAction(player: Player, currentBet: number) {
  return !player.eliminated && !player.folded && player.stack > 0 && player.B < currentBet;
}

// ─── 상태 변경 ───

// 폴드면 카드를 접고, 베팅 계열이면 현재 베팅액과 최소 레이즈 폭을 올린다
function applyAction(type: BettingType, h: Hand, p: Player, amount: number) {
  if (type === 'FOLD') p.folded = true;
  else if (isWager(type)) raiseTo(h, p.B + amount);
}

// 목표 금액이 현재 베팅액보다 크면 현재 베팅액으로 삼고, 올린 폭이 최소 레이즈 이상이면 최소 레이즈 폭을 바꾼다
function raiseTo(h: Hand, target: number) {
  if (target <= h.W) return;
  const increase = target - h.W;
  if (increase >= h.R) h.R = increase;
  h.W = target;
}

// 플레이어가 행동한 시점의 베팅액과, 다시 레이즈할 수 있게 되는 베팅액을 기록한다
function markActed(h: Hand, p: Player) {
  p.actedAt = h.W;
  p.reopenAt = h.W + h.R;
}

// ─── 타입 ───

// 베팅 계열 명령 종류
type BettingType = 'CHECK' | 'CALL' | 'FOLD' | 'ALL_IN' | 'BET' | 'RAISE';
type BettingCommand = GameCommand & { type: BettingType };
