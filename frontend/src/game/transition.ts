import type {
  GameCommand,
  GameEvent,
  GameState,
  TransitionContext,
  TransitionResult,
} from './types';
import { assertInvariants } from './invariants';
import { Invalid, requireRule, type CommandHandler } from './rule';
import { setupHandlers } from './commands/setup';
import { bettingHandlers } from './commands/betting';
import { flowHandlers } from './commands/flow';
import { buyInHandlers } from './commands/buyIn';

// 명령을 상태 복사본에 적용해 새 상태와 이벤트(또는 거절 코드)를 돌려준다
export function transition(
  input: GameState,
  cmd: GameCommand,
  c: TransitionContext,
): TransitionResult {
  const s = structuredClone(input);
  const events: GameEvent[] = [];
  try {
    runCommand(s, cmd, c, events);
    if (undoable.includes(cmd.type)) s.undo = undoSnapshotOf(input, events);
    s.version = input.version + 1;
    assertInvariants(s);
    return { ok: true, state: s, events };
  } catch (e) {
    return rejectionOf(e);
  }
}

// 규칙 모듈 밖에서 함께 쓰는 함수를 이 입구로 다시 내보낸다
export { createTournament } from './tournament';
export { getLegalActions } from './legal';
export { returnUncalled } from './ledger';

// 명령 종류마다 핸들러가 있어야 하며, 핸들러 없이 명령을 추가하면 컴파일이 실패한다
const handlers: { [K in GameCommand['type']]: CommandHandler<K> } = {
  ...setupHandlers,
  ...bettingHandlers,
  ...flowHandlers,
  ...buyInHandlers,
};

// 한 번 되돌릴 수 있는 플레이어 행동과 정산 명령
const undoable = ['CHECK', 'CALL', 'BET', 'RAISE', 'FOLD', 'ALL_IN', 'SETTLE_HAND'];

// ─── 단계 ───

// 명령 종류에 맞는 핸들러를 찾아 실행한다. 저장되거나 원격에서 온 요청이 'toString' 같은 프로토타입 키를 보낼 수 있어 자기 키만 받는다
function runCommand(s: GameState, cmd: GameCommand, c: TransitionContext, events: GameEvent[]) {
  requireRule(Object.hasOwn(handlers, cmd.type));
  const handler = handlers[cmd.type] as CommandHandler<GameCommand['type']>;
  handler(s, cmd, c, events);
}

// 명령 적용 전 상태와 이번 명령의 이벤트 id로 되돌리기 기록을 만든다. 이전 되돌리기 기록은 담지 않는다
function undoSnapshotOf(input: GameState, events: GameEvent[]): GameState['undo'] {
  const { undo: ignored, ...snapshot } = structuredClone(input);
  void ignored;
  return { ...snapshot, eventIds: events.map((event) => event.id) };
}

// 규칙 위반이면 거절 결과로 바꾸고, 그 밖의 오류는 그대로 던진다
function rejectionOf(e: unknown): TransitionResult {
  if (e instanceof Invalid) return { ok: false, errorCode: e.message };
  throw e;
}
