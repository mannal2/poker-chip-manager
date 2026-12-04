import { PlayerSeat, type CardPlayer } from './PlayerSeat';
import { BoardCards } from './BoardCards';
import type { GameSession } from '../session';
import { useRef, type CSSProperties } from 'react';
import { useFitText } from '../../../shared/hooks/useFitText';
import { seatCoordinates } from '../model/seatLayout';

// 팟, 공용 카드, 플레이어 좌석을 배치해 그리는 포커 테이블
export function Table(props: TableValues & TableEvents) {
  const { players, phase, busy, selection } = props;
  const ref = useCardTextFit();
  const setup = activeSetupOf(selection, props.setup);
  return (
    <div ref={ref} className={tableClassOf(selection)} aria-label="포커 테이블">
      <div className="felt" />
      <FeltGlow handCue={props.handCue ?? 0} />
      <div className={centerClassOf(phase)}>
        {phase === 'setup' ? (
          <SetupCenter count={players.length} busy={busy} setup={setup} />
        ) : (
          <>
            <PotStrip
              pot={props.pot}
              potLabel={props.potLabel}
              notice={props.notice}
              navigation={props.navigation}
              onPot={props.onPot}
            />
            <BoardCards
              phase={phase}
              street={props.street}
              handKey={props.handKey}
              boardReveal={props.boardReveal}
            />
          </>
        )}
      </div>
      <TableSeats
        players={players}
        phase={phase}
        viewSeat={props.viewSeat ?? 0}
        busy={busy}
        selection={selection}
        setup={setup}
        onSelect={props.onSelect}
      />
    </div>
  );
}

// 새 핸드마다 펠트 빛 효과를 다시 재생한다
function FeltGlow(props: { handCue: number }) {
  if (props.handCue <= 0) return null;
  return <span key={props.handCue} className="felt-glow" aria-hidden="true" />;
}

// 준비 단계의 인원 조절 버튼과 자리 돌리기 버튼
function SetupCenter(props: { count: number; busy?: boolean; setup: TableSetup }) {
  const { count, busy, setup } = props;
  return (
    <>
      <div className="count-row setup-count-row">
        <CountControl
          label="플레이어 삭제"
          symbol="−"
          atLimit={count <= MIN_PLAYERS}
          busy={busy}
          onClick={setup.onRemove}
        />
        <div className="pot">
          <small>TABLE</small>
          <strong>{count}명</strong>
        </div>
        <CountControl
          label="플레이어 추가"
          symbol="+"
          atLimit={count >= MAX_PLAYERS}
          busy={busy}
          onClick={setup.onAdd}
        />
      </div>
      {setup.onRotate && (
        <div className="view-actions">
          <button
            className="view-rotate"
            aria-label="자리 돌리기"
            disabled={busy}
            onClick={setup.onRotate}
          >
            ↻
          </button>
        </div>
      )}
    </>
  );
}

// 모드가 인원 조절을 허용할 때만 보이고, 인원 한도에 닿으면 누를 수 없는 버튼
function CountControl(props: {
  label: string;
  symbol: string;
  atLimit: boolean;
  busy?: boolean;
  onClick?: () => void;
}) {
  const { atLimit } = props;
  if (!props.onClick) return null;
  return (
    <button
      className="count-control"
      aria-label={props.label}
      disabled={props.busy || atLimit}
      data-unavailable={atLimit}
      onClick={props.onClick}
    >
      {props.symbol}
    </button>
  );
}

// 팟 금액 버튼과, 팟이 여럿일 때의 이전·다음 이동 버튼
function PotStrip(
  props: Pick<TableValues, 'pot' | 'potLabel' | 'notice' | 'navigation'> &
    Pick<TableEvents, 'onPot'>,
) {
  const { navigation, notice } = props;
  return (
    <div className="pot-strip">
      {navigation && (
        <button aria-label="이전 팟" onClick={navigation.previous}>
          ‹
        </button>
      )}
      <button className="pot" onClick={props.onPot} aria-label="팟 상세">
        <small>{props.potLabel || 'POT'}</small>{' '}
        <strong>{props.pot.toLocaleString('ko-KR')}</strong>
        {(navigation || notice) && (
          <span>
            {navigation && `${navigation.index}/${navigation.count}`}
            {notice && ` · ${notice}`}
          </span>
        )}
      </button>
      {navigation && (
        <button aria-label="다음 팟" onClick={navigation.next}>
          ›
        </button>
      )}
    </div>
  );
}

// 화면 기준 좌석과 드래그 상태에 맞춰 플레이어 좌석을 배치한다
function TableSeats(
  props: Pick<TableValues, 'players' | 'phase' | 'busy' | 'selection'> & {
    viewSeat: number;
    setup: TableSetup;
  } & Pick<TableEvents, 'onSelect'>,
) {
  const { players, busy, selection, setup } = props;
  const { drag, canRename } = setup;
  return players.map((p, i) => {
    const [x, y] = seatPointOf(players.length, drag ? drag.order.indexOf(p.id) : i, props.viewSeat);
    return (
      <PlayerSeat
        key={p.id}
        player={p}
        phase={props.phase}
        style={seatStyleOf(drag, p.id, x, y)}
        pressed={drag?.pressed === p.id}
        dragReady={drag?.ready === p.id}
        dragging={drag?.position?.id === p.id}
        handlers={drag?.handlers(p.id)}
        busy={busy}
        targetState={targetStateOf(selection, p.id)}
        onSelect={selection ? (id) => selectTarget(selection, busy, id) : props.onSelect}
        onRename={!canRename || canRename(p.id) ? setup.onRename : undefined}
        onNameEditing={setup.onNameEditing}
        editScope={setup.editScope}
      />
    );
  });
}

// ─── 훅 ───

// 카드 안 글자가 칸에 맞도록 글자 크기를 조절하고, 대상 영역 ref를 돌려준다
function useCardTextFit() {
  const ref = useRef<HTMLDivElement>(null);
  useFitText(ref, {
    selector: '.card-values>div',
    sizeVar: '--card-text',
    unit: 'var(--u)',
    min: 7,
  });
  return ref;
}

// ─── 이벤트 처리 ───

// 처리 중이 아니고 선택 가능한 카드일 때만 관리 대상으로 고른다
function selectTarget(selection: CardSelection, busy: boolean | undefined, id: string) {
  if (!busy && selection.eligibleIds.has(id)) selection.onSelect(id);
}

// ─── 값 계산 ───

// 관리 대상을 고르는 동안에는 준비 편집 조작을 쓰지 않는다
function activeSetupOf(selection: CardSelection | undefined, setup: TableSetup | undefined) {
  return (selection ? undefined : setup) ?? {};
}

// 관리 대상을 고르는 중이면 테이블에 선택 표시 클래스를 붙인다
function tableClassOf(selection: CardSelection | undefined) {
  return `table${selection ? ' selecting-player' : ''}`;
}

// 준비 단계면 테이블 중앙에 준비 화면 클래스를 붙인다
function centerClassOf(phase: string) {
  return `table-center ${phase === 'setup' ? 'setup-center' : ''}`;
}

// 화면 기준 좌석에서 몇 칸 떨어졌는지로 좌석의 화면 좌표(%)를 고른다
function seatPointOf(count: number, slot: number, viewSeat: number) {
  return seatCoordinates[count][(slot - viewSeat + count) % count];
}

// 끌고 있는 좌석은 포인터 위치에, 나머지는 배치 좌표에 둔다. 드래그 중에는 터치 스크롤을 막는다
function seatStyleOf(drag: TableSetup['drag'], id: string, x: number, y: number): CSSProperties {
  const dragging = drag?.position?.id === id;
  return {
    left: dragging ? drag!.position!.x : `${x}%`,
    top: dragging ? drag!.position!.y : `${y}%`,
    touchAction: drag ? 'none' : undefined,
  };
}

// 관리 대상 선택 중일 때 카드가 선택할 수 없는지, 확인 중인지, 선택할 수 있는지
function targetStateOf(selection: CardSelection | undefined, id: string) {
  if (!selection) return undefined;
  if (!selection.eligibleIds.has(id)) return 'disabled';
  return selection.selectedId === id ? 'selected' : 'eligible';
}

// ─── 상수 ───

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 10;

// ─── props 타입 ───

// 온라인 관리 작업에서 선택할 수 있는 카드와 확인 중인 카드를 표시한다
export interface CardSelection {
  eligibleIds: ReadonlySet<string>;
  selectedId?: string;
  onSelect: (id: string) => void;
}

// 설정 단계에서만 쓰는 테이블 편집 조작 모음
export interface TableSetup {
  drag?: {
    order: string[];
    position?: { id: string; x: number; y: number } | null;
    pressed?: string | null;
    ready?: string | null;
    handlers: (id: string) => React.HTMLAttributes<HTMLElement>;
  };
  editScope?: string;
  onRename?: (id: string, name: string) => boolean | string | Promise<boolean>;
  canRename?: (id: string) => boolean;
  onNameEditing?: (id: string, editing: boolean, finish?: () => Promise<boolean>) => void;
  onAdd?: () => void;
  onRemove?: () => void;
  onRotate?: () => void;
}

// 테이블이 보여 줄 값
interface TableValues {
  players: CardPlayer[];
  pot: number;
  phase: string;
  street: string;
  notice?: string;
  busy?: boolean;
  // 준비 화면을 편집할 수 있을 때만 들어오며, 각 조작은 모드에 따라 있을 수도 없을 수도 있다
  setup?: TableSetup;
  handKey?: string;
  boardReveal?: GameSession['boardReveal'];
  // 새 핸드마다 하나씩 올라가며, 오를 때마다 펠트 빛 효과를 다시 재생한다
  handCue?: number;
  selection?: CardSelection;
  viewSeat?: number;
  potLabel?: string;
  // 팟이 여럿일 때의 이전·다음 이동 조작과 현재 위치
  navigation?: { previous: () => void; next: () => void; index: number; count: number };
}

// 테이블이 부모에게 알리는 입력 이벤트
interface TableEvents {
  onSelect?: (id: string) => void;
  onPot?: () => void;
}
