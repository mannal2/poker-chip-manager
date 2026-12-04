import type { MouseEvent, ReactNode, SyntheticEvent } from 'react';
import { Dialog } from '../../../shared/ui/Dialog';
import { BetControls } from './BetControls';
import { BlindSettings } from './BlindSettings';
import { GameHeader } from './GameHeader';
import { GameHistoryPanel } from './GameHistoryPanel';
import { PayoutPreview } from './PayoutPreview';
import { SettlementPanel } from './SettlementPanel';
import { SetupPanel } from './SetupPanel';
import { Table, type CardSelection, type TableSetup } from './Table';
import type { useHandStartCue } from '../hooks/useHandStartCue';
import { buildTableView } from '../model/tableView';
import {
  denyCapability,
  scheduleBlinds,
  settleHand,
  submitBet,
  type BettingDraft,
  type Settlement,
} from '../screenActions';
import type { GameState } from '../../../game/types';
import type { GameDialog, GameSession, SetupControls } from '../session';

// 게임 화면을 이루는 헤더·테이블·하단 조작부·대화상자 조각 모음

// 세션 상태로 핸드 번호와 블라인드를 보여 주는 상단 헤더
export function ScreenHeader(
  props: SessionValues & { notice?: ReactNode; handCue: HandCue } & OpenDialogEvents,
) {
  const { session, onDialog } = props;
  const s = session.state;
  return (
    <GameHeader
      notice={props.notice}
      handNumber={s.hand?.number ?? 1}
      handCue={props.handCue}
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
export function ScreenTable(
  props: SessionValues & {
    setup: SetupControls;
    selection?: ScreenSelection;
    handCue: HandCue;
    draftAmount: BettingDraft['draftAmount'];
    settlement: Settlement;
  } & OpenDialogEvents,
) {
  const { session, selection } = props;
  const { pots, potIndex, winners, currentPot, navigation, selectWinner } = props.settlement;
  return (
    <Table
      selection={selection}
      {...buildTableView(session.state, {
        draftAmount: props.draftAmount,
        pots,
        potIndex,
        winners,
        disconnectedIds: session.disconnectedIds,
        hostPlayerId: session.hostPlayerId,
      })}
      viewSeat={session.viewSeat}
      boardReveal={session.boardReveal}
      handCue={props.handCue}
      onSelect={currentPot && session.capabilities.canSettle ? selectWinner : undefined}
      onPot={() => {
        if (currentPot && !selection) props.onDialog('payout');
      }}
      navigation={selection ? undefined : navigation}
      busy={session.busy}
      setup={session.state.status === 'setup' ? tableSetupOf(session, props.setup) : undefined}
    />
  );
}

// 하단 조작부 영역으로, 설정 권한이 없는 버튼 입력을 가로챈다
export function Dock(props: SessionValues & { selecting: boolean; children: ReactNode }) {
  return (
    <section
      className="dock"
      onClickCapture={(event) => blockSetupClick(event, props.session, props.selecting)}
    >
      {props.children}
    </section>
  );
}

// 관리 대상 카드를 고르는 동안 안내 문구와 취소 버튼을 보여 준다
export function SelectionControls(props: { selection: ScreenSelection; busy: boolean }) {
  const { selection } = props;
  return (
    <div className="participant-selection-controls">
      <p role="status">{selection.label}</p>
      <button disabled={props.busy} onClick={selection.onCancel}>
        취소
      </button>
    </div>
  );
}

// 정산 중이 아닐 때 하단 조작부 위에 모드 안내 문구를 보여 준다
export function DockNotice(props: SessionValues & { settlement: Settlement }) {
  const { session } = props;
  if (!session.dockNotice || props.settlement.currentPot) return null;
  return (
    <div className="dock-notice" role="status">
      {session.dockNotice}
    </div>
  );
}

// 토너먼트가 끝난 뒤 마지막 정산을 되돌리는 버튼
export function EndedUndoButton(props: SessionValues & UndoEvents) {
  const { session } = props;
  if (session.state.status !== 'ended') return null;
  const unavailable = !session.state.undo || !session.capabilities.canUndo;
  return (
    <button
      aria-disabled={session.busy || unavailable}
      data-unavailable={unavailable}
      onClick={props.onUndo}
    >
      취소
    </button>
  );
}

// 정산할 팟이 있을 때 승자 확정 조작부를 보여 준다
export function SettlementDock(props: SessionValues & { settlement: Settlement } & UndoEvents) {
  const { session, settlement } = props;
  const { currentPot } = settlement;
  if (!currentPot) return null;
  return (
    <SettlementPanel
      label={session.dockNotice ?? undefined}
      count={settlement.winners[currentPot.id].length}
      canUndo={!!session.state.undo && session.capabilities.canUndo}
      onUndo={props.onUndo}
      busy={session.busy || !session.capabilities.canSettle}
      onWin={() => settleHand(session, settlement)}
    />
  );
}

// 종료나 중단된 토너먼트의 결과 한 줄 요약
export function ResultSummary(props: { state: GameState }) {
  const { state } = props;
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
export function ResultActions(props: SessionValues) {
  const { session } = props;
  const { status } = session.state;
  if (status !== 'ended' && status !== 'aborted') return null;
  return <>{session.resultActions}</>;
}

// 베팅 단계에서 베팅 버튼과 금액 입력을 보여 준다
export function BettingDock(props: SessionValues & { betting: BettingDraft } & UndoEvents) {
  const { session, betting } = props;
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
      onUndo={props.onUndo}
    />
  );
}

// 준비 단계에서 시작 칩·블라인드 설정과 시작 버튼을 보여 준다
export function SetupDock(props: SessionValues & { setup: SetupControls }) {
  const { session, setup } = props;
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
export function PayoutDialog(props: { state: GameState; settlement: Settlement } & CloseEvents) {
  const { settlement } = props;
  return (
    <Dialog title="지급 미리보기" onClose={props.onClose}>
      <PayoutPreview
        state={props.state}
        pots={settlement.pots}
        winners={settlement.winners}
        preview={settlement.preview}
      />
    </Dialog>
  );
}

// 모드가 넣어 준 관리 메뉴를 띄우는 대화상자
export function MenuDialog(props: { menu: ReactNode } & CloseEvents) {
  return (
    <Dialog dismissOutside title="관리 메뉴" onClose={props.onClose}>
      {props.menu}
    </Dialog>
  );
}

// 현재 토너먼트 기록을 보여 주는 대화상자
export function HistoryDialog(props: SessionValues & CloseEvents) {
  const { session } = props;
  return (
    <Dialog
      dismissOutside
      showTitle={false}
      scrollable
      title="현재 토너먼트 기록"
      onClose={props.onClose}
    >
      <GameHistoryPanel loadEvents={session.loadEvents} state={session.state} />
    </Dialog>
  );
}

// 진행 중인 토너먼트의 다음 핸드 블라인드를 예약하는 대화상자
export function BlindsDialog(props: SessionValues & CloseEvents) {
  const { session, onClose } = props;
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

// ─── 조각에 넘길 값 ───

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

// 설정 값이 바뀌면 준비 패널 입력을 새로 시작하도록 만드는 key
function setupPanelKey(session: GameSession) {
  const { tournamentId, settings } = session.state;
  return [tournamentId, session.scope, settings.initial, settings.sb, settings.bb].join(':');
}

// ─── props 타입 ───

// 온라인 관리 작업 중 하단 조작부를 대신하는 카드 선택 상태
export type ScreenSelection = CardSelection & { label: string; onCancel: () => void };
// 대화상자를 열고 닫는 콜백
export type OpenDialog = (dialog: GameDialog | '') => void;
type HandCue = ReturnType<typeof useHandStartCue>;

// 세션 상태를 읽는 조각이 받는 값
type SessionValues = { session: GameSession };
// 대화상자를 여는 이벤트
type OpenDialogEvents = { onDialog: OpenDialog };
// 직전 행동을 되돌리는 이벤트
type UndoEvents = { onUndo: () => void };
// 대화상자를 닫는 이벤트
type CloseEvents = { onClose: () => void };
