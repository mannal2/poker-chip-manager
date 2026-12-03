import { useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Dialog } from '../../../shared/ui/Dialog';
import { Tabs } from '../../../shared/ui/Tabs';
import { normalizeName, renameError } from '../../../game/settings';
import { messageFor } from '../../gameplay/model/errorMessages';
import { seatOptions, type SeatOption } from '../../gameplay/model/buyIn';
import { SeatField } from '../../gameplay/components/SeatField';
import { BuyInGuide, ReentrySeat, WaitingBuyIns } from '../../gameplay/components/BuyInParts';
import type { GameCommand, GameState } from '../../../game/types';
import '../../gameplay/styles/buyIn.css';

// 새 플레이어나 탈락자를 자리에 앉히고 대기 중인 바이인을 취소하는 대화상자
export function BuyInDialog(props: BuyInDialogValues & BuyInDialogEvents) {
  const { busy } = props;
  const form = useBuyInForm();
  const screen = buyInScreenOf(props.state, busy, form);
  const actions = buyInActionsOf(props, form, screen);
  return (
    <Dialog
      title="바이인"
      scrollable
      onClose={props.onClose}
      actions={<SubmitButton ready={screen.ready} onSubmit={actions.submit} />}
    >
      <div className="buy-in">
        {screen.waiting.length > 0 && (
          <WaitingBuyIns waiting={screen.waiting} busy={busy} onCancel={actions.cancelWaiting} />
        )}
        <BuyInTabs mode={form.mode} disabled={busy} onSelect={form.chooseMode} />
        <BuyInTabPanel mode={form.mode}>
          <Panel shown={form.mode === 'new'}>
            <NameField field={screen.nameField} errorId={form.errorId} inputRef={form.nameInput} />
            <SeatField
              options={screen.options}
              seat={screen.seat}
              busy={busy}
              onChange={form.changeSeat}
            />
          </Panel>
          <Panel shown={form.mode === 'reentry'}>
            <ReentryPicker
              candidates={screen.candidates}
              picked={form.target}
              busy={busy}
              invalid={screen.pickError}
              errorId={form.pickErrorId}
              onPick={form.pickTarget}
            />
            {screen.person && (
              <ReentrySeat
                seated={screen.person.seated}
                options={screen.options}
                seat={screen.seat}
                busy={busy}
                onChange={form.changeSeat}
              />
            )}
          </Panel>
        </BuyInTabPanel>
        <BuyInGuide initial={props.state.settings.initial} />
      </div>
    </Dialog>
  );
}

// 준비가 덜 됐으면 누를 수 없게 보이는 바이인 버튼
function SubmitButton(props: { ready: boolean } & { onSubmit: () => void }) {
  return (
    <button className="primary" aria-disabled={!props.ready} onClick={props.onSubmit}>
      바이인
    </button>
  );
}

// 새 플레이어·재입장 탭. 탭 목록, 접근성 이름, id 접두어는 바이인 대화상자에서 고정이다
function BuyInTabs(props: { mode: Mode; disabled: boolean } & { onSelect: (mode: Mode) => void }) {
  return (
    <Tabs
      tabs={TABS}
      selected={props.mode}
      onSelect={props.onSelect}
      disabled={props.disabled}
      label="바이인 방식"
      idPrefix="buy-in"
    />
  );
}

// 선택한 탭과 연결된 탭 패널 영역
function BuyInTabPanel(props: { mode: Mode; children: ReactNode }) {
  return (
    <div role="tabpanel" id="buy-in-panel" aria-labelledby={`buy-in-tab-${props.mode}`}>
      <div className="buy-in-panels">{props.children}</div>
    </div>
  );
}

// 탭 내용 하나를 그리고 안 보이는 탭은 자리만 차지하게 숨긴다
function Panel(props: { shown: boolean; children: ReactNode }) {
  const { shown } = props;
  return (
    <div
      className={shown ? undefined : 'inactive'}
      aria-hidden={shown ? undefined : true}
      inert={!shown}
    >
      {props.children}
    </div>
  );
}

// 새 플레이어 이름 칸. 오류는 도움말 자리에 겹쳐 띄우고 도움말은 가리기만 해서 창 높이가 바뀌지 않게 한다
function NameField(props: {
  field: NameFieldState;
  errorId: string;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const { field, errorId } = props;
  const { error } = field;
  return (
    <div className="fields">
      <label>
        이름
        <input
          ref={props.inputRef}
          value={field.value}
          disabled={field.disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => field.onChange(e.target.value)}
        />
        <span className="field-note">
          <span className={error ? 'hint covered' : 'hint'} aria-hidden={error ? true : undefined}>
            {NAME_HELP}
          </span>
          {error && (
            <span id={errorId} className="field-error" role="alert">
              {error}
            </span>
          )}
        </span>
      </label>
    </div>
  );
}

// 재입장할 탈락자 목록과, 고르지 않고 바이인을 눌렀을 때의 안내
function ReentryPicker(
  props: {
    candidates: ReentryCandidate[];
    picked: string | null;
    busy: boolean;
    invalid: boolean;
    errorId: string;
  } & { onPick: (id: string) => void },
) {
  const { invalid, errorId } = props;
  return (
    <>
      {props.candidates.length === 0 ? (
        <p>재입장할 탈락자가 없습니다.</p>
      ) : (
        <div
          className="reentry-list"
          role="radiogroup"
          aria-label="재입장할 탈락자"
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid ? errorId : undefined}
        >
          {props.candidates.map((c) => (
            <label key={c.id}>
              <span>{c.name}</span>
              <input
                type="radio"
                name="reentry"
                checked={props.picked === c.id}
                disabled={props.busy}
                onChange={() => props.onPick(c.id)}
              />
            </label>
          ))}
        </div>
      )}
      {invalid && (
        <p id={errorId} className="field-error" role="alert">
          재입장할 탈락자를 골라 주세요.
        </p>
      )}
    </>
  );
}

// ─── 입력 상태 ───

// 바이인 방식, 이름, 재입장 대상, 고른 자리와 안내 표시 여부를 관리한다
function useBuyInForm() {
  const [mode, setMode] = useState<Mode>('new');
  const [name, setName] = useState('');
  const [target, setTarget] = useState<string | null>(null);
  const [seatKey, setSeatKey] = useState('');
  // 준비되지 않은 채 바이인을 눌렀는지. 빈 입력을 그 칸에서 안내하는 데 쓴다
  const [asked, setAsked] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const pickErrorId = useId();

  // 바이인 방식을 바꾸고 이전 방식에서 띄운 빈 입력 안내를 지운다
  function chooseMode(next: Mode) {
    setMode(next);
    setAsked(false);
  }

  return {
    mode,
    name,
    target,
    seatKey,
    asked,
    nameInput,
    errorId,
    pickErrorId,
    chooseMode,
    changeName: setName,
    pickTarget: setTarget,
    changeSeat: setSeatKey,
    markAsked: () => setAsked(true),
  };
}

// ─── 동작 ───

// 대화상자의 버튼이 부르는 바이인·바이인 취소 동작 묶음
function buyInActionsOf(
  events: BuyInDialogValues & BuyInDialogEvents,
  form: BuyInForm,
  screen: BuyInScreen,
) {
  return {
    submit: () => void submitBuyIn(events, form, screen),
    cancelWaiting: (playerId: string) => void events.onSubmit({ type: 'CANCEL_BUY_IN', playerId }),
  };
}

// 입력한 내용으로 바이인 명령을 보내고 성공하면 닫는다. 준비가 덜 됐으면 무엇이 빠졌는지 해당 칸에서 알린다
async function submitBuyIn(
  props: BuyInDialogValues & BuyInDialogEvents,
  form: BuyInForm,
  screen: BuyInScreen,
) {
  if (props.busy) return;
  if (!screen.ready || !screen.placement) {
    form.markAsked();
    if (form.mode === 'new') form.nameInput.current?.focus();
    return;
  }
  if (!(await props.onSubmit(buyInCommandOf(form, screen, screen.placement)))) return;
  props.onClose();
  props.onDone?.(joinedNameOf(form, screen));
}

// ─── 화면 상태 ───

// 게임 상태와 입력으로 자리 목록, 재입장 후보, 칸 오류, 바이인 가능 여부를 정한다
function buyInScreenOf(state: GameState, busy: boolean, form: BuyInForm) {
  const options = seatOptions(state);
  const seat = options.find((o) => o.key === form.seatKey) ?? options[0];
  const candidates = reentryCandidates(state);
  const person = candidates.find((c) => c.id === form.target);
  const nameCode = nameCodeOf(state, form);
  const placement = placementOf(form.mode, person, seat);
  return {
    options,
    seat,
    candidates,
    person,
    placement,
    nameField: {
      value: form.name,
      error: nameErrorOf(nameCode, form),
      disabled: busy,
      onChange: form.changeName,
    },
    pickError: form.asked && form.mode === 'reentry' && candidates.length > 0 && !person,
    ready:
      !busy &&
      !!placement &&
      (form.mode === 'new' ? form.name !== '' && !nameCode : person !== undefined),
    waiting: state.players.filter((p) => p.joining),
  };
}

// 새 플레이어 이름이 규칙에 맞지 않거나 살아 있는 플레이어와 겹치는 이유(빈 이름은 검사하지 않는다)
function nameCodeOf(state: GameState, form: BuyInForm) {
  if (form.mode !== 'new' || form.name === '') return null;
  const others = state.players.filter((p) => !p.eliminated).map((p) => p.name);
  return renameError(form.name, others);
}

// 이름 칸에 띄울 오류. 규칙 위반이 먼저이고, 빈 이름은 바이인을 누른 뒤에만 안내한다
function nameErrorOf(code: ReturnType<typeof nameCodeOf>, form: BuyInForm) {
  if (code) return messageFor(code);
  return form.asked && form.mode === 'new' && form.name === '' ? '이름을 입력해 주세요.' : '';
}

// 앉을 자리. 재입장은 원래 자리로만 하고, 원래 자리를 다른 플레이어가 차지했을 때만 고른 자리에 앉는다
function placementOf(
  mode: Mode,
  person: ReentryCandidate | undefined,
  seat: SeatOption | undefined,
) {
  if (mode === 'reentry' && person?.seated)
    return { kind: 'replace' as const, playerId: person.id };
  return seat?.placement;
}

// 보낼 바이인 명령. 새 플레이어는 이름을, 재입장은 대상 id를 담는다
function buyInCommandOf(
  form: BuyInForm,
  screen: BuyInScreen,
  placement: NonNullable<BuyInScreen['placement']>,
): GameCommand {
  if (form.mode === 'new') return { type: 'BUY_IN', name: form.name, placement };
  return { type: 'BUY_IN', placement, reentryOf: screen.person!.id };
}

// 바이인을 마친 뒤 알릴 이름. 새 플레이어는 정규화한 이름, 재입장은 원래 이름이다
function joinedNameOf(form: BuyInForm, screen: BuyInScreen) {
  if (form.mode === 'new') return normalizeName(form.name) ?? form.name.trim();
  return screen.person!.name;
}

// 같은 이름은 가장 높은 입장 번호 하나로 모아 재입장 대상 목록을 만든다. 살아 있는 플레이어와 같은 이름은 뺀다
function reentryCandidates(state: GameState): ReentryCandidate[] {
  const best = new Map<string, CandidateEntry>();
  for (const c of candidateEntriesOf(state)) {
    const key = c.name.toLowerCase();
    if (preferred(c, best.get(key))) best.set(key, c);
  }
  const alive = new Set(
    state.players.filter((p) => !p.eliminated).map((p) => p.name.toLowerCase()),
  );
  return [...best.entries()]
    .filter(([key]) => !alive.has(key))
    .map(([, c]) => ({ id: c.id, name: c.name, seated: c.seated }));
}

// 아직 앉아 있는 탈락자와, 새 참가자에게 자리를 내준 이전 플레이어
function candidateEntriesOf(state: GameState): CandidateEntry[] {
  const seated = state.players
    .filter((p) => p.eliminated && !p.joining)
    .map((p) => ({ id: p.id, name: p.name, entry: p.entry ?? 1, seated: true }));
  const replaced = (state.formerPlayers ?? [])
    .filter((f) => f.reason === 'replaced')
    .map((f) => ({ id: f.id, name: f.name, entry: f.entry, seated: false }));
  return [...seated, ...replaced];
}

// 입장 번호가 더 크거나, 같으면 아직 앉아 있는 쪽을 대표로 고른다
function preferred(c: CandidateEntry, old: CandidateEntry | undefined) {
  return !old || c.entry > old.entry || (c.entry === old.entry && c.seated && !old.seated);
}

// ─── 상수 ───

const TABS: readonly { id: Mode; label: string }[] = [
  { id: 'new', label: '새 플레이어' },
  { id: 'reentry', label: '재입장' },
];
const NAME_HELP = '다른 플레이어에게 보이는 이름입니다. 한글·영문·숫자·공백 1~10자로 정해 주세요.';

// ─── props 타입 ───

type Mode = 'new' | 'reentry';
type BuyInForm = ReturnType<typeof useBuyInForm>;
type BuyInScreen = ReturnType<typeof buyInScreenOf>;
// 재입장 대상 한 명(앉아 있는 탈락자인지 포함)
type ReentryCandidate = { id: string; name: string; seated: boolean };
// 대표를 고르기 위해 입장 번호까지 담은 재입장 후보
type CandidateEntry = ReentryCandidate & { entry: number };
// 이름 칸 하나를 그리는 데 필요한 값과 변경 콜백. 칸 단위로는 값과 콜백을 한 묶음으로 넘긴다
type NameFieldState = BuyInScreen['nameField'];

// 바이인 대화상자가 보여 줄 값
interface BuyInDialogValues {
  state: GameState;
  busy: boolean;
}

// 바이인 대화상자가 부모에게 알리는 이벤트
interface BuyInDialogEvents {
  onSubmit: (command: GameCommand) => Promise<boolean>;
  onClose: () => void;
  onDone?: (name: string) => void;
}
