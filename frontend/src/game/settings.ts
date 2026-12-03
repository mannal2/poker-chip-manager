import type { SettingsErrorCode } from './errors';

// 이름을 정규화하고 이름/칩/좌석 규칙을 검사해 검증 결과를 돌려준다
export function validateSettings(input: GameSettings): SettingsValidation {
  const names = input.names.map(cleanName);
  if (invalidNames(names)) return { ok: false, code: 'INVALID_NAMES' };
  if (invalidChipSettings(input)) return { ok: false, code: 'INVALID_CHIP_SETTINGS' };
  if (invalidButton(input.button, names.length)) return { ok: false, code: 'INVALID_SEATS' };
  return { ok: true, settings: knownSettingsOf(input, names) };
}

// 테이블 설정(이름, 시작 칩, 블라인드, 버튼 좌석)
export interface GameSettings {
  names: string[];
  initial: number;
  sb: number;
  bb: number;
  button: number;
}

// 새 게임을 만들 때 쓰는 기본 설정
export const defaultSettings: GameSettings = {
  names: ['P1', 'P2'],
  initial: 1000,
  sb: 5,
  bb: 10,
  button: -1,
};

// 설정 검증 결과(정규화된 설정 또는 실패 사유)
export type SettingsValidation =
  { ok: true; settings: GameSettings } | { ok: false; code: SettingsErrorCode };

// 칩 금액이 유효한 범위와 단위인지 확인한다
export function validChips(n: number): boolean {
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_CHIPS && n % CHIP_UNIT === 0;
}

// 이름의 앞뒤 공백을 제거하고 NFC로 정규화해 서버와 같은 이름 규칙을 만족하면 돌려준다
export function normalizeName(raw: string): string | null {
  const name = cleanName(raw);
  return NAME_PATTERN.test(name) ? name : null;
}

// 한 사람의 새 이름이 규칙에 맞지 않거나 다른 이름과 대소문자 무시로 겹치는 이유를 돌려준다
export function renameError(
  name: string,
  others: string[],
): 'INVALID_NAME' | 'DUPLICATE_NAME' | null {
  const normalized = normalizeName(name);
  if (normalized === null) return 'INVALID_NAME';
  return others.some((other) => cleanName(other).toLowerCase() === normalized.toLowerCase())
    ? 'DUPLICATE_NAME'
    : null;
}

// ─── 검사 ───

// 인원이 범위를 벗어나거나, 규칙에 맞지 않는 이름이 있거나, 대소문자 무시로 겹치는 이름이 있는지 판단한다
function invalidNames(names: string[]) {
  return (
    names.length < MIN_PLAYERS ||
    names.length > MAX_PLAYERS ||
    names.some((n) => normalizeName(n) === null) ||
    new Set(names.map((n) => n.toLowerCase())).size !== names.length
  );
}

// 칩 금액이 유효하지 않거나, SB가 BB 이상이거나, BB가 시작 칩보다 큰지 판단한다
export function invalidChipSettings(input: GameSettings) {
  return (
    ![input.initial, input.sb, input.bb].every(validChips) ||
    input.sb >= input.bb ||
    input.bb > input.initial
  );
}

// 버튼 좌석이 정수가 아니거나, 미지정(-1)부터 마지막 좌석까지의 범위를 벗어나는지 판단한다
export function invalidButton(button: number, count: number) {
  return !Number.isInteger(button) || button < -1 || button >= count;
}

// ─── 값 계산 ───

// 이름의 앞뒤 공백을 지우고 NFC로 정규화한다
function cleanName(raw: string) {
  return raw.trim().normalize('NFC');
}

// 알려진 설정 필드만 남긴다. 예전 버전이 저장한 설정에는 화면 회전 같은 필드가 남아 있을 수 있다
function knownSettingsOf(input: GameSettings, names: string[]): GameSettings {
  const { initial, sb, bb, button } = input;
  return { names, initial, sb, bb, button };
}

// ─── 상수 ───

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 10;
// 칩 금액의 최대값과 최소 단위
const MAX_CHIPS = 1000000;
const CHIP_UNIT = 5;
// 한글·영문·숫자·공백으로 이뤄진 1~10자 이름
const NAME_PATTERN = /^[가-힣ㄱ-ㅣa-zA-Z0-9 ]{1,10}$/;
