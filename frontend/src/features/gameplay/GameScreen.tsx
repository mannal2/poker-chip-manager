import { useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';
import {
  BettingDock,
  BlindsDialog,
  Dock,
  DockNotice,
  EndedUndoButton,
  HistoryDialog,
  MenuDialog,
  PayoutDialog,
  ResultActions,
  ResultSummary,
  ScreenHeader,
  ScreenTable,
  SelectionControls,
  SettlementDock,
  SetupDock,
  type OpenDialog,
  type ScreenSelection,
} from './components/GameScreenParts';
import { useBettingDraft } from './hooks/useBettingDraft';
import { useHandStartCue } from './hooks/useHandStartCue';
import { useSettlementSelection } from './hooks/useSettlementSelection';
import { undoLastAction, type BettingDraft, type Settlement } from './screenActions';
import type { GameState } from '../../game/types';
import type { GameScreenHandle, GameSession, SetupControls } from './session';

// 모드와 무관한 게임 화면으로, 헤더/테이블/하단 조작부/대화상자를 구성한다
/** Mode-independent game screen: header, table, dock and game dialogs. */
export function GameScreen(props: GameScreenValues & GameScreenEvents) {
  const { session, setup, dialog, selection, onDialog } = props;
  useCloseStaleBlindsDialog(session.state, dialog, onDialog);
  const handCue = useHandStartCue(session.state.hand?.number, session.boardReveal);
  const betting = useBettingDraft(
    session.state,
    session.legal,
    bettingScopeOf(session),
    session.notify,
  );
  const settlement = useGameSettlement(session);
  useSelectionResetHandle(props.ref, settlement, betting);
  const undo = () => undoLastAction(session, settlement, props.onUndoApplied);
  const close = () => onDialog('');

  return (
    <>
      <ScreenHeader
        session={session}
        notice={props.headerNotice}
        handCue={handCue}
        onDialog={onDialog}
      />
      <ScreenTable
        session={session}
        setup={setup}
        selection={selection}
        handCue={handCue}
        draftAmount={betting.draftAmount}
        settlement={settlement}
        onDialog={onDialog}
      />
      <Dock session={session} selecting={!!selection}>
        {selection ? (
          <SelectionControls selection={selection} busy={session.busy} />
        ) : (
          <>
            <DockNotice session={session} settlement={settlement} />
            <EndedUndoButton session={session} onUndo={undo} />
            <SettlementDock session={session} settlement={settlement} onUndo={undo} />
            <ResultSummary state={session.state} />
            <ResultActions session={session} />
            <BettingDock session={session} betting={betting} onUndo={undo} />
            <SetupDock session={session} setup={setup} />
          </>
        )}
      </Dock>
      {dialog === 'payout' && (
        <PayoutDialog state={session.state} settlement={settlement} onClose={close} />
      )}
      {dialog === 'menu' && <MenuDialog menu={props.menu} onClose={close} />}
      {dialog === 'history' && <HistoryDialog session={session} onClose={close} />}
      {dialog === 'blinds' && <BlindsDialog session={session} onClose={close} />}
    </>
  );
}

// ─── 화면 상태 훅 ───

// 열린 블라인드 폼을 다른 핸드나 단계에 재사용하지 않도록 화면 전환 전에 닫는다
function useCloseStaleBlindsDialog(state: GameState, dialog: string, onDialog: OpenDialog) {
  const blindScope = blindScopeOf(state);
  const previousBlindScope = useRef(blindScope);
  useLayoutEffect(() => {
    if (
      dialog === 'blinds' &&
      (state.status !== 'playing' || previousBlindScope.current !== blindScope)
    )
      onDialog('');
    previousBlindScope.current = blindScope;
  }, [blindScope, dialog, onDialog, state.status]);
}

// 세션 권한과 공유 선택을 정산 선택 훅에 연결한다
function useGameSettlement(session: GameSession) {
  return useSettlementSelection(
    session.state,
    settlementScopeOf(session),
    session.busy,
    session.notify,
    session.sharedSelection,
    session.capabilities.canSettle ? session.onSelectionChange : undefined,
  );
}

// 외부 취소가 확정되면 정산 선택과 베팅 초안을 함께 폐기하는 핸들을 내보낸다
function useSelectionResetHandle(
  ref: Ref<GameScreenHandle> | undefined,
  settlement: Settlement,
  betting: BettingDraft,
) {
  useImperativeHandle(ref, () => ({
    resetSelection: () => {
      settlement.resetWinners();
      betting.resetDraft();
    },
  }));
}

// ─── 상태 유지 범위 ───

// 베팅 초안이 유지되는 범위(토너먼트와 조작 세대)
function bettingScopeOf(session: GameSession) {
  return session.scope === undefined ? undefined : session.state.tournamentId + ':' + session.scope;
}

// 승자 선택이 유지되는 범위(토너먼트, 핸드, 조작 세대)
function settlementScopeOf(session: GameSession) {
  return session.state.tournamentId + '/' + session.state.hand?.id + '/' + session.scope;
}

// 블라인드 폼이 유효한 범위(토너먼트, 상태, 핸드, 단계)
function blindScopeOf(state: GameState) {
  return state.tournamentId + '/' + state.status + '/' + state.hand?.id + '/' + state.hand?.phase;
}

// ─── props 타입 ───

// 모드가 게임 화면에 넘기는 값
interface GameScreenValues {
  session: GameSession;
  setup: SetupControls;
  dialog: string;
  menu: ReactNode;
  headerNotice?: ReactNode;
  selection?: ScreenSelection;
  ref?: Ref<GameScreenHandle>;
}

// 게임 화면이 모드에 알리는 이벤트
interface GameScreenEvents {
  onDialog: OpenDialog;
  onUndoApplied?: () => void;
}
