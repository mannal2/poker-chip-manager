import { useEffect, useRef, useState, type RefObject } from 'react';
import { useScreenFit } from '../../../shared/hooks/useScreenFit';
import { useToast } from '../../../shared/hooks/useToast';
import { useLocalPWA } from '../../pwa/register';
import { usePwaPresentation } from '../../pwa/usePwaPresentation';
import { buyInBlockReason } from '../../gameplay/model/buyIn';
import { fullCapabilities } from '../../gameplay/model/capabilities';
import { useSetupEditing } from '../../gameplay/hooks/useSetupEditing';
import type { GameScreenHandle, GameSession, SetupControls } from '../../gameplay/session';
import { getLegalActions } from '../../../game/transition';
import type { GameCommand, GameState } from '../../../game/types';
import type { ControlLease } from '../storage/types';
import type { AppState } from '../model/appState';
import { CONTROL_LOST_MESSAGE, SAVING_MESSAGE } from '../model/sessionStatus';
import { useLocalChipMotion } from './useLocalChipMotion';
import { useLocalSession } from './useLocalSession';
import { useLocalViewSeat } from './useLocalViewSeat';
import { useLocalSetupExtras } from './useLocalSetupExtras';
import { useLocalNavigation } from './useLocalNavigation';

// 단일 기기 본 화면을 준비한다: 화면 틀, 저장 세션, 업데이트 안내, 준비 편집을 연결하고 영역별로 그릴 값을 만든다
export function useLocalGame(props: LocalGameOptions) {
  const shell = useLocalShell();
  const session = useLocalGameSession(props, shell);
  const updates = useLocalUpdates(props, shell, session);
  const editing = useLocalEditing(shell, session);
  return localPageOf(shell, session, updates, editing);
}

// ─── 준비 단계 훅 ───

// 화면 틀: 화면 맞춤, 업데이트 상태, 열린 대화상자, 바이인 창, 확인 대화상자, 토스트, 게임 화면 핸들
function useLocalShell() {
  const screen = useRef<HTMLElement>(null);
  useScreenFit(screen);
  const pwa = useLocalPWA();
  const [dialog, setDialog] = useState('');
  const [buyInOpen, setBuyInOpen] = useState(false);
  const confirm = useConfirmation(() => setDialog(''));
  const toast = useToast();
  const game = useRef<GameScreenHandle>(null);
  return { screen, pwa, dialog, setDialog, buyInOpen, setBuyInOpen, confirm, toast, game };
}

// 저장 세션과 칩 효과. 명령을 저장하기 전에 칩 이동을 측정해 두고, 저장이 확인되면 재생한다
function useLocalGameSession(props: LocalGameOptions, shell: LocalShell) {
  const local = useLocalSession({
    restartOnMount: props.restartOnMount,
    recoveryContext: props.recoveryContext,
    onRecover: props.onRecover,
    notify: shell.toast.show,
    ask: shell.confirm.ask,
    prepareCommand: (state, command) => {
      const prepared = motion.prepare(state, command);
      return () => motion.play(prepared);
    },
  });
  const motion = useLocalChipMotion(shell.screen, motionScopeOf(local.app, local.generation));
  return local;
}

// 설치 안내와 업데이트 안내를 언제 보여 줄지 정한다
function useLocalUpdates(props: LocalGameOptions, shell: LocalShell, local: LocalSession) {
  return usePwaPresentation({
    pwa: shell.pwa,
    home: local.app.home,
    busy: busyOf(local.app),
    dialog: shell.dialog,
    updateDeferred: props.updateDeferred,
    setDialog: shell.setDialog,
    onDeferUpdate: props.onDeferUpdate,
    isLocked: local.isLocked,
    hasPending: local.hasPending,
    readSavedState: () => local.repository.load(),
    notify: shell.toast.show,
  });
}

// 준비 편집: 화면 회전, 좌석·이름·설정 편집, 인원 조절, 뒤로 가기로 홈에 돌아가기
function useLocalEditing(shell: LocalShell, local: LocalSession) {
  const s = local.app.game;
  const busy = busyOf(local.app);
  const view = useLocalViewSeat(s);
  const editing = useSetupEditing({
    state: s,
    scope: s?.tournamentId + ':' + local.generation,
    viewSeat: view.viewSeat,
    busy,
    notify: shell.toast.show,
    isLocked: local.isLocked,
    getSettings: local.getSettings,
    run: local.run,
    dispatch: local.dispatch,
  });
  const extras = useLocalSetupExtras({
    state: s,
    busy,
    notify: shell.toast.show,
    saveSettings: editing.saveSettings,
  });
  const setup = localSetupOf(editing, extras, s, busy, view.rotate);
  const returnHome = useLocalNavigation(local.app.home, local.enterLocalGame, () =>
    local.goHome(() => {
      setup.clearEditing();
      shell.setDialog('');
    }),
  );
  return { setup, viewSeat: view.viewSeat, returnHome };
}

// 되돌릴 수 없는 단계를 확인 대화상자로 묻는다. 새로 물으면 이전 질문은 거절로 끝내고, 화면이 사라질 때도 거절로 끝낸다
function useConfirmation(onAsk: () => void) {
  const [confirmation, setConfirmation] = useState<{
    message: string;
    resolve: (accepted: boolean) => void;
  } | null>(null);
  const pendingConfirmation = useRef<((accepted: boolean) => void) | null>(null);
  useEffect(() => () => pendingConfirmation.current?.(false), []);

  // 확인 대화상자를 띄우고 답을 기다린다
  function ask(message: string): Promise<boolean> {
    pendingConfirmation.current?.(false);
    onAsk();
    return new Promise((resolve) => {
      pendingConfirmation.current = resolve;
      setConfirmation({ message, resolve });
    });
  }

  // 답을 전하고 대화상자를 닫는다
  function answer(accepted: boolean) {
    pendingConfirmation.current = null;
    setConfirmation(null);
    confirmation?.resolve(accepted);
  }

  return { message: confirmation?.message ?? null, ask, answer };
}

// ─── 영역별 값 ───

// 본 화면이 영역마다 그릴 값. 상태(불러오는 중·복원 실패·정상)와, 정상 화면의 안내·홈·테이블·겹쳐 뜨는 창 영역
function localPageOf(
  shell: LocalShell,
  local: LocalSession,
  updates: LocalUpdates,
  editing: LocalEditing,
): LocalPage {
  const { app } = local;
  const s = app.game;
  const busy = busyOf(app);
  const actions = localActionsOf(shell, local);
  const session = s && localGameSessionOf(s, local, busy, editing.viewSeat, shell.toast.show);
  const confirm = { message: shell.confirm.message, onAnswer: shell.confirm.answer };
  return {
    screen: shell.screen,
    status: app.status,
    restore: { error: app.error, onRetry: actions.restore, onRestart: actions.restartAfterFailure },
    confirm,
    notices: {
      error: app.error,
      status: app.status,
      offlineError: app.home ? shell.pwa.offlineError : '',
      onRetry: actions.retryStorage,
      onContinue: actions.continueGame,
    },
    home: app.home
      ? {
          busy: (busy && app.status !== 'controlLost') || updates.update.closeDisabled,
          hasUpdate: shell.pwa.hasUpdate,
          onLocal: actions.enterLocalGame,
          onUpdate: updates.update.open,
          onInstall: updates.install.available ? updates.install.open : undefined,
        }
      : null,
    table:
      !app.home && session
        ? {
            gameRef: shell.game,
            session,
            setup: editing.setup,
            dialog: shell.dialog,
            onDialog: shell.setDialog,
            onUndoApplied: shell.toast.clear,
            menu: {
              buyInBlockReason: actions.buyInReason,
              onHome: editing.returnHome,
              onBuyIn: actions.openBuyIn,
              onNew: actions.newGame,
            },
          }
        : null,
    overlays: {
      update: updates.update.visible
        ? {
            updateStatus: shell.pwa.updateStatus,
            updateError: shell.pwa.updateError,
            automatic: updates.update.automatic,
            canApply: updates.update.canApply,
            closeDisabled: updates.update.closeDisabled,
            onClose: updates.update.close,
            onCheck: updates.update.check,
            onApply: updates.update.apply,
          }
        : null,
      buyIn:
        shell.buyInOpen && s && session
          ? {
              state: s,
              busy,
              onSubmit: (command: GameCommand) => session.dispatch(command),
              onClose: () => shell.setBuyInOpen(false),
              onDone: actions.announceBuyIn,
            }
          : null,
      install: updates.install,
      confirm,
      toast: shell.toast.message,
    },
  };
}

// ─── 동작 ───

// 단일 기기 화면의 버튼이 부르는 세션 동작 묶음
function localActionsOf(shell: LocalShell, local: LocalSession) {
  const s = local.app.game;
  const buyInReason = s ? buyInBlockReason(s) : null;
  const { toast } = shell;
  return {
    buyInReason,
    restore: () => void local.restore(true),
    restartAfterFailure: () => void local.restartAfterFailure(),
    // 저장을 다시 시도하고, 되돌리기가 저장됐으면 정산 선택과 안내를 지운다
    retryStorage: () =>
      void local.retryStorage(() => {
        shell.game.current?.resetSelection();
        toast.clear();
      }),
    continueGame: () => void local.continueGame(),
    enterLocalGame: () => void local.enterLocalGame(),
    // 바이인할 수 없으면 이유를 알리고, 할 수 있으면 메뉴를 닫고 바이인 대화상자를 연다
    openBuyIn: () => {
      if (buyInReason) return toast.show(buyInReason);
      shell.setDialog('');
      shell.setBuyInOpen(true);
    },
    newGame: () => void local.newGame(() => shell.setDialog('')),
    announceBuyIn: (name: string) =>
      toast.show(`${name} 바이인을 마쳤습니다. 바이인 전 행동은 취소할 수 없습니다.`),
  };
}

// ─── 값 계산 ───

// 공통 게임 화면에 넘길 로컬 세션. 한 사람이 모든 역할을 맡으며, 조작권 상실은 잠금·확인·저장소가 처리한다
function localGameSessionOf(
  s: GameState,
  local: LocalSession,
  busy: boolean,
  viewSeat: number,
  notify: (message: string) => void,
): GameSession {
  return {
    state: s,
    busy,
    capabilities: fullCapabilities,
    legal: getLegalActions(s),
    viewSeat,
    scope: local.generation,
    guard: () => guardReasonOf(local.app.status, busy || local.isLocked()),
    run: local.run,
    dispatch: local.dispatch,
    notify,
    loadEvents: (tournamentId, after, limit) =>
      local.repository.readEvents(tournamentId, after, limit),
  };
}

// 입력이 막혀 있으면 이유. 조작권을 잃었으면 다른 창 안내, 아니면 저장 중 안내다
function guardReasonOf(status: AppState['status'], blocked: boolean) {
  if (!blocked) return null;
  return status === 'controlLost' ? CONTROL_LOST_MESSAGE : SAVING_MESSAGE;
}

// 준비 편집 조작에 로컬 전용 인원 조절과 자리 돌리기를 더한다. 자리 돌리기는 화면 설정이라 명령이나 저장 없이 시작 전에만 보인다
function localSetupOf(
  editing: ReturnType<typeof useSetupEditing>,
  extras: ReturnType<typeof useLocalSetupExtras>,
  s: GameState | null,
  busy: boolean,
  rotate: () => void,
): SetupControls {
  return {
    ...editing,
    ...extras,
    rotate:
      s?.status === 'setup'
        ? () => {
            if (!busy) rotate();
          }
        : undefined,
  };
}

// 저장이 끝난 준비 상태가 아니면 입력을 잠근다
function busyOf(app: AppState) {
  return app.status !== 'ready';
}

// 칩 효과를 정리할 범위: 홈 여부, 토너먼트, 조작 세대, 조작권 상실 여부
function motionScopeOf(app: AppState, generation: number | undefined) {
  return `${app.home}/${app.game?.tournamentId}/${generation}/${app.status === 'controlLost'}`;
}

// ─── 타입 ───

type LocalShell = ReturnType<typeof useLocalShell>;
type LocalSession = ReturnType<typeof useLocalSession>;
type LocalUpdates = ReturnType<typeof useLocalUpdates>;
type LocalEditing = ReturnType<typeof useLocalEditing>;

// 본 화면 준비에 필요한 최상위 화면의 값과 콜백
export type LocalGameOptions = {
  updateDeferred: boolean;
  restartOnMount: boolean;
  recoveryContext: { inGame: boolean; lease: ControlLease | null };
  onDeferUpdate: () => void;
  onRecover: (inGame: boolean, lease: ControlLease | null) => void;
};

// 영역 묶음은 그 영역을 그리는 데 필요한 값과 콜백을 함께 담는다(영역 단위 예외)

// 복원 실패 안내
export type RestoreRegion = { error: string; onRetry: () => void; onRestart: () => void };
// 확인 대화상자
export type ConfirmRegion = { message: string | null; onAnswer: (accepted: boolean) => void };
// 화면 위쪽 안내 줄
export type NoticesRegion = {
  error: string;
  status: AppState['status'];
  offlineError: string;
  onRetry: () => void;
  onContinue: () => void;
};
// 홈 화면
export type HomeRegion = {
  busy: boolean;
  hasUpdate: boolean;
  onLocal: () => void;
  onUpdate: () => void;
  onInstall?: () => void;
};
// 게임 테이블 화면과 관리 메뉴
export type TableRegion = {
  gameRef: RefObject<GameScreenHandle | null>;
  session: GameSession;
  setup: SetupControls;
  dialog: string;
  onDialog: (dialog: string) => void;
  onUndoApplied: () => void;
  menu: {
    buyInBlockReason: string | null;
    onHome: () => void;
    onBuyIn: () => void;
    onNew: () => void;
  };
};
// 겹쳐 뜨는 창: 업데이트, 바이인, 설치 안내, 확인 대화상자, 토스트
export type OverlaysRegion = {
  update: {
    updateStatus: LocalShell['pwa']['updateStatus'];
    updateError: string;
    automatic: boolean;
    canApply: boolean;
    closeDisabled: boolean;
    onClose: () => void;
    onCheck: () => void;
    onApply: () => void;
  } | null;
  buyIn: {
    state: GameState;
    busy: boolean;
    onSubmit: (command: GameCommand) => Promise<boolean>;
    onClose: () => void;
    onDone: (name: string) => void;
  } | null;
  install: LocalUpdates['install'];
  confirm: ConfirmRegion;
  toast: string;
};

// 본 화면이 그릴 상태와 영역 묶음
export type LocalPage = {
  screen: RefObject<HTMLElement | null>;
  status: AppState['status'];
  restore: RestoreRegion;
  confirm: ConfirmRegion;
  notices: NoticesRegion;
  home: HomeRegion | null;
  table: TableRegion | null;
  overlays: OverlaysRegion;
};
