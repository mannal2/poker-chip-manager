import type { KeyboardEvent } from 'react';

// 탭 목록을 그리고 좌우 화살표로 탭을 옮긴다(패널은 호출하는 쪽이 그린다)
export function Tabs<T extends string>(props: TabsValues<T> & TabsEvents<T>) {
  return (
    <div
      className="tabs"
      role="tablist"
      aria-label={props.label}
      onKeyDown={(event) => selectNeighborTab(event, props)}
    >
      {props.tabs.map((tab) => (
        <TabButton
          key={tab.id}
          tab={tab}
          selected={props.selected === tab.id}
          idPrefix={props.idPrefix}
          disabled={props.disabled}
          onSelect={props.onSelect}
        />
      ))}
    </div>
  );
}

// 탭 하나를 그리고 누르면 그 탭을 고른다
function TabButton<T extends string>(
  props: {
    tab: TabItem<T>;
    selected: boolean;
    idPrefix: string;
    disabled?: boolean;
  } & TabsEvents<T>,
) {
  const { tab, selected, idPrefix } = props;
  return (
    <button
      id={tabIdOf(idPrefix, tab.id)}
      role="tab"
      type="button"
      aria-selected={selected}
      aria-controls={`${idPrefix}-panel`}
      tabIndex={selected ? 0 : -1}
      disabled={props.disabled}
      onClick={() => props.onSelect(tab.id)}
    >
      {tab.label}
    </button>
  );
}

// ─── 이벤트 처리 ───

// 왼쪽·오른쪽 화살표로 이웃 탭을 고르고 포커스한다
function selectNeighborTab<T extends string>(
  event: KeyboardEvent<HTMLDivElement>,
  props: TabsValues<T> & TabsEvents<T>,
) {
  const step = arrowStepOf(event.key);
  if (!step) return;
  event.preventDefault();
  const next = neighborTabOf(props.tabs, props.selected, step);
  if (!next) return;
  props.onSelect(next.id);
  focusTab(event.currentTarget, props.idPrefix, next.id);
}

// 탭 목록 안에서 해당 탭 버튼에 포커스를 옮긴다
function focusTab(list: HTMLElement, idPrefix: string, id: string) {
  list.querySelector<HTMLButtonElement>(`#${tabIdOf(idPrefix, id)}`)?.focus();
}

// ─── 값 계산 ───

// 화살표 키가 가리키는 이동 방향(오른쪽 1, 왼쪽 -1, 그 밖의 키는 0)
function arrowStepOf(key: string) {
  if (key === 'ArrowRight') return 1;
  if (key === 'ArrowLeft') return -1;
  return 0;
}

// 선택된 탭에서 step만큼 떨어진 탭을 끝과 처음을 이어서 찾는다
function neighborTabOf<T extends string>(tabs: readonly TabItem<T>[], selected: T, step: number) {
  const index = tabs.findIndex((t) => t.id === selected);
  return tabs[(index + step + tabs.length) % tabs.length];
}

// 탭 버튼의 DOM id
function tabIdOf(idPrefix: string, id: string) {
  return `${idPrefix}-tab-${id}`;
}

// ─── props 타입 ───

// 탭 하나의 식별자와 표시 이름
type TabItem<T extends string> = { id: T; label: string };

// 탭 목록이 보여 줄 값
interface TabsValues<T extends string> {
  tabs: readonly TabItem<T>[];
  selected: T;
  disabled?: boolean;
  label: string;
  idPrefix: string;
}

// 탭 목록이 호출하는 쪽에 알리는 선택 이벤트
interface TabsEvents<T extends string> {
  onSelect: (id: T) => void;
}
