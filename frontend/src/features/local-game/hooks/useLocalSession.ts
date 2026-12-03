import { useCallback, useEffect, useReducer, useRef, useState, type RefObject } from 'react';
import { LocalRepository } from '../storage/repository';
import type { ControlLease, Request } from '../storage/types';
import { LocalController } from '../storage/controller';
import { defaultSettings } from '../../../game/settings';
import type { GameState } from '../../../game/types';
import { mergeAppState, initialAppState, type AppState } from '../model/appState';
import { restoredStatusOf } from '../model/sessionStatus';
import { createCommandRunner } from '../../../shared/async/commandRunner';
import { localSessionActionsOf, type PendingCommit } from '../sessionActions';
import { useCrossTabOwnership } from './useCrossTabOwnership';
import { usePageResume } from './usePageResume';

// 저장소 연결, 조작권, 명령 실행, 복구를 묶어 로컬 게임 세션을 관리하는 훅
export function useLocalSession(options: LocalSessionValues & LocalSessionCallbacks) {
  const { recoveryContext } = options;
  const [app, setApp] = useReducer(mergeAppState, {
    ...initialAppState,
    home: !recoveryContext.inGame,
  });
  const inGame = useRef(recoveryContext.inGame);
  const resumeRequested = useRef(false);
  const [runner] = useState(createCommandRunner);
  const pendingCommit = useRef<PendingCommit | null>(null);
  const [runtime] = useState(() => createRuntime(recoveryContext.lease, setApp));
  const c = runtime.controller;
  const { restore, cancelRestore } = useRestore(runtime, inGame, setApp);
  // 저장 작업 중 페이지가 다시 표시되어 복원이 보류되었다면, 작업이 끝난 뒤 저장소에 다시 연결해 최신 상태를 읽는다
  const afterRun = useCallback(() => {
    if (!resumeRequested.current) return;
    resumeRequested.current = false;
    void restore(true);
  }, [restore]);
  const tabs = useCrossTabOwnership({
    ownsGame: () => !!c.lease && inGame.current,
    onPeerChange: () => {
      if (runner.isLocked() || c.pending) return;
      void restore();
    },
  });
  const { announce } = tabs;
  useStartSession({
    runtime,
    runner,
    inGame,
    resumeRequested,
    setApp,
    restore,
    cancelRestore,
    afterRun,
    announce,
    restartOnMount: options.restartOnMount,
  });
  // 페이지가 다시 보이면 저장소를 다시 읽는다. 저장 작업 중이면 끝난 뒤로 미룬다
  usePageResume(() => {
    if (runner.isLocked()) {
      resumeRequested.current = true;
      return;
    }
    resumeRequested.current = false;
    void restore(true);
  });
  const actions = localSessionActionsOf({
    controller: c,
    repo: runtime.repo,
    runner,
    inGame,
    pendingCommit,
    app,
    setApp,
    afterRun,
    announce,
    otherWindowOwnsGame: tabs.otherWindowOwnsGame,
    notify: options.notify,
    ask: options.ask,
    prepareCommand: options.prepareCommand,
    onRecover: options.onRecover,
  });
  return {
    app,
    generation: c.lease?.generation,
    repository: runtime.repo,
    isLocked: runner.isLocked,
    hasPending: () => !!c.pending,
    getSettings: () => c.state!.settings,
    restore,
    ...actions,
  };
}

// ─── 훅 ───

// 저장소에서 게임과 조작권 상태를 다시 읽어 화면 상태를 맞춘다. 더 새 복원이 시작되면 이전 결과를 버린다
function useRestore(runtime: Runtime, inGame: RefObject<boolean>, setApp: SetApp) {
  const restoreVersion = useRef(0);
  const c = runtime.controller;
  const restore = useCallback(
    async (reconnect = false) => {
      const version = ++restoreVersion.current;
      if (reconnect) runtime.repo.reconnect();
      setApp({ status: 'loading', error: '' });
      try {
        await c.refresh();
        if (version !== restoreVersion.current) return;
        setApp({ game: c.state, ...restoredStatusOf(!!c.pending, inGame.current, !!c.lease) });
      } catch {
        if (version === restoreVersion.current) setApp({ status: 'restoreError', error: '' });
      }
    },
    [c, runtime, inGame, setApp],
  );
  // 진행 중인 복원 작업을 무효화하고 취소한다
  const cancelRestore = useCallback(() => {
    restoreVersion.current++;
    c.cancelRefresh();
  }, [c]);
  return { restore, cancelRestore };
}

// 처음 그릴 때 저장된 게임을 읽거나, 복구용 새 시작이면 새 토너먼트로 다시 시작한다. 사라질 때 복원을 취소하고 저장소를 닫는다
function useStartSession(start: StartSession) {
  const { runtime, runner, inGame, resumeRequested, setApp, restore, cancelRestore } = start;
  const { afterRun, announce, restartOnMount } = start;
  useEffect(() => {
    const c = runtime.controller;
    if (restartOnMount)
      void runner.run(
        async () => {
          await c.restart(defaultSettings);
          inGame.current = true;
          setApp({ game: c.state, status: 'ready', home: false, error: '' });
          announce('changed');
        },
        { onError: () => setApp({ status: 'restoreError', error: '' }), onRelease: afterRun },
      );
    else void restore();
    return () => {
      resumeRequested.current = false;
      cancelRestore();
      runtime.repo.dispose();
    };
  }, [
    runtime,
    runner,
    inGame,
    resumeRequested,
    setApp,
    restore,
    cancelRestore,
    restartOnMount,
    afterRun,
    announce,
  ]);
}

// ─── 값 계산 ───

// 저장소와 컨트롤러를 만든다. 복구로 다시 그릴 때는 이전 화면 id와 조작권을 이어받는다
function createRuntime(lease: ControlLease | null, setApp: SetApp) {
  const repo = new LocalRepository(
    'poker-chip-manager',
    () => setApp({ status: 'restoreError', error: '이 앱이 열린 다른 창을 닫아 주세요.' }),
    () =>
      setApp({ status: 'restoreError', error: '저장에 문제가 생겼습니다. 앱을 다시 열어 주세요.' }),
  );
  const controller = new LocalController(repo, lease?.screenId ?? crypto.randomUUID());
  controller.lease = lease ? { ...lease } : null;
  return { repo, controller };
}

// ─── 타입 ───

type Runtime = ReturnType<typeof createRuntime>;
type SetApp = (update: Partial<AppState>) => void;

// 세션 시작 effect가 쓰는 값과 함수
type StartSession = {
  runtime: Runtime;
  runner: ReturnType<typeof createCommandRunner>;
  inGame: RefObject<boolean>;
  resumeRequested: RefObject<boolean>;
  setApp: SetApp;
  restore: (reconnect?: boolean) => Promise<void>;
  cancelRestore: () => void;
  afterRun: () => void;
  announce: (kind: 'changed' | 'control') => void;
  restartOnMount: boolean;
};

// 로컬 세션 훅이 받는 값
interface LocalSessionValues {
  restartOnMount: boolean;
  recoveryContext: { inGame: boolean; lease: ControlLease | null };
}

// 로컬 세션 훅이 복구·알림·확인·효과 준비에 쓰는 페이지 콜백
interface LocalSessionCallbacks {
  onRecover: (inGame: boolean, lease: ControlLease | null) => void;
  notify: (message: string) => void;
  // 지우기처럼 되돌릴 수 없는 단계를 확인받는다. 보여 주는 방식은 페이지가 정한다
  ask: (message: string) => Promise<boolean>;
  prepareCommand: (state: GameState, command: Request['command']) => (() => void) | null;
}
