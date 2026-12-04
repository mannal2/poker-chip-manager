import type { SettlementErrorCode } from './errors';
import type { GameState, Pot, WinnerSelection } from './types';

// 승자 선택을 검증하고 팟별 분배와 지급액을 미리 계산한다
export function previewSettlement(
  s: GameState,
  winners: WinnerSelection,
  pots = buildPots(s),
): SettlementPreview {
  const payouts = Object.fromEntries(s.players.map((p) => [p.id, 0]));
  if (!pots.length) return failed(payouts, 'NO_POT');
  const selected = pots.map((pot) => selectedWinnersOf(pot, winners));
  if (pots.some((pot, i) => invalidSelection(pot, selected[i])))
    return failed(payouts, 'WINNER_REQUIRED');
  const find = tieGroupsOf(s, selected);
  if (hasTieConflict(pots, selected, find)) return failed(payouts, 'TIE_CONFLICT');
  if (hasCycle(beatsOf(pots, selected, find))) return failed(payouts, 'POT_ORDER_CONFLICT');
  const allocations = pots.map((pot, i) => allocationOf(s, pot, selected[i]));
  for (const allocation of allocations) addPayouts(payouts, allocation.payouts);
  return { ok: true, payouts, allocations };
}

// 플레이어별 누적 베팅액으로 메인/사이드 팟 목록을 만든다
export function buildPots(s: GameState): Pot[] {
  const pots: Pot[] = [];
  const levels = contributionLevelsOf(s);
  for (const [i, height] of levels.entries()) {
    const layer = potLayerOf(s, height, levels[i - 1] ?? 0);
    addPotLayer(pots, layer.amount, layer.eligible);
  }
  return pots;
}

// ─── 팟 만들기 ───

// 0보다 큰 누적 베팅액을 중복 없이 작은 순서로 정렬한 목록
function contributionLevelsOf(s: GameState) {
  return [...new Set(s.players.map((p) => p.H).filter((n) => n > 0))].sort((a, b) => a - b);
}

// 이전 높이부터 이번 높이까지의 팟 한 층의 금액과, 그 층을 받을 자격이 있는 플레이어
function potLayerOf(s: GameState, height: number, previous: number) {
  const contributors = s.players.filter((p) => p.H >= height);
  const eligible = contributors.filter((p) => !p.folded && !p.eliminated).map((p) => p.id);
  if (!eligible.length) throw Error('NO_POT_ELIGIBLE');
  return { amount: (height - previous) * contributors.length, eligible };
}

// 자격자가 직전 팟과 같으면 금액만 더하고, 다르면 새 팟을 만든다. 폴드한 사람의 칩은 금액을 늘리지만 새 승자 자격 경계를 만들지 않는다
function addPotLayer(pots: Pot[], amount: number, eligible: string[]) {
  const last = pots.at(-1);
  if (last && sameIds(last.eligible, eligible)) last.amount += amount;
  else pots.push({ id: `pot${pots.length}`, amount, eligible });
}

// ─── 승자 선택 검증 ───

// 팟의 선택된 승자. 선택이 없고 자격자가 한 명뿐이면 그 사람이 승자다
function selectedWinnersOf(pot: Pot, winners: WinnerSelection) {
  return winners[pot.id] ?? (pot.eligible.length === 1 ? pot.eligible : []);
}

// 승자가 없거나, 중복되거나, 팟 자격자가 아닌 승자가 있으면 잘못된 선택이다
function invalidSelection(pot: Pot, ids: string[]) {
  return (
    !ids.length || new Set(ids).size !== ids.length || ids.some((id) => !pot.eligible.includes(id))
  );
}

// 한 팟에서 함께 이긴 플레이어들을 같은 묶음으로 합치고, 플레이어가 속한 묶음의 대표 id를 찾는 함수를 돌려준다
function tieGroupsOf(s: GameState, selected: string[][]) {
  const parent = new Map(s.players.map((p) => [p.id, p.id]));
  function find(id: string): string {
    const p = parent.get(id)!;
    if (p === id) return id;
    const root = find(p);
    parent.set(id, root);
    return root;
  }
  selected.forEach((ids) => ids.slice(1).forEach((id) => parent.set(find(id), find(ids[0]))));
  return find;
}

// 어떤 팟에서 이긴 묶음이 같은 팟에서 진 사람과 같은 묶음이면 동점 관계가 모순된다
function hasTieConflict(pots: Pot[], selected: string[][], find: GroupOf) {
  return pots.some((pot, i) => {
    const winner = find(selected[i][0]);
    return losersOf(pot, selected[i]).some((loser) => find(loser) === winner);
  });
}

// 팟마다 이긴 묶음에서 진 묶음으로 향하는 "이겼다" 관계
function beatsOf(pots: Pot[], selected: string[][], find: GroupOf) {
  const edges = new Map<string, Set<string>>();
  pots.forEach((pot, i) => {
    const winner = find(selected[i][0]);
    for (const loser of losersOf(pot, selected[i])) {
      if (!edges.has(winner)) edges.set(winner, new Set());
      edges.get(winner)!.add(find(loser));
    }
  });
  return edges;
}

// "이겼다" 관계에 순환이 있는지 판단한다. 순환이 있으면 팟 사이의 승패 순서가 모순된다
function hasCycle(edges: Map<string, Set<string>>) {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  return [...edges.keys()].some((id) => reachesVisiting(id, edges, visiting, visited));
}

// 깊이 우선으로 따라가다 지금 방문 중인 묶음을 다시 만나면 순환이다
function reachesVisiting(
  id: string,
  edges: Map<string, Set<string>>,
  visiting: Set<string>,
  visited: Set<string>,
): boolean {
  if (visiting.has(id)) return true;
  if (visited.has(id)) return false;
  visiting.add(id);
  for (const to of edges.get(id) ?? [])
    if (reachesVisiting(to, edges, visiting, visited)) return true;
  visiting.delete(id);
  visited.add(id);
  return false;
}

// 팟 자격자 중 선택되지 않은 플레이어
function losersOf(pot: Pot, winners: string[]) {
  return pot.eligible.filter((id) => !winners.includes(id));
}

// ─── 분배 계산 ───

// 팟 하나를 승자들에게 5칩 단위로 나눈 결과. 나누고 남은 칩은 버튼 왼쪽에 가까운 승자부터 하나씩 받는다
function allocationOf(s: GameState, pot: Pot, winners: string[]): PotAllocation {
  const order = fromButtonOrderOf(s, winners);
  const units = pot.amount / CHIP_UNIT;
  const share = Math.floor(units / order.length);
  const remainder = units % order.length;
  return {
    potId: pot.id,
    amount: pot.amount,
    payouts: Object.fromEntries(
      order.map((id, k) => [id, (share + (k < remainder ? 1 : 0)) * CHIP_UNIT]),
    ),
    remainderRecipients: order.slice(0, remainder),
  };
}

// 승자를 버튼 다음 좌석부터 시계 방향 순서로 정렬한다
function fromButtonOrderOf(s: GameState, winners: string[]) {
  const button = s.hand!.buttonSeat;
  const count = s.players.length;
  const rank = (id: string) =>
    (s.players.findIndex((p) => p.id === id) - button - 1 + count) % count;
  return [...winners].sort((a, b) => rank(a) - rank(b));
}

// 팟별 지급액을 전체 지급액에 더한다
function addPayouts(total: Record<string, number>, perPot: Record<string, number>) {
  for (const [id, amount] of Object.entries(perPot)) total[id] += amount;
}

// 실패 코드와 0으로 채운 지급액을 담은 미리보기 결과
function failed(payouts: Record<string, number>, error: SettlementErrorCode): SettlementPreview {
  return { ok: false, payouts, error };
}

// 두 id 목록이 같은 순서로 같은 id를 담고 있는지 판단한다
function sameIds(a: string[], b: string[]) {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

// 칩 금액의 최소 단위
const CHIP_UNIT = 5;

// ─── 타입 ───

// 플레이어 id로 그 플레이어가 속한 동점 묶음의 대표 id를 찾는 함수
type GroupOf = (id: string) => string;

// 팟 하나의 분배 결과
type PotAllocation = {
  potId: string;
  amount: number;
  payouts: Record<string, number>;
  remainderRecipients: string[];
};

// 정산 미리보기 결과(성공 여부, 플레이어별 지급액, 실패 코드, 팟별 분배)
type SettlementPreview = {
  ok: boolean;
  payouts: Record<string, number>;
  error?: SettlementErrorCode;
  allocations?: PotAllocation[];
};
