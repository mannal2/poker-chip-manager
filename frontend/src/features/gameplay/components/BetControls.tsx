// 베팅 조작부에서 발생하는 버튼 입력 종류
/** Draft inputs (CHIP, CLEAR, DRAFT_ALL, SUBMIT) and direct betting commands. */
export type BetAction = 'CHECK' | 'CALL' | 'FOLD' | 'DRAFT_ALL' | 'CHIP' | 'CLEAR' | 'SUBMIT';

// 베팅 조작부가 화면에 보여 줄 값
export interface BetControlsValues {
  call?: number;
  canUndo?: boolean;
  busy?: boolean;
  canBet?: boolean;
  submitAllowed?: boolean;
  maxAdditional?: number;
  draftAmount?: number;
}

// 베팅 조작부가 부모에게 알리는 입력 이벤트
export interface BetControlsEvents {
  onAction?: (action: BetAction, amount?: number) => void;
  onUndo?: () => void;
}

type ActionHandler = NonNullable<BetControlsEvents['onAction']>;

const CHIP_VALUES = [5, 10, 50, 100];
const noop = () => {};

// 취소/체크·콜/폴드/올인과 칩 버튼으로 이뤄진 베팅 조작부
export function BetControls({
  call = 0,
  canUndo = false,
  busy = false,
  canBet = true,
  submitAllowed = true,
  maxAdditional = Infinity,
  draftAmount = 0,
  onAction = noop,
  onUndo = noop,
}: BetControlsValues & BetControlsEvents) {
  const locked = busy || !canBet;
  return (
    <>
      <div className="bet-top">
        <UndoButton canUndo={canUndo} busy={busy} onUndo={onUndo} />
        <CallButton call={call} locked={locked} onAction={onAction} />
        <FoldButton call={call} locked={locked} onAction={onAction} />
        <ActionButton action="DRAFT_ALL" locked={locked} onAction={onAction}>
          올인
        </ActionButton>
      </div>
      <div className="bet-bottom">
        {CHIP_VALUES.map((chip) => (
          <ChipButton
            key={chip}
            chip={chip}
            draftAmount={draftAmount}
            maxAdditional={maxAdditional}
            locked={locked}
            onAction={onAction}
          />
        ))}
      </div>
      <div className="bet-confirm">
        <ActionButton action="CLEAR" label="미확정 입력 초기화" locked={locked} onAction={onAction}>
          CLEAR
        </ActionButton>
        <SubmitButton submitAllowed={submitAllowed} locked={locked} onAction={onAction} />
      </div>
    </>
  );
}

// 직전 행동을 되돌리는 버튼
function UndoButton({
  canUndo,
  busy,
  onUndo,
}: {
  canUndo: boolean;
  busy: boolean;
  onUndo: () => void;
}) {
  return (
    <button aria-disabled={!canUndo || busy} data-unavailable={!canUndo} onClick={onUndo}>
      취소
    </button>
  );
}

// 낼 금액이 있으면 콜, 없으면 체크를 보내는 버튼
function CallButton({
  call,
  locked,
  onAction,
}: {
  call: number;
  locked: boolean;
  onAction: ActionHandler;
}) {
  return (
    <button aria-disabled={locked} onClick={() => onAction(callActionOf(call))}>
      {callLabelOf(call)}
    </button>
  );
}

// 낼 금액이 있을 때만 폴드를 보내는 버튼
function FoldButton({
  call,
  locked,
  onAction,
}: {
  call: number;
  locked: boolean;
  onAction: ActionHandler;
}) {
  return (
    <button
      aria-disabled={locked || call === 0}
      data-unavailable={call === 0}
      onClick={() => {
        if (call > 0) onAction('FOLD');
      }}
    >
      폴드
    </button>
  );
}

// 한도를 넘지 않을 때 칩 금액을 초안에 더하는 버튼
function ChipButton({
  chip,
  draftAmount,
  maxAdditional,
  locked,
  onAction,
}: {
  chip: number;
  draftAmount: number;
  maxAdditional: number;
  locked: boolean;
  onAction: ActionHandler;
}) {
  const overLimit = exceedsLimit(draftAmount, chip, maxAdditional);
  return (
    <button
      className="chip"
      data-chip={chip}
      aria-label={`${chip}칩 추가`}
      aria-disabled={locked || overLimit}
      data-unavailable={overLimit}
      onClick={() => onAction('CHIP', chip)}
    >
      <span>{chip}</span>
    </button>
  );
}

// 초안이 제출 가능할 때 베팅을 확정하는 버튼
function SubmitButton({
  submitAllowed,
  locked,
  onAction,
}: {
  submitAllowed: boolean;
  locked: boolean;
  onAction: ActionHandler;
}) {
  return (
    <button
      className="primary"
      aria-disabled={locked || !submitAllowed}
      data-unavailable={!submitAllowed}
      onClick={() => onAction('SUBMIT')}
    >
      BET
    </button>
  );
}

// 조건 없이 한 가지 입력을 보내는 버튼
function ActionButton({
  action,
  label,
  locked,
  onAction,
  children,
}: {
  action: BetAction;
  label?: string;
  locked: boolean;
  onAction: ActionHandler;
  children: string;
}) {
  return (
    <button aria-disabled={locked} aria-label={label} onClick={() => onAction(action)}>
      {children}
    </button>
  );
}

// 낼 금액 유무에 따라 보낼 입력
function callActionOf(call: number): BetAction {
  return call ? 'CALL' : 'CHECK';
}

// 낼 금액 유무에 따라 버튼에 보여 줄 문구
function callLabelOf(call: number) {
  return call ? `콜 ${call.toLocaleString('ko-KR')}` : '체크';
}

// 칩을 더하면 이번 행동의 최대 추가 금액을 넘는지 판단한다
function exceedsLimit(draftAmount: number, chip: number, maxAdditional: number) {
  return draftAmount + chip > maxAdditional;
}
