import { validateSettings } from '../settings';
import { requireRule, type CommandHandler } from '../rule';
import { startHand } from '../round';
import { createTournament } from '../tournament';
import type { GameCommand, GameEvent, GameState, Player, TransitionContext } from '../types';

// 설정 명령별 핸들러 모음
export const setupHandlers: {
  START_TOURNAMENT: CommandHandler<'START_TOURNAMENT'>;
  SETUP_UPDATE: CommandHandler<'SETUP_UPDATE'>;
} = { START_TOURNAMENT: startTournament, SETUP_UPDATE: setupUpdate };

// ─── 핸들러 ───

// 설정을 확인하고 토너먼트를 시작해 첫 핸드를 연다
function startTournament(
  s: GameState,
  _cmd: StartTournamentCommand,
  c: TransitionContext,
  events: GameEvent[],
) {
  requireRule(s.status === 'setup');
  requireRule(validateSettings(s.settings).ok);
  requireRule(s.settings.button >= 0, 'DEALER_REQUIRED');
  s.status = 'playing';
  startHand(s, c, events);
}

// 새 설정으로 플레이어와 좌석 순서를 다시 구성한다
function setupUpdate(s: GameState, cmd: SetupUpdateCommand, c: TransitionContext) {
  requireRule(s.status === 'setup' && cmd.settings);
  const settings = requireValidSettings(cmd.settings);
  if (cmd.order) requireKnownOrder(cmd.order, s.players, settings.names.length);
  const creation = creationOrderOf(s);
  const fresh = createTournament(settings, { ...c, id: s.tournamentId });
  const players = playersWithIdsOf(fresh.players, s.players, cmd.order, c.id);
  requireUniqueIds(players);
  s.settings = fresh.settings;
  s.initialTotal = fresh.initialTotal;
  s.players = players;
  s.setupOrder = nextSetupOrderOf(creation, players);
}

// ─── 검증 ───

// 새 설정이 유효하면 정규화된 설정을 돌려주고, 아니면 거절한다
function requireValidSettings(input: GameState['settings']) {
  const v = validateSettings(input);
  requireRule(v.ok, 'INVALID_SETTINGS');
  return v.settings;
}

// 요청한 좌석 순서가 새 인원수와 같고 기존 플레이어 id만 담고 있는지 확인한다
function requireKnownOrder(order: string[], players: Player[], count: number) {
  requireRule(order.length === count && order.every((id) => players.some((p) => p.id === id)));
}

// 다시 구성한 플레이어 id가 서로 겹치지 않는지 확인한다
function requireUniqueIds(players: Player[]) {
  requireRule(new Set(players.map((p) => p.id)).size === players.length);
}

// ─── 계산 ───

// 지금까지의 생성 순서(없으면 현재 좌석 순서)
function creationOrderOf(s: GameState) {
  return s.setupOrder ?? s.players.map((p) => p.id);
}

// 새로 만든 플레이어에 id를 붙인다. 요청한 순서, 같은 자리의 기존 id, 새 id 순으로 고른다
function playersWithIdsOf(
  fresh: Player[],
  old: Player[],
  order: string[] | undefined,
  contextId: string,
) {
  return fresh.map((p, i) => ({ ...p, id: order?.[i] ?? old[i]?.id ?? `${contextId}:p${i}` }));
}

// 남은 플레이어는 기존 생성 순서를 지키고, 새로 생긴 플레이어는 뒤에 붙인 생성 순서
function nextSetupOrderOf(creation: string[], players: Player[]) {
  const ids = players.map((p) => p.id);
  return [
    ...creation.filter((id) => ids.includes(id)),
    ...ids.filter((id) => !creation.includes(id)),
  ];
}

// ─── 타입 ───

type StartTournamentCommand = GameCommand & { type: 'START_TOURNAMENT' };
type SetupUpdateCommand = GameCommand & { type: 'SETUP_UPDATE' };
