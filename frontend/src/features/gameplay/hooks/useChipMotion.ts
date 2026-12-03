import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { payoutGains, type ChipTransfer } from '../model/chipTransfer';

// 칩 이동 애니메이션을 준비/재생/정리하는 훅
export function useChipMotion(screen: RefObject<HTMLElement | null>, scope: string) {
  const epoch = useRef(0);
  const active = useRef(new Set<HTMLElement>());
  const clear = useCallback(() => {
    epoch.current++;
    removeAll(active.current);
  }, []);
  useClearOnViewChange(clear, scope);
  const prepare = useCallback(
    (moves: ChipTransfer[]) => prepareMotion(screen.current, moves, epoch.current),
    [screen],
  );
  const play = useCallback((prepared: Prepared | null) => {
    if (!prepared || prepared.epoch !== epoch.current || !canAnimate()) return;
    playMotion(prepared, active.current);
  }, []);
  return { prepare, play, clear };
}

// 지금 칩 애니메이션을 재생해도 되는지 확인한다. 페이지가 숨겨졌거나 사용자가 움직임 줄이기를 원하면 건너뛴다
export function canAnimate() {
  return !document.hidden && !window.matchMedia(REDUCED_MOTION).matches;
}

// ─── 훅 ───

// 화면 크기·표시 상태·움직임 설정이 바뀌거나 범위가 바뀌면 진행 중인 애니메이션을 지운다
function useClearOnViewChange(clear: () => void, scope: string) {
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === 'hidden') clear();
    };
    const media = window.matchMedia(REDUCED_MOTION);
    window.addEventListener('resize', clear);
    window.visualViewport?.addEventListener('resize', clear);
    window.addEventListener('pagehide', clear);
    document.addEventListener('visibilitychange', hidden);
    media.addEventListener('change', clear);
    return () => {
      clear();
      window.removeEventListener('resize', clear);
      window.visualViewport?.removeEventListener('resize', clear);
      window.removeEventListener('pagehide', clear);
      document.removeEventListener('visibilitychange', hidden);
      media.removeEventListener('change', clear);
    };
  }, [clear, scope]);
}

// ─── 준비(좌표 측정) ───

// 애니메이션 시작 전에 팟·좌석 좌표와 화면 단위를 측정해 둔다. 재생할 수 없거나 이동이 없으면 null
function prepareMotion(
  root: HTMLElement | null,
  moves: ChipTransfer[],
  epoch: number,
): Prepared | null {
  if (!canAnimate() || !moves.length) return null;
  const unit = unitOf(root!);
  return {
    epoch,
    moves,
    points: chipPointsOf(root),
    size: CHIP_SIZE * unit,
    unit,
    tops: seatTopsOf(root),
  };
}

// 칩이 날아갈 출발·도착점: 팟 금액 중심과 각 좌석 카드 숫자 영역의 중심
function chipPointsOf(root: HTMLElement | null) {
  const points = new Map<string, Point>();
  const set = (id: string, element: Element | null | undefined) => {
    const center = centerOf(element);
    if (center) points.set(id, center);
  };
  set('pot', root?.querySelector('.pot strong'));
  root?.querySelectorAll<HTMLElement>('.seat').forEach((seat) => {
    set(seat.dataset.player!, seat.querySelector('.card-values'));
  });
  return points;
}

// 각 좌석 카드의 윗변 가운데. 지급 금액이 여기서 떠오른다
function seatTopsOf(root: HTMLElement | null) {
  const tops = new Map<string, Point>();
  root?.querySelectorAll<HTMLElement>('.seat').forEach((seat) => {
    const r = seat.getBoundingClientRect();
    if (r.width && r.height) tops.set(seat.dataset.player!, { x: r.x + r.width / 2, y: r.y });
  });
  return tops;
}

// 요소가 화면에 그려져 있으면 그 중심 좌표
function centerOf(element: Element | null | undefined): Point | null {
  const r = element?.getBoundingClientRect();
  return r?.width && r.height ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
}

// 화면 글자 크기에서 구한 레이아웃 단위(--u)의 픽셀 값
function unitOf(root: HTMLElement) {
  return parseFloat(getComputedStyle(root).fontSize) / FONT_UNITS;
}

// ─── 재생 ───

// 측정해 둔 좌표로 칩 이동과 지급 금액 표시를 띄운다
function playMotion(prepared: Prepared, active: Set<HTMLElement>) {
  for (const move of prepared.moves) {
    const from = prepared.points.get(move.from);
    const to = prepared.points.get(move.to);
    if (from && to) launchFlight(move, from, to, prepared.size, active);
  }
  // 지급 칩이 도착할 때 수령자 카드 위에 받은 금액을 잠깐 띄운다
  for (const gain of payoutGains(prepared.moves)) {
    const at = prepared.tops.get(gain.to);
    if (at) showGain(gain, at, prepared.unit, active);
  }
}

// 칩 하나를 출발점에서 도착점으로 포물선처럼 날린다
function launchFlight(
  move: ChipTransfer,
  from: Point,
  to: Point,
  size: number,
  active: Set<HTMLElement>,
) {
  const node = flightNodeOf(move, from, size);
  document.body.appendChild(node);
  active.add(node);
  const animation = node.animate(flightFramesOf(to.x - from.x, to.y - from.y), {
    duration: FLIGHT_DURATION,
    delay: move.delay,
    easing: 'ease-in-out',
    fill: 'both',
  });
  removeWhenFinished(node, animation, active);
}

// 수령자 카드 위쪽 바깥에서 받은 금액을 떠오르게 한다. 카드 안 숫자를 가리지 않는다
function showGain(gain: PayoutGain, at: Point, unit: number, active: Set<HTMLElement>) {
  const label = gainLabelOf(gain, at);
  document.body.appendChild(label);
  active.add(label);
  const animation = label.animate(gainFramesOf(unit), {
    duration: GAIN_DURATION,
    delay: gain.delay + GAIN_DELAY,
    easing: 'ease-out',
    fill: 'both',
  });
  removeWhenFinished(label, animation, active);
}

// 애니메이션이 끝나면 요소를 지우고 진행 목록에서 뺀다
function removeWhenFinished(node: HTMLElement, animation: Animation, active: Set<HTMLElement>) {
  animation.onfinish = () => {
    node.remove();
    active.delete(node);
  };
}

// 진행 중인 애니메이션을 모두 멈추고 요소를 지운다
function removeAll(active: Set<HTMLElement>) {
  for (const node of active) {
    node.getAnimations().forEach((a) => a.cancel());
    node.remove();
  }
  active.clear();
}

// ─── 요소와 키프레임 ───

// 날아가는 칩 요소. 테스트와 스타일이 읽는 출발·도착·금액·종류를 data 속성에 담는다
function flightNodeOf(move: ChipTransfer, from: Point, size: number) {
  const node = document.createElement('span');
  node.className = 'chip-flight';
  node.setAttribute('aria-hidden', 'true');
  Object.assign(node.dataset, {
    from: move.from,
    to: move.to,
    amount: String(move.amount),
    kind: move.kind,
  });
  Object.assign(node.style, {
    left: `${from.x}px`,
    top: `${from.y}px`,
    width: `${size}px`,
    height: `${size}px`,
  });
  for (let n = 0; n < CHIPS_PER_FLIGHT; n++) node.appendChild(document.createElement('i'));
  return node;
}

// 받은 금액 표시 요소
function gainLabelOf(gain: PayoutGain, at: Point) {
  const label = document.createElement('span');
  label.className = 'payout-gain';
  label.setAttribute('aria-hidden', 'true');
  label.dataset.to = gain.to;
  label.textContent = `+${gain.amount.toLocaleString('ko-KR')}`;
  Object.assign(label.style, { left: `${at.x}px`, top: `${at.y}px` });
  return label;
}

// 칩이 중간쯤에서 조금 떠올랐다가 도착점에서 작아지며 사라지는 키프레임
function flightFramesOf(x: number, y: number): Keyframe[] {
  const lift = Math.min(24, Math.hypot(x, y) * 0.12);
  return [
    { transform: 'translate(-50%, -50%) scale(0.8)', opacity: 0 },
    {
      transform: `translate(calc(-50% + ${x * 0.45}px), calc(-50% + ${y * 0.45 - lift}px)) scale(1)`,
      opacity: 1,
      offset: 0.45,
    },
    { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(0.65)`, opacity: 0 },
  ];
}

// 받은 금액이 카드 위로 떠오르며 사라지는 키프레임. 카드 윗변의 D·SB·BB 배지를 피하도록 8만큼 띄워서 시작한다
function gainFramesOf(unit: number): Keyframe[] {
  return [
    { transform: `translate(-50%, calc(-100% - ${8 * unit}px))`, opacity: 0 },
    { opacity: 1, offset: 0.2 },
    { opacity: 1, offset: 0.6 },
    { transform: `translate(-50%, calc(-100% - ${24 * unit}px))`, opacity: 0 },
  ];
}

// ─── 상수 ───

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
// 화면 글자 크기를 레이아웃 단위로 나누는 값과, 레이아웃 단위로 잰 칩 크기
const FONT_UNITS = 15;
const CHIP_SIZE = 12;
const CHIPS_PER_FLIGHT = 3;
// 칩 이동 시간, 받은 금액 표시 시간, 칩 도착을 기다리는 표시 지연(ms)
const FLIGHT_DURATION = 720;
const GAIN_DURATION = 1200;
const GAIN_DELAY = 600;

// ─── 타입 ───

// 화면 좌표 한 점
type Point = { x: number; y: number };
type PayoutGain = ReturnType<typeof payoutGains>[number];

// 애니메이션 시작 전에 측정해 둔 이동 목록과 좌표
type Prepared = {
  epoch: number;
  moves: ChipTransfer[];
  points: Map<string, Point>;
  size: number;
  unit: number;
  // 각 좌석 카드의 윗변 가운데. 지급 금액이 여기서 떠오른다
  tops: Map<string, Point>;
};
