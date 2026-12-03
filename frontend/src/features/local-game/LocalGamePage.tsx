import { useLocalChipMotion } from './hooks/useLocalChipMotion';
import { useScreenFit } from '../../shared/hooks/useScreenFit';
import { useToast } from '../../shared/hooks/useToast';
import { useLocalPWA } from '../pwa/register';
import { usePwaPresentation } from '../pwa/usePwaPresentation';
import { InstallNotice } from '../pwa/InstallNotice';
import { ManagerMenu } from './components/ManagerMenu';
import { BuyInDialog } from './components/BuyInDialog';
import { buyInBlockReason } from '../gameplay/model/buyIn';
import {
  ConfirmationDialog,
  OfflineNotice,
  RestoreErrorContent,
  StatusNotice,
  Toast,
  UpdateDialog,
} from './components/LocalGameParts';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { ControlLease } from './storage/types';
import { GameScreen } from '../gameplay/GameScreen';
import type { GameScreenHandle, GameSession, SetupControls } from '../gameplay/session';
import { fullCapabilities } from '../gameplay/model/capabilities';
import { getLegalActions } from '../../game/transition';
import type { GameState } from '../../game/types';
import { LocalHome } from './components/LocalHome';
import { useSetupEditing } from '../gameplay/hooks/useSetupEditing';
import { useLocalSetupExtras } from './hooks/useLocalSetupExtras';
import { useLocalViewSeat } from './hooks/useLocalViewSeat';
import { useLocalSession } from './hooks/useLocalSession';
import { useLocalNavigation } from './hooks/useLocalNavigation';
import { CONTROL_LOST_MESSAGE, SAVING_MESSAGE } from './model/sessionStatus';
import type { AppState } from './model/appState';
import '../../shared/styles/tokens.css';
import '../../shared/styles/base.css';
import '../gameplay/styles/header.css';
import '../gameplay/styles/table.css';
import '../gameplay/styles/controls.css';

// 단일 기기 모드의 최상위 화면으로, 저장소 복구 시 게임 화면을 새로 마운트한다
export function LocalGamePage() {
  const [updateDeferred, setUpdateDeferred] = useState(false);
  const [recovery, setRecovery] = useState({
    version: 0,
    inGame: false,
    lease: null as ControlLease | null,
  });
  return (
    <LocalGame
      key={recovery.version}
      restartOnMount={recovery.version > 0}
      updateDeferred={updateDeferred}
      onDeferUpdate={() => setUpdateDeferred(true)}
      recoveryContext={recovery}
      onRecover={(inGame, lease) =>
        setRecovery((previous) => ({ version: previous.version + 1, inGame, lease }))
      }
    />
  );
}

// 저장 세션, 홈/게임 화면, 업데이트·설치 안내, 토스트를 조립하는 본 화면
function LocalGame(props: LocalGameValues & LocalGameEvents) {
  const screen = useRef<HTMLElement>(null);
  useScreenFit(screen);
  const pwa = useLocalPWA();
  const [dialog, setDialog] = useState('');
  const [buyInOpen, setBuyInOpen] = useState(false);
  const confirm = useConfirmation(() => setDialog(''));
  const toast = useToast();
  const game = useRef<GameScreenHandle>(null);
  const local = useLocalSession({
    restartOnMount: props.restartOnMount,
    recoveryContext: props.recoveryContext,
    onRecover: props.onRecover,
    notify: toast.show,
    ask: confirm.ask,
    prepareCommand: (state, command) => {
      const prepared = motion.prepare(state, command);
      return () => motion.play(prepared);
    },
  });
  const { app } = local;
  const s = app.game;
  const busy = app.status !== 'ready';
  const motion = useLocalChipMotion(screen, motionScopeOf(app, local.generation));
  const { install, update } = usePwaPresentation({
    pwa,
    home: app.home,
    busy,
    dialog,
    updateDeferred: props.updateDeferred,
    setDialog,
    onDeferUpdate: props.onDeferUpdate,
    isLocked: local.isLocked,
    hasPending: local.hasPending,
    readSavedState: () => local.repository.load(),
    notify: toast.show,
  });
  const view = useLocalViewSeat(s);
  const editing = useSetupEditing({
    state: s,
    scope: s?.tournamentId + ':' + local.generation,
    viewSeat: view.viewSeat,
    busy,
    notify: toast.show,
    isLocked: local.isLocked,
    getSettings: local.getSettings,
    run: local.run,
    dispatch: local.dispatch,
  });
  const extras = useLocalSetupExtras({
    state: s,
    busy,
    notify: toast.show,
    saveSettings: editing.saveSettings,
  });
  const setup = localSetupOf(editing, extras, s, busy, view.rotate);
  const returnHome = useLocalNavigation(app.home, local.enterLocalGame, () =>
    local.goHome(() => {
      setup.clearEditing();
      setDialog('');
    }),
  );
  const session = s && localGameSessionOf(s, local, busy, view.viewSeat, toast.show);
  const actions = localGameActionsOf({ local, s, game, toast, setDialog, setBuyInOpen });
  const confirmation = <ConfirmationDialog message={confirm.message} onAnswer={confirm.answer} />;

  // 세 상태 모두 같은 자리에 <main ref={screen}>을 직접 그려, 화면 맞춤이 지켜보는 요소가 바뀌지 않게 한다
  if (app.status === 'loading')
    return (
      <main ref={screen} className="phone home" role="status">
        저장 상태 확인 중…
      </main>
    );
  if (app.status === 'restoreError')
    return (
      <main ref={screen} className="phone home">
        <RestoreErrorContent
          error={app.error}
          onRetry={actions.restore}
          onRestart={actions.restartAfterFailure}
        />
        {confirmation}
      </main>
    );
  return (
    <main ref={screen} className="phone" aria-busy={app.status === 'saving'}>
      <StatusNotice
        error={app.error}
        status={app.status}
        onRetry={actions.retryStorage}
        onContinue={actions.continueGame}
      />
      <OfflineNotice text={app.home ? pwa.offlineError : ''} />
      {app.home ? (
        <LocalHome
          busy={(busy && app.status !== 'controlLost') || update.closeDisabled}
          onLocal={actions.enterLocalGame}
          onUpdate={update.open}
          hasUpdate={pwa.hasUpdate}
          onInstall={install.available ? install.open : undefined}
        />
      ) : (
        session && (
          <GameScreen
            ref={game}
            session={session}
            setup={setup}
            dialog={dialog}
            onDialog={setDialog}
            onUndoApplied={toast.clear}
            menu={
              <ManagerMenu
                onHome={returnHome}
                buyInBlockReason={actions.buyInReason}
                onBuyIn={actions.openBuyIn}
                onNew={actions.newGame}
              />
            }
          />
        )
      )}
      {update.visible && (
        <UpdateDialog
          updateStatus={pwa.updateStatus}
          updateError={pwa.updateError}
          automatic={update.automatic}
          canApply={update.canApply}
          closeDisabled={update.closeDisabled}
          onClose={update.close}
          onCheck={update.check}
          onApply={update.apply}
        />
      )}
      {buyInOpen && s && session && (
        <BuyInDialog
          state={s}
          busy={busy}
          onSubmit={(command) => session.dispatch(command)}
          onClose={() => setBuyInOpen(false)}
          onDone={actions.announceBuyIn}
        />
      )}
      <InstallNotice install={install} />
      {confirmation}
      <Toast message={toast.message} />
    </main>
  );
}

// ─── 훅 ───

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

// ─── 동작 ───

// 단일 기기 화면의 버튼이 부르는 세션 동작 묶음
function localGameActionsOf(ctx: {
  local: LocalSession;
  s: GameState | null;
  game: RefObject<GameScreenHandle | null>;
  toast: { show: (message: string) => void; clear: () => void };
  setDialog: (dialog: string) => void;
  setBuyInOpen: (open: boolean) => void;
}) {
  const { local, s, toast } = ctx;
  const buyInReason = s ? buyInBlockReason(s) : null;
  return {
    buyInReason,
    restore: () => void local.restore(true),
    restartAfterFailure: () => void local.restartAfterFailure(),
    // 저장을 다시 시도하고, 되돌리기가 저장됐으면 정산 선택과 안내를 지운다
    retryStorage: () =>
      void local.retryStorage(() => {
        ctx.game.current?.resetSelection();
        toast.clear();
      }),
    continueGame: () => void local.continueGame(),
    enterLocalGame: () => void local.enterLocalGame(),
    // 바이인할 수 없으면 이유를 알리고, 할 수 있으면 메뉴를 닫고 바이인 대화상자를 연다
    openBuyIn: () => {
      if (buyInReason) return toast.show(buyInReason);
      ctx.setDialog('');
      ctx.setBuyInOpen(true);
    },
    newGame: () => void local.newGame(() => ctx.setDialog('')),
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

// 칩 효과를 정리할 범위: 홈 여부, 토너먼트, 조작 세대, 조작권 상실 여부
function motionScopeOf(app: AppState, generation: number | undefined) {
  return `${app.home}/${app.game?.tournamentId}/${generation}/${app.status === 'controlLost'}`;
}

// ─── props 타입 ───

type LocalSession = ReturnType<typeof useLocalSession>;

// 본 화면이 받는 값
interface LocalGameValues {
  updateDeferred: boolean;
  restartOnMount: boolean;
  recoveryContext: { inGame: boolean; lease: ControlLease | null };
}

// 본 화면이 최상위 화면에 알리는 이벤트
interface LocalGameEvents {
  onDeferUpdate: () => void;
  onRecover: (inGame: boolean, lease: ControlLease | null) => void;
}
