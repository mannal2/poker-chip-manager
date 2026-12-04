import { useMemo, useState } from 'react';
import { useToast } from '../../../shared/hooks/useToast';
import {
  invalidButton,
  invalidChipSettings,
  renameError,
  type GameSettings,
  type SettingsValidation,
} from '../../../game/settings';
import { messageFor } from '../../gameplay/model/errorMessages';
import type { GameCommand, GameState } from '../../../game/types';
import { useSetupEditing } from '../../gameplay/hooks/useSetupEditing';
import type { GameCapabilities } from '../../gameplay/model/capabilities';
import type { GameSession, SetupControls } from '../../gameplay/session';
import { toGameState, viewSeatOf } from '../model/toGameState';
import { toServerCommands } from '../model/toServerCommands';
import { dockNoticeFor } from '../model/onlineNotices';
import type { RoomSnapshot } from '../api/types';
import type { OnlineController, OnlineView } from '../session/onlineController';

// 서버 스냅샷을 공통 화면의 세션과 준비 편집 조작으로 연결한다
export function useOnlineGameSession(view: OnlineView, controller: OnlineController) {
  const snapshot = view.snapshot!;
  const state = useMemo(() => toGameState(snapshot), [snapshot]);
  const toast = useToast();
  const commands = onlineCommandsOf(controller, toast.show);
  const selection = useSharedSettlement(view, controller, state, commands.guard);
  const editing = useSetupEditing({
    state,
    scope: `${state.tournamentId}:${snapshot.you.controlGeneration}`,
    viewSeat: viewSeatOf(snapshot),
    busy: busyOf(view),
    notify: toast.show,
    // 현재 연결과 조작권으로 준비 입력의 잠금 여부를 확인한다
    isLocked: () => commands.guard() !== null,
    // 서버에서 확정한 현재 준비 설정을 제공한다
    getSettings: () => state.settings,
    run: commands.run,
    dispatch: commands.dispatch,
  });
  const session = gameSessionOf(view, controller, state, commands, selection, toast.show);
  const setup: SetupControls = {
    ...editing,
    rename: commands.rename,
    validateSettings: validateOnlineSettings,
  };
  return { session, setup, toast, resetSelection: selection.reset };
}

// 서버가 관리하는 명단을 유지하면서 대기방 금액과 딜러 좌석만 검증한다
export function validateOnlineSettings(settings: GameSettings): SettingsValidation {
  if (invalidChipSettings(settings)) return { ok: false, code: 'INVALID_CHIP_SETTINGS' };
  if (invalidButton(settings.button, settings.names.length))
    return { ok: false, code: 'INVALID_SEATS' };
  return { ok: true, settings };
}

// ─── 정산 선택 ───

// 방장이 고른 승자를 서버 확정 전에도 바로 보여 주고, 범위가 바뀌거나 서버 초안이 따라오면 서버 값으로 돌아간다
function useSharedSettlement(
  view: OnlineView,
  controller: OnlineController,
  state: GameState,
  guard: () => string | null,
) {
  const snapshot = view.snapshot!;
  const scope = selectionScopeOf(state, snapshot);
  const [selection, setSelection] = useState<LocalSelection | null>(null);
  const authoritative = authoritativeSelectionOf(snapshot);
  // 제출 전 초안과 값이 같아도 새 버전이 확인되기 전에는 마지막 선택을 유지한다
  if (selection && selectionExpired(selection, scope, view, authoritative)) setSelection(null);

  // 칩 상태는 유지하고 방장의 최신 정산 선택만 즉시 표시하여 서버에 보낸다
  function onSelectionChange(value: Selection) {
    if (guard() || !controller.getView().snapshot!.you.capabilities.canSettle) return;
    setSelection({ scope, draftVersion: controller.getView().snapshot!.draftVersion, value });
    controller.sendDraft(value.potIndex, value.winners);
  }

  return {
    shared: selectionUsable(selection, scope, view) ? selection!.value : authoritative,
    onSelectionChange,
    // 외부 취소가 확정되면 방장이 보관한 정산 선택을 폐기한다
    reset: () => setSelection(null),
  };
}

// 보관한 선택을 버려야 하는지 판단한다. 범위·권한·연결이 바뀌었거나, 새 서버 초안이 같은 선택을 확정했을 때다
function selectionExpired(
  selection: LocalSelection,
  scope: string,
  view: OnlineView,
  authoritative: Selection,
) {
  const snapshot = view.snapshot!;
  return (
    selection.scope !== scope ||
    !snapshot.you.capabilities.canSettle ||
    !view.hasControl ||
    view.connection !== 'online' ||
    !!view.error ||
    (snapshot.draftVersion > selection.draftVersion &&
      sameSelection(selection.value, authoritative))
  );
}

// 보관한 선택을 화면에 보여 줄 수 있는지 판단한다
function selectionUsable(selection: LocalSelection | null, scope: string, view: OnlineView) {
  return (
    selection?.scope === scope &&
    view.snapshot!.you.capabilities.canSettle &&
    view.hasControl &&
    !view.error
  );
}

// 팟 위치와 팟별 승자 집합이 같은지 판단한다. 승자 순서는 따지지 않는다
function sameSelection(a: Selection, b: Selection) {
  return (
    a.potIndex === b.potIndex &&
    Object.keys({ ...a.winners, ...b.winners }).every(
      (id) => sortedKey(a.winners[id]) === sortedKey(b.winners[id]),
    )
  );
}

// 승자 목록을 순서와 무관하게 비교할 수 있는 문자열
function sortedKey(ids: string[] | undefined) {
  return [...(ids ?? [])].sort().join('\0');
}

// 서버가 확정한 정산 초안(없으면 빈 선택)
function authoritativeSelectionOf(snapshot: RoomSnapshot): Selection {
  return snapshot.settlementDraft ?? { winners: {}, potIndex: 0 };
}

// 선택을 이어서 써도 되는 범위: 토너먼트, 핸드, 단계, 방장, 조작 세대
function selectionScopeOf(state: GameState, snapshot: RoomSnapshot) {
  return `${state.tournamentId}:${state.hand?.id}:${state.hand?.phase}:${snapshot.hostId}:${snapshot.you.controlGeneration}`;
}

// ─── 명령 ───

// 최신 연결 상태를 확인한 뒤 실행하는 명령 묶음. 오래된 이벤트에서도 중복 명령을 막도록 컨트롤러의 현재 값을 읽는다
function onlineCommandsOf(controller: OnlineController, notify: (message: string) => void) {
  // 현재 컨트롤러 값으로 조작을 막을 이유를 찾는다
  const guard = () => blockedReasonOf(controller.getView());

  // 명령 실행 전에 최신 연결 상태를 확인한다
  async function run(action: () => Promise<void>) {
    const blocked = guard();
    if (blocked) return notify(blocked);
    await action();
  }

  // 공통 명령을 서버 요청 목록으로 변환하여 순차 전송한다
  async function dispatch(command: GameCommand) {
    const blocked = guard();
    if (blocked) {
      notify(blocked);
      return false;
    }
    return controller.send(toServerCommands(command, controller.getView().snapshot!));
  }

  // 이름 변경은 본인 카드만 서버에 직접 보내어 단독 대기방에서도 저장하고, 거절 이유는 바로 돌려준다
  function rename(id: string, name: string): boolean | string | Promise<boolean> {
    const current = controller.getView().snapshot!;
    // 조작이 막혔으면 편집 칸 아래에 막힌 이유를 띄운다
    const blocked = guard();
    if (blocked) return blocked;
    // 본인 카드가 아니거나 대기방이 아니면 예전처럼 편집을 닫는다
    if (!ownWaitingCard(current, id)) return Promise.resolve(false);
    const reason = renameError(name, otherParticipantNamesOf(current, id));
    if (reason) return messageFor(reason);
    return controller.send([{ type: 'RENAME', payload: { name }, handScoped: false }]);
  }

  return { guard, run, dispatch, rename };
}

// 연결이 끊겼거나, 조작권이 없거나, 처리 중이면 그 이유
function blockedReasonOf(view: OnlineView) {
  if (view.connection !== 'online') return '연결이 끊겼습니다.';
  if (!view.hasControl) return '다른 화면에서 조작 중입니다.';
  if (view.pending) return '처리 중입니다. 잠시만 기다려 주세요.';
  return null;
}

// ─── 세션 ───

// 공통 게임 화면에 넘길 온라인 세션
function gameSessionOf(
  view: OnlineView,
  controller: OnlineController,
  state: GameState,
  commands: OnlineCommands,
  selection: SharedSettlement,
  notify: (message: string) => void,
): GameSession {
  const snapshot = view.snapshot!;
  return {
    boardReveal: { version: snapshot.stateVersion, from: view.effectsFromVersion ?? null },
    state,
    sharedSelection: selection.shared,
    onSelectionChange: selection.onSelectionChange,
    busy: busyOf(view),
    capabilities: snapshot.you.capabilities,
    legal: snapshot.legal,
    scope: snapshot.you.controlGeneration,
    viewSeat: viewSeatOf(snapshot),
    guard: commands.guard,
    run: commands.run,
    dispatch: commands.dispatch,
    notify,
    // 대기방의 본인 이름만 편집하도록 허용한다
    canRename: (id) => ownWaitingCard(snapshot, id),
    disconnectedIds: disconnectedIdsOf(snapshot),
    dockNotice: dockNoticeFor(snapshot, snapshot.you.participantId),
    hostPlayerId: hostPlayerIdOf(snapshot),
    denied: deniedMessageOf,
    // 현재 방의 서버 기록을 공통 기록 화면에 제공한다
    loadEvents: (tournamentId, after, limit) => controller.loadEvents(tournamentId, after, limit),
  };
}

// 처리 중이거나, 연결이 끊겼거나, 조작권이 없으면 입력을 잠근다
function busyOf(view: OnlineView) {
  return view.pending || view.connection !== 'online' || !view.hasControl;
}

// 대기방에서 본인 카드인지 판단한다
function ownWaitingCard(snapshot: RoomSnapshot, id: string) {
  return snapshot.roomPhase === 'WAITING' && id === snapshot.you.participantId;
}

// 이름을 바꿀 본인을 뺀 다른 참가자 이름
function otherParticipantNamesOf(snapshot: RoomSnapshot, id: string) {
  return snapshot.participants.filter((p) => p.participantId !== id).map((p) => p.name);
}

// 연결이 끊긴 참가자의 카드 id(게임 중이면 플레이어 id, 아니면 참가자 id)
function disconnectedIdsOf(snapshot: RoomSnapshot) {
  return new Set(
    snapshot.participants.filter((p) => !p.connected).map((p) => p.playerId ?? p.participantId),
  );
}

// 방장 표시를 붙일 카드 id. 게임 중이면 방장의 플레이어 id, 대기방이면 참가자 id다
function hostPlayerIdOf(snapshot: RoomSnapshot) {
  if (!snapshot.game) return snapshot.hostId;
  return (
    snapshot.participants.find((p) => p.participantId === snapshot.hostId)?.playerId ?? undefined
  );
}

// 부족한 권한에 맞는 화면 안내를 반환한다
function deniedMessageOf(need: keyof GameCapabilities) {
  if (need === 'canAct') return '내 차례가 아닙니다.';
  if (need === 'canUndo') return '방장만 취소할 수 있습니다.';
  return '방장만 조작할 수 있습니다.';
}

// ─── 타입 ───

type Selection = NonNullable<GameSession['sharedSelection']>;
// 이 화면이 보관한 정산 선택과 그 선택을 만든 범위·서버 초안 버전
type LocalSelection = { scope: string; draftVersion: number; value: Selection };
type OnlineCommands = ReturnType<typeof onlineCommandsOf>;
type SharedSettlement = ReturnType<typeof useSharedSettlement>;
