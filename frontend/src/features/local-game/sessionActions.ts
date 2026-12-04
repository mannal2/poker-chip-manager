import type { RefObject } from 'react';
import { defaultSettings } from '../../game/settings';
import type { GameSettings } from '../../game/settings';
import type { GameState } from '../../game/types';
import { messageFor } from '../gameplay/model/errorMessages';
import type { createCommandRunner } from '../../shared/async/commandRunner';
import type { LocalController } from './storage/controller';
import type { LocalRepository } from './storage/repository';
import type { ControlLease, DispatchResult, Request } from './storage/types';
import type { AppState } from './model/appState';
import {
  SAVING_MESSAGE,
  UNKNOWN_SAVE_MESSAGE,
  controlStatusOf,
  dispatchedStatusOf,
  retriedStatusOf,
} from './model/sessionStatus';

// 로컬 세션 화면이 부르는 저장·재시도·진입·나가기 동작 묶음
export function localSessionActionsOf(ctx: LocalSessionContext) {
  return {
    restartAfterFailure: () => restartAfterFailure(ctx),
    dispatch: (command: Request['command']) => dispatchCommand(ctx, command),
    run: (action: () => Promise<void>) => runSaving(ctx, action),
    continueGame: () => continueGame(ctx),
    enterLocalGame: () => enterLocalGame(ctx),
    newGame: (onPrepared: () => void) => newGame(ctx, onPrepared),
    retryStorage: (onUndoApplied: () => void) => retryStorage(ctx, onUndoApplied),
    goHome: (onLeave: () => void) => goHome(ctx, onLeave),
  };
}

// ─── 실행과 저장 ───

// 저장 작업을 한 번에 하나씩 실행하고, 시작 시 저장 중 상태로, 실패 시 저장 오류 상태로 전환한다
async function runSaving(ctx: LocalSessionContext, action: () => Promise<void>) {
  await ctx.runner.run(action, {
    onBusy: () => ctx.notify(SAVING_MESSAGE),
    onStart: () => ctx.setApp({ status: 'saving' }),
    onError: () =>
      ctx.setApp({
        status: 'storageError',
        error: '저장하지 못했습니다. 다시 시도를 눌러 주세요.',
      }),
    onRelease: ctx.afterRun,
  });
}

// 명령을 저장소에 보내고 결과에 맞춰 화면 상태와 오류를 갱신한다. 저장되면 다른 탭에 알린다
async function dispatchCommand(ctx: LocalSessionContext, command: Request['command']) {
  const c = ctx.controller;
  const confirm = c.state ? ctx.prepareCommand(c.state, command) : null;
  const result = await c.dispatch(command);
  ctx.pendingCommit.current =
    result.status === 'UNKNOWN' ? { requestId: result.requestId, confirm } : null;
  if (!c.lease) {
    ctx.setApp({ game: c.state, ...controlStatusOf(false) });
    return false;
  }
  if (result.status === 'UNKNOWN') {
    ctx.setApp({ status: 'storageError', error: UNKNOWN_SAVE_MESSAGE });
    return false;
  }
  ctx.setApp({ game: c.state, ...dispatchedStatusOf(!!c.lease, result) });
  if (result.status === 'REJECTED') {
    ctx.notify(messageFor(result.reason));
    return false;
  }
  if (savedAsReturned(result)) confirm?.();
  ctx.announce('changed');
  return true;
}

// 저장 결과가 불명확한 요청을 같은 요청으로 재시도하거나, 남은 요청이 없으면 상태를 다시 읽는다
async function retryStorage(ctx: LocalSessionContext, onUndoApplied: () => void) {
  await runSaving(ctx, async () => {
    ctx.repo.reconnect();
    if (ctx.controller.pending) await retryPending(ctx, onUndoApplied);
    else await refreshAfterRetry(ctx);
  });
}

// 보관한 요청을 다시 보낸다. 같은 요청이 저장됐으면 미뤄 둔 효과를 확인하고, 되돌리기가 저장됐으면 알린다
async function retryPending(ctx: LocalSessionContext, onUndoApplied: () => void) {
  const c = ctx.controller;
  const command = c.pending!.command;
  const r = await c.retry();
  const commit = ctx.pendingCommit.current;
  if (commit?.requestId === r.requestId && r.status === 'APPLIED' && savedAsReturned(r))
    commit.confirm?.();
  if (r.status !== 'UNKNOWN') ctx.pendingCommit.current = null;
  if (r.status === 'APPLIED' && command.type === 'UNDO') onUndoApplied();
  ctx.setApp({ game: c.state, ...retriedStatusOf(!!c.lease, r) });
  ctx.announce('changed');
}

// 재시도할 요청이 없으면 저장소를 다시 읽어 화면을 맞춘다
async function refreshAfterRetry(ctx: LocalSessionContext) {
  const c = ctx.controller;
  await c.refresh();
  ctx.setApp({ game: c.state, ...controlStatusOf(!!c.lease) });
}

// ─── 진입과 교체 ───

// 조작권을 잃은 창에서 조작권을 다시 가져와 게임을 이어간다
async function continueGame(ctx: LocalSessionContext) {
  if (!ctx.runner.isLocked()) await runSaving(ctx, () => activateLocal(ctx));
}

// 홈에서 게임에 진입할 때 다른 창이 조작 중이면 인수 안내를 표시하고, 그렇지 않으면 이 창이 조작권을 얻는다
async function enterLocalGame(ctx: LocalSessionContext) {
  await runSaving(ctx, async () => {
    const c = ctx.controller;
    await c.refresh();
    if (await otherWindowOwnsGame(ctx)) {
      ctx.inGame.current = true;
      ctx.setApp({ game: c.state, home: false, ...controlStatusOf(false) });
      return;
    }
    await activateLocal(ctx);
  });
}

// 조작권을 얻고 저장된 게임이 없으면 새로 만든 뒤 게임 화면으로 들어간다
async function activateLocal(ctx: LocalSessionContext) {
  const c = ctx.controller;
  await c.takeControl();
  if (!c.state) await createSavedGame(ctx);
  ctx.inGame.current = true;
  ctx.setApp({ game: c.state, status: 'ready', home: false, error: '' });
  ctx.announce('control');
}

// 확인을 받은 뒤 현재 토너먼트를 새 토너먼트로 교체한다. 저장이 막혀 있으면 복구용 새 시작을 묻는다
async function newGame(ctx: LocalSessionContext, onPrepared: () => void) {
  if (ctx.runner.isLocked() || ctx.controller.pending) return restartAfterFailure(ctx);
  const shown = ctx.app.game;
  if (shown && !(await ctx.ask('현재 토너먼트와 전체 기록을 삭제하고 새 토너먼트를 준비할까요?')))
    return;
  await runSaving(ctx, async () => {
    const c = ctx.controller;
    await c.takeControl();
    if (c.state && c.state.tournamentId !== shown?.tournamentId && !(await confirmReplace(ctx))) {
      ctx.setApp({ game: c.state, ...controlStatusOf(!!c.lease) });
      ctx.announce('control');
      return;
    }
    if (!c.state) {
      await createSavedGame(ctx);
      ctx.setApp({ game: c.state, status: 'ready', home: false, error: '' });
    } else if (
      await dispatchCommand(ctx, {
        type: 'NEW_TOURNAMENT',
        settings: freshSettingsOf(c.state.settings),
      })
    )
      ctx.setApp({ home: false });
    onPrepared();
    ctx.announce('changed');
  });
}

// 복구 불가 상태에서 확인을 받은 뒤 새 토너먼트로 다시 시작한다
async function restartAfterFailure(ctx: LocalSessionContext) {
  if (await ctx.ask('현재 토너먼트와 전체 기록을 삭제하고 새 토너먼트를 시작할까요?'))
    ctx.onRecover(ctx.inGame.current, ctx.controller.lease);
}

// 다른 화면이 새 토너먼트를 저장했을 때 현재 게임을 지우고 교체할지 묻는다
function confirmReplace(ctx: LocalSessionContext) {
  return ctx.ask(
    '다른 화면에서 새 토너먼트가 저장되었습니다. 현재 게임과 기록을 삭제하고 교체할까요?',
  );
}

// 기본 설정으로 게임을 저장소에 만들고 다시 읽는다
async function createSavedGame(ctx: LocalSessionContext) {
  await ctx.repo.initialize(defaultSettings, ctx.controller.lease!);
  await ctx.controller.refresh();
}

// 이 창에 조작권이 없을 때 다른 창이 게임을 소유 중인지 확인한다
async function otherWindowOwnsGame(ctx: LocalSessionContext) {
  if (ctx.controller.lease) return false;
  return ctx.otherWindowOwnsGame();
}

// ─── 나가기 ───

// 저장이 끝난 상태에서 홈 화면으로 나간다. 저장 중이면 기다려 달라고 알린다
function goHome(ctx: LocalSessionContext, onLeave: () => void) {
  if (
    ['ready', 'controlLost'].includes(ctx.app.status) &&
    !ctx.runner.isLocked() &&
    !ctx.controller.pending
  ) {
    ctx.inGame.current = false;
    onLeave();
    ctx.setApp({ home: true, status: 'ready', error: '' });
    return true;
  }
  ctx.notify(SAVING_MESSAGE);
  return false;
}

// ─── 값 계산 ───

// 결과가 돌려준 상태가 저장된 버전과 같은지. 같을 때만 미뤄 둔 효과를 확정한다
function savedAsReturned(result: DispatchResult) {
  return result.resultVersion === result.state?.version;
}

// 새 토너먼트 설정. 칩과 블라인드는 유지하고 이름과 첫 딜러는 기본값으로 되돌린다
function freshSettingsOf(settings: GameSettings): GameSettings {
  return { ...settings, names: [...defaultSettings.names], button: -1 };
}

// ─── 타입 ───

// 결과가 불명확한 요청과, 저장이 확인되면 실행할 효과
export type PendingCommit = { requestId: string; confirm: (() => void) | null };

// 동작 함수들이 함께 쓰는 저장소 연결, 실행 잠금, 화면 상태, 페이지 콜백
export type LocalSessionContext = {
  controller: LocalController;
  repo: LocalRepository;
  runner: ReturnType<typeof createCommandRunner>;
  inGame: RefObject<boolean>;
  pendingCommit: RefObject<PendingCommit | null>;
  app: AppState;
  setApp: (update: Partial<AppState>) => void;
  afterRun: () => void;
  announce: (kind: 'changed' | 'control') => void;
  otherWindowOwnsGame: () => Promise<boolean>;
  notify: (message: string) => void;
  ask: (message: string) => Promise<boolean>;
  prepareCommand: (state: GameState, command: Request['command']) => (() => void) | null;
  onRecover: (inGame: boolean, lease: ControlLease | null) => void;
};
