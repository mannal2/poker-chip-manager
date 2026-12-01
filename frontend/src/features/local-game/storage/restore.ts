import type { StoredGame } from './types';
import { assertInvariants } from '../../../game/invariants';
import { validateSettings, validChips } from '../../../game/settings';
import type { GameState, Hand } from '../../../game/types';

// 저장된 게임의 형식, 설정, 핸드, 취소 스냅샷이 손상되지 않았는지 검증한다
export function validateStored(value: StoredGame): void {
  ensure(
    value.schemaVersion === 1,
    '지원하지 않는 저장 형식입니다. 원본을 보존하며 쓰기를 차단합니다.',
  );
  ensure(value.rulesVersion === 1, '지원하지 않는 게임 규칙입니다. 호환되는 앱으로 열어 주세요.');
  const s = value.state;
  const boughtIn = boughtInOf(s);
  ensure(!!s && validIdentity(s, value.eventSequence), '저장 식별자·기록 경계가 손상되었습니다.');
  ensure(validSettingsShape(s, boughtIn), '저장 설정이 손상되었습니다.');
  ensure(totalsMatch(s, boughtIn), '저장 설정·참가자·총량이 일치하지 않습니다.');
  ensure(validPendingBlinds(s), '블라인드 예약이 손상되었습니다.');
  ensure(s.status !== 'setup' || untouchedSetup(s), '준비 상태가 손상되었습니다.');
  ensure(s.players.every(validPlayerShape), '저장 참가자 정보가 손상되었습니다.');
  ensure(validSetupOrder(s, boughtIn), '저장 참가자 추가 순서가 손상되었습니다.');
  ensure(s.status === 'setup' || !(s.settings.button < 0), '딜러 설정이 손상되었습니다.');
  ensure(s.status === 'setup' || !!s.hand, '핸드 정보가 없습니다.');
  if (s.hand) ensure(validHand(s, s.hand), '저장 핸드 정보가 손상되었습니다.');
  assertInvariants(s);
  if (s.undo) validateUndo(value, s, s.undo);
}

// ─── 게임 전체 검사 ───

// 바이인한 게임인지 판단한다. 바이인한 게임은 참가자 수와 총량이 시작 설정보다 늘어나므로 시작 설정과 맞추지 않는다
function boughtInOf(s: GameState | undefined) {
  return (
    !!s &&
    (!!s.formerPlayers?.length ||
      (Array.isArray(s.players) && s.players.some((p) => p.entry !== undefined)))
  );
}

// 토너먼트 id, 상태 버전, 이벤트 순번이 올바른 값인지 판단한다
function validIdentity(s: GameState, eventSequence: number) {
  return (
    typeof s.tournamentId === 'string' &&
    !!s.tournamentId &&
    validCount(s.version) &&
    validCount(eventSequence)
  );
}

// 상태 이름, 참가자 수, 설정이 올바르고, 바이인 전이면 참가자 수가 설정 이름 수와 같은지 판단한다
function validSettingsShape(s: GameState, boughtIn: boolean) {
  return (
    STATUSES.includes(s.status) &&
    Array.isArray(s.players) &&
    s.players.length >= MIN_PLAYERS &&
    s.players.length <= MAX_PLAYERS &&
    validateSettings(s.settings).ok &&
    (boughtIn || s.players.length === s.settings.names.length)
  );
}

// 칩 총량과 참가자가 설정과 맞는지 판단한다. 바이인한 게임은 총량이 시작 칩의 배수이고 최소 인원분 이상이며 살아 있는 이름이 겹치지 않아야 한다
function totalsMatch(s: GameState, boughtIn: boolean) {
  const { initial, names } = s.settings;
  if (boughtIn)
    return (
      s.initialTotal % initial === 0 &&
      s.initialTotal >= initial * s.players.length &&
      !hasDuplicateLiveName(s.players)
    );
  return (
    s.initialTotal === initial * s.players.length && s.players.every((p, i) => p.name === names[i])
  );
}

// 블라인드 예약이 없거나, 두 금액이 유효한 칩이고 SB가 BB보다 작은지 판단한다
function validPendingBlinds(s: GameState) {
  const blinds = s.pendingBlinds;
  return !blinds || (validChips(blinds.sb) && validChips(blinds.bb) && blinds.sb < blinds.bb);
}

// 준비 단계 상태가 핸드·팟·되돌리기 기록 없이 모든 참가자가 시작 칩 그대로인지 판단한다
function untouchedSetup(s: GameState) {
  return (
    s.hand === null &&
    s.pot === 0 &&
    s.undo === null &&
    s.players.every(
      (p) => p.stack === s.settings.initial && !p.eliminated && !p.folded && p.B === 0 && p.H === 0,
    )
  );
}

// 참가자 기록의 필드 형식이 올바른지 판단한다
function validPlayerShape(p: GameState['players'][number]) {
  return (
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    typeof p.folded === 'boolean' &&
    typeof p.eliminated === 'boolean' &&
    (p.actedAt === null || Number.isSafeInteger(p.actedAt)) &&
    Number.isSafeInteger(p.reopenAt)
  );
}

// 바이인 전의 생성 순서가 있으면 현재 참가자 id를 한 번씩 모두 담고 있는지 판단한다
function validSetupOrder(s: GameState, boughtIn: boolean) {
  const order = s.setupOrder;
  if (!order || boughtIn) return true;
  return (
    Array.isArray(order) &&
    order.length === s.players.length &&
    new Set(order).size === s.players.length &&
    order.every((id) => s.players.some((p) => p.id === id))
  );
}

// 살아 있는 참가자의 이름이 공백·NFC·대소문자를 무시하고 겹치는지 확인한다
function hasDuplicateLiveName(players: { name: string; eliminated: boolean }[]): boolean {
  const names = players
    .filter((p) => !p.eliminated)
    .map((p) => String(p.name).trim().normalize('NFC').toLowerCase());
  return new Set(names).size !== names.length;
}

// ─── 핸드 검사 ───

// 핸드의 형식, 행동 대기 목록, 칩 값이 모두 올바른지 판단한다
function validHand(s: GameState, h: Hand) {
  return validHandShape(h, s.players.length) && validPending(s, h) && validHandChips(h);
}

// 단계, 좌석 번호, 스트리트, 핸드 번호, id, 쇼다운 여부가 올바른 값인지 판단한다
function validHandShape(h: Hand, seats: number) {
  return (
    HAND_PHASES.includes(h.phase) &&
    [h.buttonSeat, h.sbSeat, h.bbSeat].every((v) => Number.isInteger(v) && v >= 0 && v < seats) &&
    Number.isInteger(h.street) &&
    h.street >= 0 &&
    h.street <= LAST_STREET &&
    Number.isSafeInteger(h.number) &&
    h.number >= 1 &&
    typeof h.id === 'string' &&
    !!h.id &&
    typeof h.showdown === 'boolean'
  );
}

// 행동 대기 목록이 중복 없이 행동할 수 있는 참가자만 담고 있는지 판단한다
function validPending(s: GameState, h: Hand) {
  return (
    Array.isArray(h.pending) &&
    new Set(h.pending).size === h.pending.length &&
    h.pending.every((id) =>
      s.players.some((p) => p.id === id && !p.folded && !p.eliminated && p.stack > 0),
    )
  );
}

// 베팅액, 최소 레이즈 폭, 블라인드가 칩 단위의 값이고 블라인드 규칙을 지키는지 판단한다
function validHandChips(h: Hand) {
  return (
    [h.W, h.R, h.sb, h.bb].every((v) => Number.isSafeInteger(v) && v >= 0 && v % CHIP_UNIT === 0) &&
    h.R !== 0 &&
    validChips(h.sb) &&
    validChips(h.bb) &&
    h.sb < h.bb
  );
}

// ─── 되돌리기 스냅샷 검사 ───

// 되돌리기 스냅샷도 같은 규칙으로 검증하고, 현재 상태와 이어지는 직전 상태인지 확인한다
function validateUndo(value: StoredGame, s: GameState, undo: NonNullable<GameState['undo']>) {
  const old = { ...undo, undo: null };
  validateStored({ ...value, state: old });
  ensure(
    undoBoundaryMatches(s, old) && validEventIds(undo.eventIds),
    '저장 취소 경계가 손상되었습니다.',
  );
}

// 스냅샷이 같은 토너먼트의 더 이른 진행 중 상태이고, 참가자 순서가 같으며 같은 핸드나 바로 앞 핸드인지 판단한다
function undoBoundaryMatches(s: GameState, old: GameState) {
  return (
    old.version < s.version &&
    old.tournamentId === s.tournamentId &&
    old.status === 'playing' &&
    old.initialTotal === s.initialTotal &&
    idsOf(old) === idsOf(s) &&
    !!old.hand &&
    !!s.hand &&
    [old.hand.number, old.hand.number + 1].includes(s.hand.number)
  );
}

// 되돌릴 이벤트 id 목록이 없거나, 비어 있지 않은 문자열 id만 담은 목록인지 판단한다
function validEventIds(eventIds: unknown) {
  return (
    eventIds === undefined ||
    (Array.isArray(eventIds) &&
      eventIds.length > 0 &&
      eventIds.every((id) => typeof id === 'string' && !!id))
  );
}

// 참가자 id를 좌석 순서대로 이은 문자열
function idsOf(s: GameState) {
  return s.players.map((p) => p.id).join(',');
}

// 0 이상의 안전한 정수인지 판단한다
function validCount(n: number) {
  return Number.isSafeInteger(n) && n >= 0;
}

// 조건이 거짓이면 손상 안내 문구로 예외를 던진다
function ensure(condition: boolean, message: string): asserts condition {
  if (!condition) throw Error(message);
}

// ─── 상수 ───

const STATUSES: string[] = ['setup', 'playing', 'ended', 'aborted'];
const HAND_PHASES: string[] = ['betting', 'settlement'];
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 10;
// 리버의 스트리트 번호
const LAST_STREET = 3;
const CHIP_UNIT = 5;
