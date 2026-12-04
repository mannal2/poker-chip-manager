import type { GameEvent } from '../../../game/types';

// 이벤트(되돌려진 것 제외)를 핸드/단계/행동별 기록 행으로 바꾼다
export function historyRows(
  events: GameEvent[],
  players: { id: string; name: string }[],
): HistoryRow[] {
  const nameOf = (id: string) => playerNameOf(players, id);
  const rows: HistoryRow[] = [];
  const cursor: HistoryCursor = { hand: -1, stage: '' };
  for (const event of activeEventsOf(events).filter(shownInHistory)) {
    const d = event.details as EventDetails;
    if (cursor.hand !== event.hand) openHand(rows, cursor, event);
    const stage = stageOf(event, d, cursor.stage);
    if (stage) addStage(rows, cursor, stage, event);
    rows.push(...actionRowsOf(event, d, cursor.hand, nameOf));
  }
  return rows;
}

// ─── 되돌림 반영 ───

// 되돌림 이벤트가 취소한 이벤트를 빼고 남은 이벤트 목록
function activeEventsOf(events: GameEvent[]) {
  const active: GameEvent[] = [];
  for (const event of events) {
    if (event.type === 'UNDO') dropUndone(active, event);
    else active.push(event);
  }
  return active;
}

// 되돌림 이벤트에 취소한 이벤트 id가 있으면 그 이벤트들을, 없으면 같은 핸드의 마지막 베팅 행동 하나를 뺀다
function dropUndone(active: GameEvent[], undo: GameEvent) {
  const ids = (undo.details as { eventIds?: string[] }).eventIds;
  if (ids) {
    for (let i = active.length - 1; i >= 0; i--)
      if (ids.includes(active[i].id)) active.splice(i, 1);
    return;
  }
  for (let i = active.length - 1; i >= 0 && active[i].hand === undo.hand; i--) {
    if (ACTION_LABELS[active[i].type]) {
      active.splice(i, 1);
      return;
    }
  }
}

// 기록 화면에 보여 줄 이벤트인지 판단한다. 핸드 밖의 이벤트와 쇼다운이 아닌 공개는 보여 주지 않는다
function shownInHistory(event: GameEvent) {
  if (!event.hand) return false;
  const d = event.details as EventDetails;
  return (
    !!ACTION_LABELS[event.type] ||
    SHOWN_EVENT_TYPES.includes(event.type) ||
    (event.type === 'REVEAL' && !!d.showdown)
  );
}

// ─── 핸드와 단계 행 ───

// 새 핸드의 제목 행과 프리플랍 단계 행을 추가한다
function openHand(rows: HistoryRow[], cursor: HistoryCursor, event: GameEvent) {
  cursor.hand = event.hand;
  cursor.stage = '';
  rows.push({
    id: 'hand:' + cursor.hand,
    hand: cursor.hand,
    kind: 'hand',
    text: 'HAND ' + String(cursor.hand).padStart(2, '0'),
  });
  addStage(rows, cursor, STREET_STAGES[0], event);
}

// 이벤트가 시작하는 단계 이름. 지급은 쇼다운 뒤가 아니면 핸드 종료로 표시한다
function stageOf(event: GameEvent, d: EventDetails, currentStage: string) {
  if (event.type === 'STREET') return STREET_STAGES[d.street!] ?? null;
  if (event.type === 'REVEAL') return SHOWDOWN_STAGE;
  if (event.type === 'PAYOUT') return currentStage === SHOWDOWN_STAGE ? null : '핸드 종료';
  return null;
}

// 직전 단계와 다를 때만 단계 행을 추가한다
function addStage(rows: HistoryRow[], cursor: HistoryCursor, text: string, event: GameEvent) {
  if (cursor.stage === text) return;
  cursor.stage = text;
  rows.push({ id: event.id + ':stage:' + text, hand: event.hand, kind: 'stage', text });
}

// ─── 행동 행 ───

// 이벤트 종류별로 기록 화면에 보여 줄 행동 행 목록
function actionRowsOf(
  event: GameEvent,
  d: EventDetails,
  hand: number,
  nameOf: (id: string) => string,
): HistoryRow[] {
  const row = (text: string) => actionRow(event.id, hand, text);
  if (event.type === 'PAYOUT') return gainRowsOf(event, hand, d.payouts, '', nameOf);
  if (event.type === 'FORFEIT_SPLIT') return gainRowsOf(event, hand, d.shares, '기권 칩 ', nameOf);
  if (!d.playerId) return [];
  const name = nameOf(d.playerId);
  if (event.type === 'FORFEIT') return [row(`${name} - 기권${d.byHost ? '(방장 처리)' : ''}`)];
  if (event.type === 'BUY_IN') return [row(`${name} - ${buyInLabelOf(d.entry)}`)];
  if (event.type === 'BUY_IN_CANCEL') return [row(`${name} - 바이인 취소`)];
  if (event.type === 'RETURN') return [row(`${name} - ${chipsText(d.amount!)} 돌려받음`)];
  if (ACTION_LABELS[event.type]) return [row(`${name} - ${bettingTextOf(event.type, d)}`)];
  return [];
}

// 지급이나 기권 칩 분배에서 0보다 많이 받은 플레이어마다 획득 행을 만든다
function gainRowsOf(
  event: GameEvent,
  hand: number,
  amounts: Record<string, number> | undefined,
  prefix: string,
  nameOf: (id: string) => string,
) {
  return Object.entries(amounts ?? {})
    .filter(([, amount]) => amount > 0)
    .map(([id, amount]) =>
      actionRow(event.id + ':' + id, hand, `${nameOf(id)} - ${prefix}${chipsText(amount)} 획득`),
    );
}

// 첫 참가는 바이인, 두 번째부터는 몇 번째 재입장인지 표시한다
function buyInLabelOf(entry: number | undefined) {
  return (entry ?? 1) === 1 ? '바이인' : `재입장(${entry}번째)`;
}

// 베팅 행동 이름과 자동 표시, 체크·폴드가 아니면 추가 금액
function bettingTextOf(type: string, d: EventDetails) {
  const amount = ['CHECK', 'FOLD'].includes(type) ? '' : ' ' + chipsText(d.additional!);
  return `${ACTION_LABELS[type]}${d.auto ? '(자동)' : ''}${amount}`;
}

// 행동 기록 한 줄
function actionRow(id: string, hand: number, text: string): HistoryRow {
  return { id, hand, kind: 'action', text };
}

// 플레이어 id로 이름을 찾고, 없으면 '플레이어'로 표시한다
function playerNameOf(players: { id: string; name: string }[], id: string) {
  return players.find((p) => p.id === id)?.name ?? '플레이어';
}

// 칩 금액을 천 단위 구분 기호와 '칩'을 붙여 표시한다
function chipsText(n: number) {
  return n.toLocaleString('ko-KR') + '칩';
}

// ─── 상수 ───

// 베팅 행동 종류별 한국어 표시 이름
const ACTION_LABELS: Record<string, string> = {
  CHECK: '체크',
  CALL: '콜',
  BET: '베팅',
  RAISE: '레이즈',
  ALL_IN: '올인',
  FOLD: '폴드',
};
// 베팅 행동 말고도 기록에 보여 주는 이벤트 종류
const SHOWN_EVENT_TYPES = [
  'HAND_START',
  'STREET',
  'PAYOUT',
  'RETURN',
  'FORFEIT',
  'FORFEIT_SPLIT',
  'BUY_IN',
  'BUY_IN_CANCEL',
];
// 스트리트 번호별 단계 이름
const STREET_STAGES = ['프리플랍', '플랍', '턴', '리버'];
const SHOWDOWN_STAGE = '쇼다운';

// ─── 타입 ───

// 기록 화면에 표시할 한 줄
export interface HistoryRow {
  id: string;
  hand: number;
  text: string;
  kind: 'hand' | 'stage' | 'action';
}

// 행을 만들며 지나온 마지막 핸드 번호와 단계 이름
type HistoryCursor = { hand: number; stage: string };

// 기록에 쓰는 이벤트 details 필드
type EventDetails = {
  playerId?: string;
  additional?: number;
  amount?: number;
  payouts?: Record<string, number>;
  street?: number;
  showdown?: boolean;
  auto?: boolean;
  byHost?: boolean;
  shares?: Record<string, number>;
  entry?: number;
};
