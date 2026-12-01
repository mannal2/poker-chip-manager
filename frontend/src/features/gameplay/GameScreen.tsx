import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type MouseEvent,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
} from 'react';
import { Dialog } from '../../shared/ui/Dialog';
import { BetControls, type BetAction } from './components/BetControls';
import { BlindSettings } from './components/BlindSettings';
import { GameHeader } from './components/GameHeader';
import { GameHistoryPanel } from './components/GameHistoryPanel';
import { PayoutPreview } from './components/PayoutPreview';
import { SettlementPanel } from './components/SettlementPanel';
import { SetupPanel } from './components/SetupPanel';
import { Table, type CardSelection, type TableSetup } from './components/Table';
import { useBettingDraft } from './hooks/useBettingDraft';
import { useHandStartCue } from './hooks/useHandStartCue';
import { useSettlementSelection } from './hooks/useSettlementSelection';
import { permits, requiredCapability, type GameCapabilities } from './model/capabilities';
import { messageFor } from './model/errorMessages';
import { buildTableView } from './model/tableView';
import type { GameCommand, GameState } from '../../game/types';
import type { GameDialog, GameScreenHandle, GameSession, SetupControls } from './session';

// 온라인 관리 작업 중 하단 조작부를 대신하는 카드 선택 상태
type ScreenSelection = CardSelection & { label: string; onCancel: () => void };
// 대화상자를 열고 닫는 콜백
type OpenDialog = (dialog: GameDialog | '') => void;
type BettingDraft = ReturnType<typeof useBettingDraft>;
type Settlement = ReturnType<typeof useSettlementSelection>;
type HandCue = ReturnType<typeof useHandStartCue>;

const BUSY_MESSAGE = '처리 중입니다. 잠시만 기다려 주세요.';

// 모드와 무관한 게임 화면으로, 헤더/테이블/하단 조작부/대화상자를 구성한다
/** Mode-independent game screen: header, table, dock and game dialogs. */
export function GameScreen({
  session,
  setup,
  dialog,
  onDialog,
  menu,
  headerNotice,
  selection,
  onUndoApplied,
  ref,
}: {
  session: GameSession;
  setup: SetupControls;
  dialog: string;
  onDialog: OpenDialog;
  menu: ReactNode;
  headerNotice?: ReactNode;
  selection?: ScreenSelection;
  onUndoApplied?: () => void;
  ref?: Ref<GameScreenHandle>;
}) {
  useCloseStaleBlindsDialog(session.state, dialog, onDialog);
  const handCue = useHandStartCue(session.state.hand?.number, session.boardReveal);
  const betting = useBettingDraft(
    session.state,
    session.legal,
    bettingScopeOf(session),
    session.notify,
  );
  const settlement = useGameSettlement(session);
  useSelectionResetHandle(ref, settlement, betting);
  const undo = () => undoLastAction(session, settlement, onUndoApplied);
  const close = () => onDialog('');

  return (
    <>
      <ScreenHeader session={session} notice={headerNotice} handCue={handCue} onDialog={onDialog} />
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
      {dialog === 'menu' && <MenuDialog menu={menu} onClose={close} />}
      {dialog === 'history' && <HistoryDialog session={session} onClose={close} />}
      {dialog === 'blinds' && <BlindsDialog session={session} onClose={close} />}
    </>
  );
}

// ─── 화면 조각 ───

// 세션 상태로 핸드 번호와 블라인드를 보여 주는 상단 헤더
function ScreenHeader({
  session,
  notice,
  handCue,
  onDialog,
}: {
  session: GameSession;
  notice?: ReactNode;
  handCue: HandCue;
  onDialog: OpenDialog;
}) {
  const s = session.state;
  return (
    <GameHeader
      notice={notice}
      handNumber={s.hand?.number ?? 1}
      handCue={handCue}
      sb={s.hand?.sb ?? s.settings.sb}
      bb={s.hand?.bb ?? s.settings.bb}
      pendingBlinds={s.status === 'playing' ? s.pendingBlinds : null}
      canEditBlinds={s.status === 'playing' && !session.busy && session.capabilities.canEditBlinds}
      onHistory={() => onDialog('history')}
      onBlinds={() => onDialog('blinds')}
      onMenu={() => onDialog('menu')}
    />
  );
}

// 좌석, 팟, 승자 선택을 세션 상태에 맞춰 그리는 테이블
function ScreenTable({
  session,
  setup,
  selection,
  handCue,
  draftAmount,
  settlement,
  onDialog,
}: {
  session: GameSession;
  setup: SetupControls;
  selection?: ScreenSelection;
  handCue: HandCue;
  draftAmount: BettingDraft['draftAmount'];
  settlement: Settlement;
  onDialog: OpenDialog;
}) {
  const s = session.state;
  const { pots, potIndex, winners, currentPot, navigation, selectWinner } = settlement;
  return (
    <Table
      selection={selection}
      {...buildTableView(s, {
        draftAmount,
        pots,
        potIndex,
        winners,
        disconnectedIds: session.disconnectedIds,
        hostPlayerId: session.hostPlayerId,
      })}
      viewSeat={session.viewSeat}
      boardReveal={session.boardReveal}
      handCue={handCue}
      onSelect={currentPot && session.capabilities.canSettle ? selectWinner : undefined}
      onPot={() => {
        if (currentPot && !selection) onDialog('payout');
      }}
      navigation={selection ? undefined : navigation}
      busy={session.busy}
      setup={s.status === 'setup' ? tableSetupOf(session, setup) : undefined}
    />
  );
}

// 하단 조작부 영역으로, 설정 권한이 없는 버튼 입력을 가로챈다
function Dock({
  session,
  selecting,
  children,
}: {
  session: GameSession;
  selecting: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className="dock"
      onClickCapture={(event) => blockSetupClick(event, session, selecting)}
    >
      {children}
    </section>
  );
}

// 관리 대상 카드를 고르는 동안 안내 문구와 취소 버튼을 보여 준다
function SelectionControls({ selection, busy }: { selection: ScreenSelection; busy: boolean }) {
  return (
    <div className="participant-selection-controls">
      <p role="status">{selection.label}</p>
      <button disabled={busy} onClick={selection.onCancel}>
        취소
      </button>
    </div>
  );
}

// 정산 중이 아닐 때 하단 조작부 위에 모드 안내 문구를 보여 준다
function DockNotice({ session, settlement }: { session: GameSession; settlement: Settlement }) {
  if (!session.dockNotice || settlement.currentPot) return null;
  return (
    <div className="dock-notice" role="status">
      {session.dockNotice}
    </div>
  );
}

// 토너먼트가 끝난 뒤 마지막 정산을 되돌리는 버튼
function EndedUndoButton({ session, onUndo }: { session: GameSession; onUndo: () => void }) {
  if (session.state.status !== 'ended') return null;
  const unavailable = !session.state.undo || !session.capabilities.canUndo;
  return (
    <button
      aria-disabled={session.busy || unavailable}
      data-unavailable={unavailable}
      onClick={onUndo}
    >
      취소
    </button>
  );
}

// 정산할 팟이 있을 때 승자 확정 조작부를 보여 준다
function SettlementDock({
  session,
  settlement,
  onUndo,
}: {
  session: GameSession;
  settlement: Settlement;
  onUndo: () => void;
}) {
  const { currentPot, winners } = settlement;
  if (!currentPot) return null;
  return (
    <SettlementPanel
      label={session.dockNotice ?? undefined}
      count={winners[currentPot.id].length}
      canUndo={!!session.state.undo && session.capabilities.canUndo}
      onUndo={onUndo}
      busy={session.busy || !session.capabilities.canSettle}
      onWin={() => settleHand(session, settlement)}
    />
  );
}

// 종료나 중단된 토너먼트의 결과 한 줄 요약
function ResultSummary({ state }: { state: GameState }) {
  if (state.status === 'ended')
    return (
      <div className="summary">
        토너먼트 종료 · {state.players.find((p) => !p.eliminated)?.name} 우승
      </div>
    );
  if (state.status === 'aborted')
    return (
      <div className="summary">
        토너먼트 중단 · 미정산 팟 {state.pot.toLocaleString('ko-KR')} 보존
      </div>
    );
  return null;
}

// 결과 화면에서 모드가 넣어 준 조작을 보여 준다
function ResultActions({ session }: { session: GameSession }) {
  const { status } = session.state;
  if (status !== 'ended' && status !== 'aborted') return null;
  return <>{session.resultActions}</>;
}

// 베팅 단계에서 베팅 버튼과 금액 입력을 보여 준다
function BettingDock({
  session,
  betting,
  onUndo,
}: {
  session: GameSession;
  betting: BettingDraft;
  onUndo: () => void;
}) {
  const s = session.state;
  if (s.status !== 'playing' || s.hand?.phase !== 'betting') return null;
  return (
    <BetControls
      call={session.legal?.callAdditional}
      canUndo={!!s.undo && session.capabilities.canUndo}
      busy={session.busy}
      canBet={session.capabilities.canAct}
      draftAmount={betting.draftAmount}
      maxAdditional={session.legal?.maxAdditional}
      submitAllowed={betting.submitAllowed}
      onAction={(action, amount) => submitBet(session, betting, action, amount)}
      onUndo={onUndo}
    />
  );
}

// 준비 단계에서 시작 칩·블라인드 설정과 시작 버튼을 보여 준다
function SetupDock({ session, setup }: { session: GameSession; setup: SetupControls }) {
  if (session.state.status !== 'setup') return null;
  return (
    <SetupPanel
      key={setupPanelKey(session)}
      settings={session.state.settings}
      validate={setup.validateSettings}
      busy={session.busy || !session.capabilities.canEditSetup}
      onSave={setup.saveSettings}
      onStart={setup.start}
    />
  );
}

// 선택한 승자에게 지급될 칩을 미리 보여 주는 대화상자
function PayoutDialog({
  state,
  settlement,
  onClose,
}: {
  state: GameState;
  settlement: Settlement;
  onClose: () => void;
}) {
  return (
    <Dialog title="지급 미리보기" onClose={onClose}>
      <PayoutPreview
        state={state}
        pots={settlement.pots}
        winners={settlement.winners}
        preview={settlement.preview}
      />
    </Dialog>
  );
}

// 모드가 넣어 준 관리 메뉴를 띄우는 대화상자
function MenuDialog({ menu, onClose }: { menu: ReactNode; onClose: () => void }) {
  return (
    <Dialog dismissOutside title="관리 메뉴" onClose={onClose}>
      {menu}
    </Dialog>
  );
}

// 현재 토너먼트 기록을 보여 주는 대화상자
function HistoryDialog({ session, onClose }: { session: GameSession; onClose: () => void }) {
  return (
    <Dialog
      dismissOutside
      showTitle={false}
      scrollable
      title="현재 토너먼트 기록"
      onClose={onClose}
    >
      <GameHistoryPanel loadEvents={session.loadEvents} state={session.state} />
    </Dialog>
  );
}

// 진행 중인 토너먼트의 다음 핸드 블라인드를 예약하는 대화상자
function BlindsDialog({ session, onClose }: { session: GameSession; onClose: () => void }) {
  const s = session.state;
  const initialBlinds = s.pendingBlinds ?? s.hand;
  if (s.status !== 'playing' || !initialBlinds) return null;
  return (
    <Dialog dismissOutside title="다음 핸드 블라인드" onClose={onClose}>
      <div onSubmitCapture={(event) => blockBlindsSubmit(event, session)}>
        <BlindSettings
          key={s.tournamentId + ':' + session.scope}
          initialSB={initialBlinds.sb}
          initialBB={initialBlinds.bb}
          busy={session.busy || !session.capabilities.canEditBlinds}
          onSave={(sb, bb) => scheduleBlinds(session, sb, bb, onClose)}
        />
      </div>
    </Dialog>
  );
}

// ─── 훅 ───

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

// ─── 명령 실행 ───

// 필요한 권한에 맞는 모드별 거절 문구를 알린다
function denyCapability(session: GameSession, need: keyof GameCapabilities) {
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
function undoLastAction(session: GameSession, settlement: Settlement, onUndoApplied?: () => void) {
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
function submitBet(session: GameSession, betting: BettingDraft, action: BetAction, amount = 0) {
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
function settleHand(session: GameSession, settlement: Settlement) {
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
function scheduleBlinds(session: GameSession, sb: number, bb: number, onSaved: () => void) {
  if (session.busy) return session.notify(BUSY_MESSAGE);
  void session.run(async () => {
    if (await dispatchPermitted(session, { type: 'SCHEDULE_BLINDS', sb, bb })) onSaved();
  });
}

// ─── 입력 차단 ───

// 전체 설정 권한이 없는 시작 버튼 입력을 차단하고 이유를 알린다
function blockSetupClick(event: MouseEvent, session: GameSession, selecting: boolean) {
  if (
    !selecting &&
    session.state.status === 'setup' &&
    !session.capabilities.canEditSetup &&
    (event.target as HTMLElement).closest('button')
  ) {
    event.stopPropagation();
    event.preventDefault();
    denyCapability(session, 'canEditSetup');
  }
}

// 예약 폼의 자체 잠금 처리 전에 권한 거절 이유를 알린다
function blockBlindsSubmit(event: SyntheticEvent, session: GameSession) {
  if (!session.capabilities.canEditBlinds) {
    event.preventDefault();
    event.stopPropagation();
    denyCapability(session, 'canEditBlinds');
  }
}

// ─── 값 계산 ───

// 준비 단계 테이블에 넘길 이름·인원·좌석 편집 조작을 권한에 맞춰 고른다
function tableSetupOf(session: GameSession, setup: SetupControls): TableSetup {
  const can = session.capabilities;
  const { changeCount } = setup;
  return {
    drag: can.canEditSetup ? setup.drag : undefined,
    editScope: setup.scope,
    onNameEditing: setup.onNameEditing,
    onRename: session.canRename || can.canEditSetup ? setup.rename : undefined,
    canRename: session.canRename,
    onAdd: can.canEditSetup && changeCount ? () => changeCount(true) : undefined,
    onRemove: can.canEditSetup && changeCount ? () => changeCount(false) : undefined,
    onRotate: setup.rotate,
  };
}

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

// 설정 값이 바뀌면 준비 패널 입력을 새로 시작하도록 만드는 key
function setupPanelKey(session: GameSession) {
  const { tournamentId, settings } = session.state;
  return [tournamentId, session.scope, settings.initial, settings.sb, settings.bb].join(':');
}
