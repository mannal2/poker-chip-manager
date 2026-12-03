import { messageFor } from '../../gameplay/model/errorMessages';
import type { DispatchResult } from '../storage/types';
import type { AppState } from './appState';

// 저장·복원 결과에 따라 로컬 화면에 보여 줄 진행 상태와 오류 문구를 정한다

// 조작권이 있으면 준비 상태, 없으면 다른 창이 게임을 열었다는 안내
export function controlStatusOf(hasLease: boolean): ScreenStatus {
  return hasLease
    ? { status: 'ready', error: '' }
    : { status: 'controlLost', error: CONTROL_LOST_MESSAGE };
}

// 저장소를 다시 읽은 뒤의 상태. 저장 결과가 불명확하면 재시도를 안내하고, 게임 중인데 조작권이 없으면 다른 창 안내를 띄운다
export function restoredStatusOf(
  pending: boolean,
  inGame: boolean,
  hasLease: boolean,
): ScreenStatus {
  if (pending) return { status: 'storageError', error: UNKNOWN_SAVE_MESSAGE };
  return controlStatusOf(!inGame || hasLease);
}

// 명령 저장이 끝난 뒤의 상태. 조작권을 잃어 거절됐으면 그 이유를 띄운다
export function dispatchedStatusOf(hasLease: boolean, result: DispatchResult): ScreenStatus {
  return {
    status: hasLease ? 'ready' : 'controlLost',
    error: result.reason === 'CONTROL_LOST' ? messageFor('CONTROL_LOST') : '',
  };
}

// 저장 재시도 뒤의 상태. 조작권이 없으면 다른 창 안내, 여전히 불명확하면 그 이유를 띄운다
export function retriedStatusOf(hasLease: boolean, result: DispatchResult): ScreenStatus {
  if (!hasLease) return controlStatusOf(false);
  if (result.status !== 'UNKNOWN') return { status: 'ready', error: '' };
  return { status: 'storageError', error: result.reason ? messageFor(result.reason) : '저장 실패' };
}

// 다른 창이 같은 게임을 열어 조작권을 잃었다는 안내
export const CONTROL_LOST_MESSAGE = '다른 창에서 이 게임을 열었습니다.';
// 저장됐는지 확인하지 못했다는 안내
export const UNKNOWN_SAVE_MESSAGE = '저장됐는지 확인하지 못했습니다. 다시 시도를 눌러 주세요.';
// 저장 작업이 끝나기를 기다려 달라는 안내
export const SAVING_MESSAGE = '저장 중입니다. 잠시만 기다려 주세요.';

// 화면 상태 중 진행 상태와 오류 문구
type ScreenStatus = Pick<AppState, 'status' | 'error'>;
