import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { seatCoordinates } from '../model/seatLayout';
import { gapTarget, moveCircularSeat } from '../model/seatOrder';

// 길게 눌러 끌어서 좌석 순서를 바꾸는 포인터 조작을 처리하는 훅
export function useSeatDrag(
  ids: string[],
  enabled: boolean,
  viewSeat: number,
  onCommit: (ids: string[]) => void,
  onTap?: (id: string) => void,
  prepare?: () => Promise<boolean>,
) {
  const view = useDragView();
  const session = useRef<DragSession | null>(null);
  const suppressClick = useRef(false);
  const { reset } = view;
  const clear = useCallback(() => {
    if (session.current) clearTimeout(session.current.timer);
    session.current = null;
    reset();
  }, [reset]);
  useCancelOnInterruption(session, suppressClick, clear, ids.join('|'), viewSeat);
  const ctx: DragContext = {
    ids,
    enabled,
    viewSeat,
    onCommit,
    onTap,
    prepare,
    session,
    suppressClick,
    clear,
    view,
  };
  // 좌석 카드 하나에 붙일 포인터/클릭 이벤트 처리기를 만든다
  function handlers(id: string) {
    return {
      onPointerDown: (e: PointerEvent<HTMLElement>) => pressSeat(ctx, id, e),
      onPointerMove: (e: PointerEvent<HTMLElement>) => moveSeat(ctx, id, e),
      onPointerUp: (e: PointerEvent<HTMLElement>) => releaseSeat(ctx, e),
      onClick: () => {
        if (enabled && !suppressClick.current) onTap?.(id);
      },
      onPointerCancel: () => cancelDrag(ctx),
      onLostPointerCapture: clear,
    };
  }
  return {
    order: view.order ?? ids,
    position: view.position,
    pressed: view.pressed,
    ready: view.ready,
    handlers,
  };
}

// ─── 훅 ───

// 화면에 그릴 드래그 상태: 임시 좌석 순서, 끄는 카드 위치, 눌린 카드, 끌 준비가 된 카드
function useDragView() {
  const [order, setOrder] = useState<string[] | null>(null);
  const [position, setPosition] = useState<DragPosition | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const [ready, setReady] = useState<string | null>(null);
  // 드래그 표시를 모두 지운다
  const reset = useCallback(() => {
    setOrder(null);
    setPosition(null);
    setPressed(null);
    setReady(null);
  }, []);
  return { order, position, pressed, ready, setOrder, setPosition, setPressed, setReady, reset };
}

// 다른 손가락이 닿거나 화면이 가려지거나 창이 포커스를 잃으면 드래그를 취소한다. 좌석 목록이나 화면 기준 좌석이 바뀌어도 정리한다
function useCancelOnInterruption(
  session: RefObject<DragSession | null>,
  suppressClick: RefObject<boolean>,
  clear: () => void,
  key: string,
  viewSeat: number,
) {
  useEffect(() => {
    const cancel = () => {
      if (!session.current) return;
      suppressClick.current = true;
      clear();
    };
    const additionalPointer = (event: globalThis.PointerEvent) => {
      if (!event.isPrimary) cancel();
    };
    const hidden = () => {
      if (document.hidden) cancel();
    };
    document.addEventListener('pointerdown', additionalPointer, true);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('blur', cancel);
    return () => {
      document.removeEventListener('pointerdown', additionalPointer, true);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('blur', cancel);
      clear();
    };
  }, [session, suppressClick, key, viewSeat, clear]);
}

// ─── 포인터 처리 ───

// 카드를 누르면 드래그 기록을 시작하고, 준비 확인이 끝나면 길게 누르기 타이머를 건다
function pressSeat(ctx: DragContext, id: string, e: PointerEvent<HTMLElement>) {
  if ((!ctx.enabled && !ctx.prepare) || e.button !== 0 || !e.isPrimary) return;
  ctx.suppressClick.current = false;
  ctx.view.setPressed(id);
  e.currentTarget.setPointerCapture(e.pointerId);
  const s = newSession(ctx, id, e);
  ctx.session.current = s;
  const started = performance.now();
  const begin = (allowed: boolean) => armLongPress(ctx, s, id, allowed, started);
  if (ctx.prepare) void ctx.prepare().then(begin, () => begin(false));
  else begin(true);
}

// 준비 확인 결과가 허용이면 누른 시점부터 길게 누르기 시간이 지난 뒤 드래그를 켠다. 거절이면 드래그를 끝낸다
function armLongPress(
  ctx: DragContext,
  s: DragSession,
  id: string,
  allowed: boolean,
  started: number,
) {
  if (ctx.session.current !== s) return;
  if (!allowed) return cancelDrag(ctx);
  s.waiting = false;
  s.timer = setTimeout(
    () => activate(ctx, s, id),
    Math.max(0, LONG_PRESS_MS - (performance.now() - started)),
  );
}

// 누른 채 움직이면 드래그를 켜거나 취소하고, 드래그 중이면 카드 위치와 임시 좌석 순서를 바꾼다
function moveSeat(ctx: DragContext, id: string, e: PointerEvent<HTMLElement>) {
  const s = ctx.session.current;
  if (!s || s.id !== id || s.waiting || !ctx.enabled) return;
  if (!s.active && !activateByMove(ctx, s, id, e)) return;
  const table = e.currentTarget.parentElement!.getBoundingClientRect();
  const x = e.clientX - table.x;
  const y = e.clientY - table.y;
  ctx.view.setPosition({ id, x, y });
  const points = seatPixelsOf(ctx.ids.length, table);
  s.gap = stableGapOf(points, x, y, s.gap);
  const target = dropTargetOf(points, x, y, s.gap, s.order.indexOf(id), ctx.viewSeat);
  s.order = moveCircularSeat(s.order, id, target);
  ctx.view.setOrder(s.order);
}

// 아직 드래그 전에 허용 거리 이상 움직였을 때: 터치·펜은 바로 드래그를 켜고, 마우스는 드래그를 취소한다. 드래그가 켜졌는지 돌려준다
function activateByMove(
  ctx: DragContext,
  s: DragSession,
  id: string,
  e: PointerEvent<HTMLElement>,
) {
  if (Math.hypot(e.clientX - s.startX, e.clientY - s.startY) <= MOVE_TOLERANCE) return false;
  if (e.pointerType === 'touch' || e.pointerType === 'pen') {
    clearTimeout(s.timer);
    activate(ctx, s, id);
    return true;
  }
  cancelDrag(ctx);
  return false;
}

// 손을 떼면 테이블 안에서 순서가 바뀌었을 때만 확정하고 드래그를 끝낸다. 드래그였다면 뒤따르는 클릭을 막는다
function releaseSeat(ctx: DragContext, e: PointerEvent<HTMLElement>) {
  const s = ctx.session.current;
  const table = e.currentTarget.parentElement!.getBoundingClientRect();
  if (s?.active || s?.waiting) ctx.suppressClick.current = true;
  if (ctx.enabled && s?.active && inside(e, table) && s.order.join('|') !== ctx.ids.join('|'))
    ctx.onCommit(s.order);
  ctx.clear();
}

// 드래그를 켜고 끌 준비 표시와 임시 좌석 순서를 보여 준다
function activate(ctx: DragContext, s: DragSession, id: string) {
  s.active = true;
  ctx.view.setReady(id);
  ctx.view.setOrder(ctx.ids);
}

// 드래그를 취소하고 뒤따르는 클릭이 좌석 선택으로 이어지지 않게 한다
function cancelDrag(ctx: DragContext) {
  ctx.suppressClick.current = true;
  ctx.clear();
}

// 누른 카드와 시작 좌표로 새 드래그 기록을 만든다. 준비 확인이 있으면 그 결과를 기다리는 상태로 시작한다
function newSession(ctx: DragContext, id: string, e: PointerEvent<HTMLElement>): DragSession {
  return {
    id,
    startX: e.clientX,
    startY: e.clientY,
    timer: undefined,
    active: false,
    waiting: !!ctx.prepare,
    order: ctx.ids,
    gap: null,
  };
}

// ─── 위치 계산 ───

// 테이블 영역 안 픽셀 단위의 좌석 중심 좌표
function seatPixelsOf(count: number, table: DOMRect): Pixel[] {
  return seatCoordinates[count].map(([px, py]) => [
    (px / 100) * table.width,
    (py / 100) * table.height,
  ]);
}

// 포인터에서 가장 가까운 좌석 사이 틈. 공유 경계 근처에서 깜박이지 않도록 지금 틈이 충분히 가까우면 유지한다
function stableGapOf(points: Pixel[], x: number, y: number, current: number | null) {
  const gaps = points.map((a, i) => segmentDistance(x, y, a, points[(i + 1) % points.length]));
  const nearest = gaps.indexOf(Math.min(...gaps));
  return current !== null && gaps[current] <= gaps[nearest] + GAP_STICKINESS ? current : nearest;
}

// 끌던 카드가 들어갈 좌석. 기본은 틈 위치이고, 카드 중심 가까이에 놓으면 그 좌석을 차지한다
function dropTargetOf(
  points: Pixel[],
  x: number,
  y: number,
  gap: number,
  from: number,
  viewSeat: number,
) {
  const n = points.length;
  const distances = points.map(([px, py]) => Math.hypot(x - px, y - py));
  const nearest = distances.indexOf(Math.min(...distances));
  if (distances[nearest] < CARD_SNAP) return (nearest + viewSeat) % n;
  return gapTarget(from, (gap + viewSeat) % n, n);
}

// 점에서 선분 ab까지의 최단 거리
function segmentDistance(x: number, y: number, [ax, ay]: Pixel, [bx, by]: Pixel) {
  const t = Math.max(
    0,
    Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)),
  );
  return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
}

// 포인터가 사각형 안에 있는지 판단한다
function inside(e: PointerEvent<HTMLElement>, r: DOMRect) {
  return e.clientX >= r.x && e.clientX <= r.right && e.clientY >= r.y && e.clientY <= r.bottom;
}

// ─── 상수 ───

// 길게 눌러 드래그를 켜는 시간(ms)
const LONG_PRESS_MS = 350;
// 드래그 전 누른 채 움직여도 되는 거리(px)
const MOVE_TOLERANCE = 10;
// 지금 틈을 유지하는 거리 여유(px)
const GAP_STICKINESS = 8;
// 카드 중심에 놓은 것으로 보는 거리(px)
const CARD_SNAP = 18;

// ─── 타입 ───

type Pixel = [number, number];
// 끄는 카드의 테이블 안 위치
type DragPosition = { id: string; x: number; y: number };

// 진행 중인 드래그 한 번의 기록
type DragSession = {
  id: string;
  startX: number;
  startY: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  active: boolean;
  waiting: boolean;
  order: string[];
  gap: number | null;
};

// 포인터 처리 함수들이 함께 쓰는 훅 인자, 기록, 표시 상태
type DragContext = {
  ids: string[];
  enabled: boolean;
  viewSeat: number;
  onCommit: (ids: string[]) => void;
  onTap?: (id: string) => void;
  prepare?: () => Promise<boolean>;
  session: RefObject<DragSession | null>;
  suppressClick: RefObject<boolean>;
  clear: () => void;
  view: ReturnType<typeof useDragView>;
};
