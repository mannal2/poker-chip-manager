import {
  initialBlindSeats,
  isBetweenButtonAndSb,
  nextPositions,
  positionsAfterHeadsUp,
} from './positions';
import type { GameState, Hand, Player } from './types';

// 새 핸드에서 대기자를 참여시킬지 정하고, 이번 핸드에 카드를 받는 사람 기준으로 위치를 돌려준다
export function seatJoiners(s: GameState, previous: Hand | null): Positions {
  const joiners = s.players.filter((p) => p.joining);
  if (!joiners.length) return regularPositionsOf(s, previous, playingSeatsOf(s));
  if (countSeats(playingSeatsOf(s)) < 2) {
    joiners.forEach(dealIn);
    return joinedPositionsOf(s, previous, playingSeatsOf(s));
  }
  const { position, dealt } = positionsSkippingBlindGapOf(s, previous, joiners);
  for (const p of joiners) {
    if (dealt.includes(p)) dealIn(p);
    else p.joining = 'button';
  }
  return position;
}

// 탈락하지 않았고 합류 대기 중이 아닌, 이번 핸드에 카드를 받는 좌석 표시
export function playingSeatsOf(s: GameState) {
  return s.players.map((p) => !p.eliminated && !p.joining);
}

// ─── 계산 ───

// 버튼과 SB 사이(양 끝 제외)에 놓이는 대기자를 빼며 위치가 더 바뀌지 않을 때까지 다시 계산한다
function positionsSkippingBlindGapOf(s: GameState, previous: Hand | null, joiners: Player[]) {
  const playing = playingSeatsOf(s);
  let candidates = joiners;
  for (;;) {
    const position = joinedPositionsOf(s, previous, seatsWith(s, playing, candidates));
    const kept = candidates.filter(
      (p) =>
        !isBetweenButtonAndSb(
          s.players.indexOf(p),
          position.buttonSeat,
          position.sbSeat,
          s.players.length,
        ),
    );
    if (kept.length === candidates.length) return { position, dealt: candidates };
    candidates = kept;
  }
}

// 대기자가 있을 때의 위치. 헤즈업 직후 세 명 이상이 되면 헤즈업 전용 계산을 쓴다
function joinedPositionsOf(s: GameState, previous: Hand | null, alive: boolean[]) {
  if (previous && isHeadsUp(previous) && countSeats(alive) >= 3)
    return positionsAfterHeadsUp(alive, previous);
  return regularPositionsOf(s, previous, alive);
}

// 이전 핸드가 있으면 다음 위치를, 첫 핸드면 설정한 버튼에서 시작한 위치를 돌려준다
function regularPositionsOf(s: GameState, previous: Hand | null, alive: boolean[]): Positions {
  if (previous) return nextPositions(alive, previous);
  return { buttonSeat: s.settings.button, ...initialBlindSeats(s.settings.button, alive) };
}

// 카드를 받는 좌석에 후보 대기자의 좌석을 더한 표시
function seatsWith(s: GameState, playing: boolean[], candidates: Player[]) {
  return playing.map((seated, i) => seated || candidates.includes(s.players[i]));
}

// 버튼이 SB를 겸하는 헤즈업 핸드인지 판단한다
function isHeadsUp(h: Hand) {
  return h.buttonSeat === h.sbSeat;
}

// 표시된 좌석 수
function countSeats(seats: boolean[]) {
  return seats.filter(Boolean).length;
}

// ─── 상태 변경 ───

// 대기자를 이번 핸드부터 카드를 받는 플레이어로 바꾼다
function dealIn(p: Player) {
  delete p.joining;
  delete p.replaced;
}

// ─── 타입 ───

// 한 핸드의 버튼과 블라인드 좌석
type Positions = { buttonSeat: number; sbSeat: number; bbSeat: number };
