import { useRef, useState } from 'react';
import { renameError, validateSettings, type GameSettings } from '../../../game/settings';
import type { GameCommand, GameState } from '../../../game/types';
import { useSeatDrag } from './useSeatDrag';
import { messageFor } from '../model/errorMessages';

// 좌석 순서, 이름, 첫 딜러, 설정 저장, 시작을 다루는 설정 편집 훅. 두 모드가 함께 쓴다
export function useSetupEditing(options: SetupEditingValues & SetupEditingCallbacks) {
  const { state: s, scope } = options;
  const names = useNameEditing(scope);
  const saveSettings = (settings: GameSettings, order?: string[]) =>
    saveSetup(options, settings, order);
  const drag = useSeatDrag(
    s?.players.map((p) => p.id) ?? [],
    !options.busy && s?.status === 'setup' && !names.editing,
    options.viewSeat,
    (order) => {
      if (s) saveSettings(reorderedSettingsOf(s, order), order);
    },
    (id) => {
      if (s) saveSettings(settingsWithButtonOf(s, id));
    },
    () => names.finishCurrent() ?? Promise.resolve(!options.busy && !options.isLocked()),
  );
  return {
    scope,
    drag,
    saveSettings,
    onNameEditing: names.onNameEditing,
    rename:
      s?.status === 'setup'
        ? (id: string, name: string) => renamePlayer(options, s, id, name)
        : undefined,
    start: (settings: GameSettings) => startTournament(options, names.editing, settings),
    clearEditing: names.clear,
  };
}

// ─── 이름 편집 상태 ───

// 이 편집 범위에서 이름을 고치는 중인 카드와, 그 편집을 마치는 함수를 기억한다
function useNameEditing(scope: string) {
  const [renameId, setRenameId] = useState('');
  const finishName = useRef<{ key: string; finish: () => Promise<boolean> } | null>(null);

  // 이름 편집 시작/종료 상태를 기록한다. 끝날 때는 지금 기억한 카드의 편집일 때만 지운다
  function onNameEditing(id: string, editing: boolean, finish?: () => Promise<boolean>) {
    const key = scope + ':' + id;
    if (editing) {
      finishName.current = { key, finish: finish! };
      setRenameId(key);
    } else if (finishName.current?.key === key) {
      finishName.current = null;
      setRenameId('');
    }
  }

  // 이 편집 범위의 이름 편집이 열려 있으면 마치고 저장 결과를, 없으면 null을 돌려준다
  function finishCurrent() {
    const editor = finishName.current;
    return editor?.key.startsWith(scope + ':') ? editor.finish() : null;
  }

  return {
    editing: renameId.startsWith(scope + ':'),
    onNameEditing,
    finishCurrent,
    // 이름 편집 상태를 해제한다
    clear: () => setRenameId(''),
  };
}

// ─── 동작 ───

// 설정을 저장하는 명령을 실행하고, 좌석 순서가 전달되면 함께 저장한다
function saveSetup(
  options: SetupEditingValues & SetupEditingCallbacks,
  settings: GameSettings,
  order?: string[],
) {
  if (options.busy) return options.notify(BUSY_MESSAGE);
  void options.run(async () => {
    await options.dispatch({ type: 'SETUP_UPDATE', settings, order });
  });
}

// 한 플레이어의 이름을 바꾼다. 규칙에 맞지 않으면 이유 문구를, 저장할 수 없으면 false를, 바뀐 것이 없으면 true를 돌려준다
function renamePlayer(
  options: SetupEditingValues & SetupEditingCallbacks,
  s: GameState,
  id: string,
  name: string,
) {
  if (options.busy || options.isLocked()) return false;
  const reason = renameError(name, otherNamesOf(s, id));
  if (reason) return messageFor(reason);
  const v = validateSettings(renamedSettingsOf(s, id, name));
  if (!v.ok) {
    options.notify(messageFor(v.code));
    return false;
  }
  if (sameSettings(v.settings, s.settings)) return true;
  return dispatchSaved(options, { type: 'SETUP_UPDATE', settings: v.settings });
}

// 설정을 검증하고 필요하면 저장한 뒤 토너먼트를 시작한다
function startTournament(
  options: SetupEditingValues & SetupEditingCallbacks,
  editingName: boolean,
  settings: GameSettings,
) {
  if (editingName) return options.notify('이름 입력을 먼저 마쳐 주세요.');
  if (options.busy) return options.notify(BUSY_MESSAGE);
  const v = validateSettings(settings);
  if (!v.ok) return options.notify(messageFor(v.code));
  if (settings.button < 0) return options.notify('첫 딜러로 시작할 플레이어 카드를 선택하세요.');
  void options.run(async () => {
    if (
      !sameSettings(settings, options.getSettings()) &&
      !(await options.dispatch({ type: 'SETUP_UPDATE', settings }))
    )
      return;
    await options.dispatch({ type: 'START_TOURNAMENT' });
  });
}

// 명령을 실행 순서에 맞춰 보내고 저장됐는지 돌려준다
async function dispatchSaved(options: SetupEditingCallbacks, command: GameCommand) {
  let saved = false;
  await options.run(async () => {
    saved = await options.dispatch(command);
  });
  return saved;
}

// ─── 값 계산 ───

// 좌석을 새 순서로 바꾼 설정. 첫 딜러는 같은 플레이어를 따라간다
function reorderedSettingsOf(s: GameState, order: string[]): GameSettings {
  const players = order.map((id) => s.players.find((p) => p.id === id)!);
  const buttonId = s.players[s.settings.button]?.id;
  return {
    ...s.settings,
    names: players.map((p) => p.name),
    button: buttonId ? order.indexOf(buttonId) : -1,
  };
}

// 고른 플레이어를 첫 딜러로 지정한 설정
function settingsWithButtonOf(s: GameState, id: string): GameSettings {
  return { ...s.settings, button: s.players.findIndex((p) => p.id === id) };
}

// 한 플레이어의 이름만 바꾼 설정
function renamedSettingsOf(s: GameState, id: string, name: string): GameSettings {
  return { ...s.settings, names: s.players.map((p) => (p.id === id ? name : p.name)) };
}

// 이름을 바꿀 플레이어를 뺀 나머지 이름
function otherNamesOf(s: GameState, id: string) {
  return s.players.filter((p) => p.id !== id).map((p) => p.name);
}

// 두 설정이 같은 값인지 판단한다
function sameSettings(a: GameSettings, b: GameSettings) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ─── 상수 ───

const BUSY_MESSAGE = '처리 중입니다. 잠시만 기다려 주세요.';

// ─── 타입 ───

// 설정 편집 훅이 받는 값
interface SetupEditingValues {
  state: GameState | null;
  // 호출하는 쪽의 편집 범위 키(로컬은 토너먼트와 조작 세대)
  scope: string;
  // 화면 아래쪽에 그리는 좌석. 놓은 위치가 보이는 자리에 떨어지게 한다
  viewSeat: number;
  busy: boolean;
}

// 설정 편집 훅이 알림·잠금 확인·명령 실행에 쓰는 함수
interface SetupEditingCallbacks {
  notify: (message: string) => void;
  isLocked: () => boolean;
  getSettings: () => GameSettings;
  run: (action: () => Promise<void>) => Promise<void>;
  dispatch: (command: GameCommand) => Promise<boolean>;
}
