import type { BetAction } from './components/BetControls';
import type { useBettingDraft } from './hooks/useBettingDraft';
import type { useSettlementSelection } from './hooks/useSettlementSelection';
import { permits, requiredCapability, type GameCapabilities } from './model/capabilities';
import { messageFor } from './model/errorMessages';
import type { GameCommand } from '../../game/types';
import type { GameSession } from './session';

// 게임 화면의 입력을 권한·잠금 확인 후 세션 명령으로 실행하는 함수 모음

export type BettingDraft = ReturnType<typeof useBettingDraft>;
export type Settlement = ReturnType<typeof useSettlementSelection>;

const BUSY_MESSAGE = '처리 중입니다. 잠시만 기다려 주세요.';

// 필요한 권한에 맞는 모드별 거절 문구를 알린다
export function denyCapability(session: GameSession, need: keyof GameCapabilities) {
  session.notify(session.denied?.(need) ?? '조작 권한이 없습니다.');
}

// 권한을 확인한 뒤 세션으로 명령을 전달한다
/** Capability check shared by every command the screen issues itself. */
async function dispatchPermitted(session: GameSession, command: GameCommand) {
  if (!permits(session.capabilities, command.type)) {
    denyCapability(session, requiredCapability(command.type)!);
    return false;
  }
  return session.dispatch(command);
}

// 직전 행동 취소를 권한/상태 확인 후 실행한다
export function undoLastAction(
  session: GameSession,
  settlement: Settlement,
  onUndoApplied?: () => void,
) {
  const blocked = session.guard();
  if (blocked) return session.notify(blocked);
  if (!session.capabilities.canUndo) return denyCapability(session, 'canUndo');
  if (!session.state.undo) return session.notify('취소할 직전 행동이 없습니다.');
  void session.run(async () => {
    if (await dispatchPermitted(session, { type: 'UNDO' })) {
      settlement.resetWinners();
      onUndoApplied?.();
    }
  });
}

// 베팅 버튼 입력을 명령으로 만들어 실행한다
export function submitBet(
  session: GameSession,
  betting: BettingDraft,
  action: BetAction,
  amount = 0,
) {
  const blocked = session.guard();
  if (blocked) return session.notify(blocked);
  if (!session.capabilities.canAct) return denyCapability(session, 'canAct');
  const command = betting.prepareAction(action, amount);
  if (!command) return;
  void session.run(async () => {
    await dispatchPermitted(session, command);
  });
}

// 선택한 승자로 현재 핸드를 정산한다
export function settleHand(session: GameSession, settlement: Settlement) {
  if (session.busy) return session.notify(BUSY_MESSAGE);
  if (!session.capabilities.canSettle) return denyCapability(session, 'canSettle');
  const { preview, winners } = settlement;
  if (!preview?.ok)
    return session.notify(preview?.error ? messageFor(preview.error) : '승자를 선택하세요.');
  void session.run(async () => {
    await dispatchPermitted(session, { type: 'SETTLE_HAND', winners });
  });
}

// 다음 핸드 블라인드를 예약하고 성공하면 대화상자를 닫는다
export function scheduleBlinds(session: GameSession, sb: number, bb: number, onSaved: () => void) {
  if (session.busy) return session.notify(BUSY_MESSAGE);
  void session.run(async () => {
    if (await dispatchPermitted(session, { type: 'SCHEDULE_BLINDS', sb, bb })) onSaved();
  });
}
