import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useScreenFit } from '../../../shared/hooks/useScreenFit';
import type { GameScreenHandle, GameSession, SetupControls } from '../../gameplay/session';
import type { ScreenSelection } from '../../gameplay/components/GameScreenParts';
import { inPlay, menuItems, type MenuItem } from '../components/OnlineMenu';
import { ResultActions } from '../components/ResultActions';
import { noticesFor } from '../model/eventNotices';
import type { RoomParticipant, RoomSnapshot, ServerCommand } from '../api/types';
import type { OnlineController, OnlineView } from '../session/onlineController';
import { useOnlineGameSession } from './useOnlineGameSession';
import { useOnlineChipMotion } from './useOnlineChipMotion';

// 온라인 방 화면을 준비한다: 화면 틀, 공통 게임 세션, 관리 대상 선택·확인, 칩 효과, 서버 알림을 연결하고 영역별로 그릴 값을 만든다
export function useRoomPage(props: RoomPageOptions) {
  const { view, controller } = props;
  const shell = useRoomShell();
  const game = useOnlineGameSession(view, controller);
  const snapshot = view.snapshot!;
  // 방장 바이인 대화상자는 방장이고 토너먼트가 진행 중일 때만 열려 있는다
  if (shell.buyIns && !buyInsOpenableOf(snapshot)) shell.setBuyIns(false);
  const picking = pickingOf(view, shell);
  useCancelChangedSelection(view, shell, picking, game.toast.show);
  const actions = roomActionsOf({ ...props, shell, game });
  // 결과 화면에서 방장이 다시 준비하기를 누를 수 있게 한다
  game.session.resultActions = (
    <ResultActions host={isHost(snapshot)} busy={game.session.busy} onReset={actions.reset} />
  );
  useOnlineChipMotion(shell.screen, controller, snapshot);
  useObservedEventNotices(controller, shell.game, game.resetSelection, game.toast.show);
  return roomPageOf(props, shell, game, picking, actions);
}

// ─── 준비 단계 훅 ───

// 화면 틀: 화면 맞춤, 열린 대화상자, 방장 바이인 창, 관리 대상 선택, 관리 확인창, 게임 화면 핸들
function useRoomShell() {
  const screen = useRef<HTMLElement>(null);
  useScreenFit(screen);
  const [dialog, setDialog] = useState('');
  const [buyIns, setBuyIns] = useState(false);
  const [targetSelection, setTargetSelection] = useState<TargetSelection | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const game = useRef<GameScreenHandle>(null);
  return {
    screen,
    dialog,
    setDialog,
    buyIns,
    setBuyIns,
    targetSelection,
    setTargetSelection,
    confirmation,
    setConfirmation,
    game,
  };
}

// 상황이 바뀌어 고르던 대상이나 확인 중인 대상이 더 이상 맞지 않으면 취소하고 알린다
function useCancelChangedSelection(
  view: OnlineView,
  shell: RoomShell,
  picking: Picking,
  notify: (message: string) => void,
) {
  const { targetSelection, setTargetSelection, setConfirmation } = shell;
  const { validSelection, validConfirmation } = picking;
  useEffect(() => {
    if (!targetSelection || view.pending) return;
    if (!validSelection) {
      setTargetSelection(null);
      setConfirmation(null);
      notify(CHANGED_MESSAGE);
    } else if (!validConfirmation) {
      setConfirmation(null);
      notify(CHANGED_MESSAGE);
    }
  }, [
    targetSelection,
    view.pending,
    validSelection,
    validConfirmation,
    notify,
    setTargetSelection,
    setConfirmation,
  ]);
}

// 서버가 확정한 이벤트를 받으면 되돌리기일 때 정산 선택을 지우고, 알릴 내용을 토스트로 띄운다
function useObservedEventNotices(
  controller: OnlineController,
  game: RefObject<GameScreenHandle | null>,
  resetSelection: () => void,
  notify: (message: string) => void,
) {
  useEffect(
    () =>
      controller.onObserved((events) => {
        if (events.some((event) => event.type === 'UNDO')) {
          resetSelection();
          game.current?.resetSelection();
        }
        const notices = noticesFor(events, controller.getKnownEvents());
        if (notices.length) notify(notices.join(' · '));
      }),
    [controller, game, resetSelection, notify],
  );
}

// ─── 관리 대상 선택 ───

// 고르는 중인 관리 메뉴와 대상 후보, 그리고 선택·확인이 아직 유효한지
function pickingOf(view: OnlineView, shell: RoomShell) {
  const snapshot = view.snapshot!;
  const { targetSelection, confirmation } = shell;
  const selectedItem = targetSelection
    ? menuItems(snapshot).find((item) => item.label === targetSelection.label)
    : undefined;
  const targets = selectedItem?.targets ?? [];
  return {
    selectedItem,
    targets,
    validSelection:
      !!targetSelection &&
      targetSelection.scope === selectionScope(snapshot) &&
      targets.length > 0 &&
      view.connection === 'online' &&
      view.hasControl,
    validConfirmation:
      !confirmation?.target ||
      targets.some((p) => p.participantId === confirmation.target!.participantId),
  };
}

// 공통 게임 화면에 넘길 카드 선택 표시. 고를 수 있는 카드, 확인 중인 카드, 안내 문구, 취소·선택 동작
function screenSelectionOf(
  snapshot: RoomSnapshot,
  shell: RoomShell,
  picking: Picking,
  actions: RoomActions,
): ScreenSelection | undefined {
  if (!picking.validSelection) return undefined;
  const { selectedItem, targets } = picking;
  const target = shell.confirmation?.target;
  return {
    eligibleIds: new Set(targets.map((p) => cardId(snapshot, p))),
    selectedId: target ? cardId(snapshot, target) : undefined,
    label: (selectedItem?.command && SELECTION_LABELS[selectedItem.command.type]) ?? '',
    onCancel: actions.cancelSelection,
    onSelect: (id) => {
      const picked = targets.find((p) => cardId(snapshot, p) === id);
      if (picked && selectedItem) void actions.choose(selectedItem, picked);
    },
  };
}

// ─── 동작 ───

// 방 화면의 메뉴·카드·확인창이 부르는 관리 동작 묶음
function roomActionsOf(ctx: RoomContext) {
  const { shell, game, controller } = ctx;
  const notify = game.toast.show;
  return {
    choose: (item: MenuItem, target?: RoomParticipant, answer?: Answer) =>
      chooseItem(ctx, item, target, answer),
    send: (...commands: ServerCommand[]) => sendAdmin(ctx, ...commands),
    // 결과 화면의 다시 준비하기 메뉴를 실행한다
    reset: () => {
      const item = menuItems(ctx.view.snapshot!).find((i) => i.label === '다시 준비하기');
      if (item) void chooseItem(ctx, item);
    },
    // 처리 중이 아니면 카드 고르기를 그만둔다
    cancelSelection: () => {
      if (!game.session.busy) shell.setTargetSelection(null);
    },
    // 대화상자를 연다. 카드를 고르는 중 처리 중이면 막고, 새 창을 열면 고르던 대상과 확인창을 버린다
    openDialog: (next: string) => {
      if (shell.targetSelection && game.session.busy) return;
      if (next) {
        shell.setTargetSelection(null);
        shell.setConfirmation(null);
      }
      shell.setDialog(next);
    },
    // 메뉴에서 띄우는 안내는 메뉴를 닫고 보여 준다
    menuNotify: (message: string) => {
      shell.setDialog('');
      notify(message);
    },
    // 참가 자격은 보존하고 화면 자원을 해제한 뒤 앱 홈으로 문서 이동한다
    home: () => {
      controller.leaveRoomScreen();
      window.location.assign('/local/');
    },
    closeBuyIns: () => shell.setBuyIns(false),
    closeConfirmation: () => shell.setConfirmation(null),
    // 관리 확인창의 답을 보낸다
    answer: (answer: Answer) => {
      const confirmation = shell.confirmation;
      if (confirmation) void chooseItem(ctx, confirmation.item, confirmation.target, answer);
    },
  };
}

// 메뉴와 카드 선택에서 최신 서버 스냅샷으로 대상과 권한을 확인한 뒤, 대상 고르기·확인·실행 중 다음 단계로 간다
async function chooseItem(
  ctx: RoomContext,
  item: MenuItem,
  target?: RoomParticipant,
  answer?: Answer,
) {
  const { shell, game, controller } = ctx;
  const notify = game.toast.show;
  const blocked = game.session.guard();
  if (blocked) return notify(blocked);
  const current = controller.getView().snapshot!;
  const valid = menuItems(current).find((i) => i.label === item.label);
  if (!valid || !stillChoosable(current, valid, target, shell.targetSelection)) {
    shell.setConfirmation(null);
    shell.setTargetSelection(null);
    shell.setDialog('');
    return notify(CHANGED_MESSAGE);
  }
  if (valid.opens === 'buy-ins') {
    shell.setDialog('');
    shell.setBuyIns(true);
    return;
  }
  if (item.command?.type === 'FORFEIT' && isHost(current))
    return notify('방장을 다른 플레이어에게 넘긴 뒤에 할 수 있습니다.');
  if (valid.targets && !target) return startTargetSelection(ctx, valid, current);
  const latestTarget =
    (target && valid.targets?.find((p) => p.participantId === target.participantId)) || undefined;
  const warning = warningOf(valid, latestTarget);
  if (warning && !answer) {
    shell.setDialog('');
    shell.setConfirmation({
      item: { ...valid, confirm: warning },
      target: latestTarget,
      step: 'confirm',
    });
    return;
  }
  // 기권은 남을지 나갈지 답을 받은 뒤에야 서버에 보낸다
  if (valid.then && answer === 'confirm') {
    shell.setConfirmation({
      item: { ...valid, confirm: warning },
      target: latestTarget,
      step: 'stay-or-leave',
    });
    return;
  }
  await runChosen(ctx, commandsOf(valid, target, answer), target);
  shell.setDialog('');
}

// 대상을 골라야 하는 메뉴면 카드 고르기를 시작한다. 고를 대상이 없으면 알린다
function startTargetSelection(ctx: RoomContext, valid: MenuItem, current: RoomSnapshot) {
  if (!valid.targets!.length) return ctx.game.toast.show('선택할 수 있는 플레이어가 없습니다.');
  ctx.game.setup.clearEditing();
  ctx.shell.setTargetSelection({ label: valid.label, scope: selectionScope(current) });
  ctx.shell.setDialog('');
}

// 명령을 보내고 성공하면 카드 고르기를 끝낸다. 기권만 되고 나가기·내보내기가 실패했으면 따로 알린다
async function runChosen(ctx: RoomContext, commands: ServerCommand[], target?: RoomParticipant) {
  const { shell, controller } = ctx;
  shell.setConfirmation(null);
  if (await sendAdmin(ctx, ...commands)) shell.setTargetSelection(null);
  else if (commands.length > 1 && forfeitedMeanwhile(controller, target)) {
    shell.setTargetSelection(null);
    ctx.game.toast.show(
      target
        ? '기권은 됐지만 내보내지 못했습니다. 메뉴에서 다시 시도하세요.'
        : '기권은 됐지만 나가지 못했습니다. 메뉴에서 다시 시도하세요.',
    );
  }
}

// 최신 연결 상태와 조작권을 확인하고 서버 관리 명령을 보낸다. 대상 신청이 이미 처리됐으면 보내지 않는다
async function sendAdmin(ctx: RoomContext, ...commands: ServerCommand[]) {
  const { game, controller } = ctx;
  const notify = game.toast.show;
  const blocked = game.session.guard();
  if (blocked) {
    notify(blocked);
    return false;
  }
  const stale = staleCommandReasonOf(controller.getView().snapshot!, commands[0]);
  if (stale) {
    notify(stale);
    return false;
  }
  const ok = await controller.send(commands);
  if (!ok) notify(controller.getView().error ?? '처리하지 못했습니다. 다시 시도해 주세요.');
  return ok;
}

// 두 번째 명령만 실패했는지 판단하려고 기권이 최신 상태에 반영됐는지 확인한다
function forfeitedMeanwhile(controller: OnlineController, target?: RoomParticipant) {
  const current = controller.getView().snapshot;
  const id = target?.participantId ?? current?.you.participantId;
  const person = current?.participants.find((p) => p.participantId === id);
  return !!current && !!person && !inPlay(current, person);
}

// ─── 값 계산 ───

// 방장 맡기·복구·바이인 처리 명령이 최신 상태에서 더 이상 유효하지 않으면 그 이유
function staleCommandReasonOf(current: RoomSnapshot, command: ServerCommand) {
  if (command.type === 'TAKE_HOST' && (!current.hostTakeoverOpen || !current.you.canTakeHost))
    return '다른 플레이어가 이미 방장을 맡았습니다.';
  if (command.type.startsWith('RECOVERY_')) {
    const id = (command.payload as { recoveryRequestId: string }).recoveryRequestId;
    if (!isHost(current) || !current.recoveryRequests.some((r) => r.recoveryRequestId === id))
      return '복구 신청이 더 이상 유효하지 않습니다.';
  }
  if (command.type === 'BUY_IN_APPROVE' || command.type === 'BUY_IN_REJECT') {
    const id = (command.payload as { buyInRequestId: string }).buyInRequestId;
    if (!isHost(current) || !current.buyInRequests.some((r) => r.buyInRequestId === id))
      return '바이인 신청이 더 이상 유효하지 않습니다.';
  }
  return null;
}

// 고르던 범위가 그대로이고, 대상이 있다면 그 대상이 아직 후보에 있는지 판단한다
function stillChoosable(
  current: RoomSnapshot,
  valid: MenuItem,
  target: RoomParticipant | undefined,
  selection: TargetSelection | null,
) {
  if (selection && selection.scope !== selectionScope(current)) return false;
  return !target || !!valid.targets?.some((p) => p.participantId === target.participantId);
}

// 실행 전에 확인받을 문구. 방장 넘기기·내보내기는 대상 이름을, 접속 중인 사람의 기권 처리는 접속 중임을 알린다
function warningOf(valid: MenuItem, target: RoomParticipant | undefined) {
  if (target && valid.label === '방장 넘기기') return `${target.name}님에게 방장을 넘기시겠습니까?`;
  if (target && valid.command?.type === 'KICK')
    return `${target.name}님을 방에서 내보내시겠습니까?`;
  if (target?.connected && valid.command?.type === 'FORFEIT_DISCONNECTED')
    return `접속 중인 플레이어입니다. ${valid.confirm}`;
  return valid.confirm;
}

// 보낼 명령 목록. 대상이 있으면 대상 id를 담고, 나가기를 골랐으면 내보내기나 방 나가기를 뒤에 붙인다
function commandsOf(valid: MenuItem, target: RoomParticipant | undefined, answer?: Answer) {
  const payload = target ? { payload: { participantId: target.participantId } } : {};
  const commands: ServerCommand[] = [{ ...valid.command!, ...payload }];
  if (answer === 'leave')
    commands.push(
      target
        ? { type: 'KICK', handScoped: false, ...payload }
        : { type: 'LEAVE', handScoped: false },
    );
  return commands;
}

// 다른 방장·핸드·조작 세대에서 이전 대상 선택을 재사용하지 않는다
function selectionScope(snapshot: RoomSnapshot) {
  return [
    snapshot.roomId,
    snapshot.tournamentId,
    snapshot.game?.hand?.id,
    snapshot.game?.hand?.phase,
    snapshot.roomPhase,
    snapshot.hostId,
    snapshot.you.participantId,
    snapshot.you.controlGeneration,
  ].join('/');
}

// 참가자의 카드 id. 게임 중이면 플레이어 id, 대기방이면 참가자 id다
function cardId(snapshot: RoomSnapshot, participant: RoomParticipant) {
  return snapshot.game
    ? (participant.playerId ?? participant.participantId)
    : participant.participantId;
}

// 이 참가자가 방장인지 판단한다
function isHost(snapshot: RoomSnapshot) {
  return snapshot.hostId === snapshot.you.participantId;
}

// 방장이고 토너먼트가 진행 중이면 방장 바이인 창을 열 수 있다
function buyInsOpenableOf(snapshot: RoomSnapshot) {
  return isHost(snapshot) && snapshot.game?.status === 'playing';
}

// ─── 영역별 값 ───

// 방 화면이 영역마다 그릴 값: 안내 줄, 게임 테이블, 겹쳐 뜨는 창
function roomPageOf(
  props: RoomPageOptions,
  shell: RoomShell,
  game: OnlineGame,
  picking: Picking,
  actions: RoomActions,
): RoomPage {
  const { view, controller } = props;
  const snapshot = view.snapshot!;
  const { session } = game;
  const confirmation = shell.confirmation;
  return {
    screen: shell.screen,
    pending: view.pending,
    notices: {
      updateNotice: props.updateNotice,
      view,
      controller,
      waitingCode: snapshot.roomPhase === 'WAITING' ? snapshot.code : null,
      notify: session.notify,
      deployPending: snapshot.deployPending && snapshot.roomPhase !== 'PLAYING',
      error: view.error ?? null,
      canRetry: controller.canRetry(),
      onRetry: () => void controller.retry(),
    },
    table: {
      gameRef: shell.game,
      session,
      setup: game.setup,
      dialog: shell.dialog,
      onDialog: actions.openDialog,
      selection: screenSelectionOf(snapshot, shell, picking, actions),
      hostRequests: shell.targetSelection
        ? null
        : { snapshot, busy: session.busy, send: (command) => actions.send(command) },
      menu: {
        snapshot,
        notify: actions.menuNotify,
        choose: (item) => void actions.choose(item),
        home: actions.home,
      },
    },
    overlays: {
      buyIns:
        shell.buyIns && buyInsOpenableOf(snapshot)
          ? {
              snapshot,
              busy: session.busy,
              send: (command) => actions.send(command),
              onClose: actions.closeBuyIns,
            }
          : null,
      stayOrLeave:
        confirmation?.step === 'stay-or-leave'
          ? {
              target: confirmation.target,
              busy: session.busy,
              onAnswer: actions.answer,
              onClose: actions.closeConfirmation,
            }
          : null,
      confirm:
        confirmation?.step === 'confirm'
          ? {
              title: confirmation.item.label,
              targetName: confirmation.target?.name ?? null,
              message: confirmation.item.confirm,
              busy: session.busy,
              onConfirm: () => actions.answer('confirm'),
              onClose: actions.closeConfirmation,
            }
          : null,
      toast: game.toast.message,
    },
  };
}

// ─── 상수 ───

// 같은 명령이 단계마다 다른 메뉴 이름을 가지므로 명령 종류로 카드 고르기 안내 문구를 고른다
const SELECTION_LABELS: Record<string, string> = {
  TRANSFER_HOST: '방장을 넘길 플레이어를 선택하세요.',
  FORFEIT_DISCONNECTED: '기권 처리할 플레이어를 선택하세요.',
  KICK: '내보낼 플레이어를 선택하세요.',
};
const CHANGED_MESSAGE = '상황이 바뀌어 취소했습니다. 다시 선택해 주세요.';

// ─── 타입 ───

// 관리 확인창의 답: 실행 확인, 또는 기권 뒤 방에 남기·나가기
export type Answer = 'confirm' | 'stay' | 'leave';
// 카드를 고르는 중인 관리 메뉴와, 그 선택이 유효한 범위
type TargetSelection = { label: string; scope: string };
// 열려 있는 관리 확인창: 실행 확인 단계 또는 기권 뒤 남기·나가기 단계
type Confirmation = { item: MenuItem; target?: RoomParticipant; step: 'confirm' | 'stay-or-leave' };
type RoomShell = ReturnType<typeof useRoomShell>;
type OnlineGame = ReturnType<typeof useOnlineGameSession>;
type Picking = ReturnType<typeof pickingOf>;
type RoomActions = ReturnType<typeof roomActionsOf>;
// 관리 동작 함수들이 함께 쓰는 화면 값, 화면 틀, 게임 세션
type RoomContext = RoomPageOptions & { shell: RoomShell; game: OnlineGame };

// 방 화면 준비에 필요한 값
export type RoomPageOptions = {
  view: OnlineView;
  controller: OnlineController;
  updateNotice?: ReactNode;
};

// 영역 묶음은 그 영역을 그리는 데 필요한 값과 콜백을 함께 담는다(영역 단위 예외)

// 화면 위쪽 안내 줄: 앱 업데이트, 연결 상태, 대기방 초대, 서버 업데이트, 요청 오류
export type RoomNoticesRegion = {
  updateNotice: ReactNode;
  view: OnlineView;
  controller: OnlineController;
  waitingCode: string | null;
  notify: (message: string) => void;
  deployPending: boolean;
  error: string | null;
  canRetry: boolean;
  onRetry: () => void;
};
// 공통 게임 화면: 카드 선택 표시, 방장 알림, 관리 메뉴
export type RoomTableRegion = {
  gameRef: RefObject<GameScreenHandle | null>;
  session: GameSession;
  setup: SetupControls;
  dialog: string;
  onDialog: (dialog: string) => void;
  selection: ScreenSelection | undefined;
  hostRequests: {
    snapshot: RoomSnapshot;
    busy: boolean;
    send: (command: ServerCommand) => Promise<boolean>;
  } | null;
  menu: {
    snapshot: RoomSnapshot;
    notify: (message: string) => void;
    choose: (item: MenuItem) => void;
    home: () => void;
  };
};
// 겹쳐 뜨는 창: 방장 바이인, 기권 뒤 남기·나가기, 관리 확인, 토스트
export type RoomOverlaysRegion = {
  buyIns: {
    snapshot: RoomSnapshot;
    busy: boolean;
    send: (command: ServerCommand) => Promise<boolean>;
    onClose: () => void;
  } | null;
  stayOrLeave: {
    target: RoomParticipant | undefined;
    busy: boolean;
    onAnswer: (answer: Answer) => void;
    onClose: () => void;
  } | null;
  confirm: {
    title: string;
    targetName: string | null;
    message: string | undefined;
    busy: boolean;
    onConfirm: () => void;
    onClose: () => void;
  } | null;
  toast: string;
};

// 방 화면이 그릴 영역 묶음
export type RoomPage = {
  screen: RefObject<HTMLElement | null>;
  pending: boolean;
  notices: RoomNoticesRegion;
  table: RoomTableRegion;
  overlays: RoomOverlaysRegion;
};
