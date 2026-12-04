// 기준 좌석의 다음 자리부터 순환하며 참가 자격이 있는 첫 좌석을 찾는다
export function nextSeat(from: number, eligible: boolean[]): number {
  for (let k = 1; k <= eligible.length; k++) {
    const i = (from + k) % eligible.length;
    if (eligible[i]) return i;
  }
  throw Error('NO_ELIGIBLE_SEAT');
}
// 기준 좌석의 이전 자리부터 거꾸로 순환하며 참가 자격이 있는 첫 좌석을 찾는다
export function previousSeat(from: number, eligible: boolean[]): number {
  for (let k = 1; k <= eligible.length; k++) {
    const i = (from - k + eligible.length) % eligible.length;
    if (eligible[i]) return i;
  }
  throw Error('NO_ELIGIBLE_SEAT');
}
// 헤즈업 직후 세 명 이상이 되면 이전 BB 다음 자리를 BB로 두고 거꾸로 SB와 버튼을 정한다
export function positionsAfterHeadsUp(
  alive: boolean[],
  previous: { buttonSeat: number; sbSeat: number; bbSeat: number },
) {
  const bbSeat = nextSeat(previous.bbSeat, alive);
  const sbSeat = previousSeat(bbSeat, alive);
  return { buttonSeat: previousSeat(sbSeat, alive), sbSeat, bbSeat };
}
// 이전 핸드 기준으로 다음 핸드의 버튼과 블라인드 좌석을 정한다
export function nextPositions(
  alive: boolean[],
  previous: { buttonSeat: number; sbSeat: number; bbSeat: number },
): { buttonSeat: number; sbSeat: number; bbSeat: number } {
  const bbSeat = nextSeat(previous.bbSeat, alive);
  if (alive.filter(Boolean).length === 2) {
    const buttonSeat = nextSeat(bbSeat, alive);
    return { buttonSeat, sbSeat: buttonSeat, bbSeat };
  }
  const sbSeat = previous.bbSeat;
  let buttonSeat = previous.sbSeat;
  while (!alive[buttonSeat]) {
    const next = (buttonSeat + 1) % alive.length;
    if (next === sbSeat || alive[next]) break;
    buttonSeat = next;
  }
  return { buttonSeat, sbSeat, bbSeat };
}
// 첫 핸드의 스몰/빅블라인드 좌석을 버튼에서 계산한다
/** Blind seats for the first hand from a chosen button; heads-up the button posts the SB. */
export function initialBlindSeats(
  button: number,
  alive: boolean[],
): { sbSeat: number; bbSeat: number } {
  const sbSeat = alive.filter(Boolean).length === 2 ? button : nextSeat(button, alive);
  return { sbSeat, bbSeat: nextSeat(sbSeat, alive) };
}
// 좌석이 시계 방향으로 버튼 다음부터 SB 직전 사이(양 끝 제외)에 있는지 판정한다
export function isBetweenButtonAndSb(
  seat: number,
  buttonSeat: number,
  sbSeat: number,
  size: number,
): boolean {
  if (buttonSeat === sbSeat) return false;
  const from = (seat - buttonSeat + size) % size,
    to = (sbSeat - buttonSeat + size) % size;
  return from > 0 && from < to;
}
