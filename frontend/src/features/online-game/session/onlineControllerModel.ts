import { messageFor } from '../../gameplay/model/errorMessages';
import { ApiOpenError, type ApiResult } from '../api/client';
import {
  isOlderSnapshot,
  type BuyInStatus,
  type RecoveryStatus,
  type RoomSnapshot,
  type ServerCommand,
  type SnapshotMessage,
} from '../api/types';
import type { FinalMessage } from '../realtime/roomSocket';

// 온라인 컨트롤러가 쓰는 판단·문구·요청 본문 계산. 상태를 바꾸지 않는 순수 함수만 둔다

// ─── 입장 ───

// 서버 거절 코드가 가리키는 입장 칸을 찾고 칸과 무관하면 null을 돌려준다
export function entryErrorField(code: string | undefined): EntryField | null {
  if (code === 'INVALID_NAME' || code === 'DUPLICATE_NAME' || code === 'RECOVERY_TARGET_NOT_FOUND')
    return 'name';
  return code === 'ROOM_NOT_FOUND' ? 'code' : null;
}

// 서버가 생성하는 방 코드와 같은 문자 집합과 길이인지 판단한다
export function validRoomCode(code: string) {
  return /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/i.test(code.trim());
}

// 세션 준비가 실패했을 때의 단계와 오류. 프로토콜이 맞지 않으면 호환되지 않음 단계로 간다
export function openFailureOf(failure: unknown) {
  const code =
    failure instanceof ApiOpenError && 'code' in failure.result ? failure.result.code : undefined;
  return {
    phase: code === 'PROTOCOL_INCOMPATIBLE' ? ('incompatible' as const) : ('entry' as const),
    error: code ? messageFor(code) : CONNECTION_ERROR,
  };
}

// 입장·복구·바이인 요청인지 판단한다
export function isEntering(kind: RequestKind) {
  return kind === 'entry' || kind === 'recovery' || kind === 'buyIn';
}

// 처리되지 않고 거절된 요청의 오류 문구. 복구 대상 없음과 바이인 이름 중복은 입장 화면에 맞는 문구를 쓴다
export function requestFailureMessageOf(request: Request, code: string | undefined) {
  if (request.kind === 'recovery' && code === 'RECOVERY_TARGET_NOT_FOUND')
    return `이 방에 '${String(request.body.name)}' 플레이어가 없습니다.`;
  if (request.kind === 'buyIn' && code === 'DUPLICATE_NAME') return BUY_IN_DUPLICATE_NAME;
  return messageFor(code);
}

// 복구 신청이 끝났을 때의 안내
export const RECOVERY_END_REASONS: Record<
  Exclude<RecoveryStatus['status'], 'PENDING' | 'APPROVED'>,
  string
> = {
  REJECTED: '방장이 복구 신청을 거절했습니다.',
  EXPIRED: '복구 신청이 만료되었습니다.',
  SUPERSEDED: '더 최근에 보낸 복구 신청이 있어 이 신청은 취소되었습니다.',
};

// 바이인 신청이 끝났을 때의 안내
export const BUY_IN_END_REASONS: Record<
  Exclude<BuyInStatus['status'], 'PENDING' | 'APPROVED'>,
  string
> = {
  REJECTED: '방장이 바이인 신청을 거절했습니다.',
  EXPIRED: '바이인 신청이 만료되었습니다.',
  SUPERSEDED: '이 신청으로는 더 이상 자리에 앉을 수 없습니다.',
};

// ─── 요청 ───

// 최신 상태의 식별자와 조작 세대로 서버 명령 본문을 만든다
export function commandBodyOf(
  state: RoomSnapshot,
  command: ServerCommand,
  sequence: number,
  controlGeneration: number | null,
): Record<string, unknown> {
  return {
    protocolVersion: 1,
    requestId: crypto.randomUUID(),
    sequence,
    controlGeneration,
    expectedStateVersion: state.stateVersion,
    tournamentId: state.tournamentId,
    ...(command.handScoped ? { handId: state.game?.hand?.id ?? null } : {}),
    type: command.type,
    ...(command.payload ? { payload: structuredClone(command.payload) } : {}),
  };
}

// 방이 이미 사라져 원장 조회가 404인 나가기 요청은 나가기가 끝난 것으로 본다
export function leaveAlreadyDone(result: ApiResult<unknown>, request: Request) {
  return (
    !result.ok &&
    !('unknown' in result) &&
    result.status === 404 &&
    result.code === 'ROOM_NOT_FOUND' &&
    request.body.type === 'LEAVE'
  );
}

// 원장에 요청이 없으면 아직 접수되지 않은 것이라 같은 본문으로 다시 보낸다
export function requestNotFound(result: ApiResult<unknown>) {
  return !result.ok && !('unknown' in result) && result.code === 'REQUEST_NOT_FOUND';
}

// 방이나 세션이 사라졌음을 뜻하는 거절 코드인지 판단한다
export function isLostRoom(code: string | undefined) {
  return LOST_ROOM_CODES.includes(code ?? '');
}

// 순번 오류처럼 서버와 다시 동기화하고 조작권을 다시 받아야 하는 거절 코드인지 판단한다
export function needsResync(code: string | undefined) {
  return ['SEQUENCE_GAP', 'REQUEST_CONFLICT', 'RESULT_EXPIRED'].includes(code ?? '');
}

// ─── 상태 적용 ───

// 같은 자리의 더 낮은 조작 세대이거나 같은 토너먼트의 더 오래된 상태면 적용하지 않는다
export function outdatedSnapshot(previous: RoomSnapshot | null, next: RoomSnapshot, same: boolean) {
  if (
    previous?.roomId === next.roomId &&
    previous.you.participantId === next.you.participantId &&
    previous.you.controlGeneration > next.you.controlGeneration
  )
    return true;
  return !!previous && same && isOlderSnapshot(next, previous);
}

// 상태 버전과 초안 버전이 그대로인, 이벤트만 늦게 도착한 같은 상태인지 판단한다
export function sameVersionMessage(
  previous: RoomSnapshot | null,
  next: RoomSnapshot,
  message: SnapshotMessage | undefined,
  same: boolean,
): message is SnapshotMessage {
  return (
    !!previous &&
    same &&
    !!message &&
    next.stateVersion === previous.stateVersion &&
    next.draftVersion === previous.draftVersion &&
    message.previousVersion !== null
  );
}

// 바로 앞 버전에서 이어지는 소켓 상태인지 판단한다. 이어질 때만 칩 효과를 재생한다
export function continuousMessage(
  previous: RoomSnapshot | null,
  next: RoomSnapshot,
  message: SnapshotMessage | undefined,
  same: boolean,
) {
  return (
    !!previous &&
    same &&
    message?.previousVersion === previous.stateVersion &&
    next.stateVersion > previous.stateVersion
  );
}

// 되돌리기 이벤트가 있는지 판단한다. 되돌리기는 칩 효과를 재생하지 않는다
export function hasUndo(events: { type: string }[]) {
  return events.some((event) => event.type === 'UNDO');
}

// 최종 메시지에 맞는 종료 단계
export function finalPhaseOf(type: FinalMessage) {
  if (type === 'ROOM_GONE') return 'gone' as const;
  return type === 'ACCESS_REVOKED' ? ('revoked' as const) : ('incompatible' as const);
}

// ─── 상수 ───

export const CONNECTION_ERROR = '서버에 연결하지 못했습니다. 연결 상태를 확인해 주세요.';
export const UNKNOWN_RESULT = '요청 결과를 확인하지 못했습니다. 다시 확인해 주세요.';
export const TOO_MANY_SCREENS = '지금은 서버 연결이 많습니다. 잠시 후 자동으로 다시 연결합니다.';
export const BUY_IN_CANCELLED = '바이인이 취소되었습니다.';
// 요청 종류별로 입장 중 보여 줄 단계
export const PHASES = { entry: 'joining', recovery: 'recovering', buyIn: 'buying-in' } as const;
// 세션 갱신 주기(6시간)
export const SESSION_REFRESH_MS = 6 * 60 * 60 * 1000;
const LOST_ROOM_CODES = ['NO_SESSION', 'ROOM_NOT_FOUND'];
const BUY_IN_DUPLICATE_NAME =
  '같은 이름의 플레이어가 있습니다. 기기를 바꾸셨다면 복구를 신청해 주세요.';

// ─── 타입 ───

// 입장 화면에서 오류를 묶을 수 있는 입력 칸
export type EntryField = 'name' | 'code';
// 요청 종류: 입장, 복구 신청, 바이인 신청, 조작권, 게임 명령
export type RequestKind = 'entry' | 'recovery' | 'buyIn' | 'control' | 'command';
// 결과를 확인할 때까지 보관하는 요청
export type Request = {
  path: string;
  body: Record<string, unknown>;
  kind: RequestKind;
  draft: boolean;
  scopeRevision?: number;
  unresolved?: boolean;
  limited?: boolean;
};
