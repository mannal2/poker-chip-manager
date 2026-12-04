import { useState, type ReactNode } from 'react';
import { Dialog } from '../../../shared/ui/Dialog';
import { Tabs } from '../../../shared/ui/Tabs';
import type { EntryField, OnlineController, OnlineView } from '../session/onlineController';

// 방 만들기와 방 참가를 탭으로 나눠 입력을 받고 기존 자리 복구를 제공한다
export function OnlineEntry(props: OnlineEntryValues & OnlineEntryConnection) {
  const form = useEntryForm(props.controller);
  const actions = entryActionsOf(props.controller, form);
  const screen = entryScreenOf(props.view, form.tab);
  const fields = entryFieldsOf(form, screen);
  if (screen.waiting) return <ApprovalWaiting kind={screen.waiting} />;
  return (
    <>
      <EntryTabs tab={form.tab} disabled={screen.pending} onSelect={form.choose} />
      <EntryPanel tab={form.tab}>
        {form.tab === 'create' ? (
          <CreatePanel name={fields.name} pending={screen.pending} onCreate={actions.create} />
        ) : (
          <JoinPanel
            code={fields.code}
            name={fields.name}
            pending={screen.pending}
            onJoin={actions.join}
            onRecover={actions.recover}
          />
        )}
      </EntryPanel>
      <EntryStatus text={screen.status} />
      {screen.showBuyInOffer && (
        <BuyInOffer onRequest={actions.requestBuyIn} onClose={actions.dismiss} />
      )}
      {screen.showRetry && <button onClick={actions.retry}>다시 시도</button>}
    </>
  );
}

// 방 만들기·방 참가 탭. 탭 목록, 접근성 이름, id 접두어는 입장 화면에서 고정이다
function EntryTabs(props: { tab: Tab; disabled: boolean } & { onSelect: (tab: Tab) => void }) {
  return (
    <Tabs
      tabs={TABS}
      selected={props.tab}
      onSelect={props.onSelect}
      disabled={props.disabled}
      label="입장 방법"
      idPrefix="entry"
    />
  );
}

// 선택한 탭과 연결된 탭 패널 영역
function EntryPanel(props: { tab: Tab; children: ReactNode }) {
  return (
    <div
      className="entry-panel"
      id="entry-panel"
      role="tabpanel"
      aria-labelledby={`entry-tab-${props.tab}`}
    >
      {props.children}
    </div>
  );
}

// 방 만들기 탭: 이름 칸과 방 만들기 버튼
function CreatePanel(props: { name: EntryFieldState } & PendingValues & { onCreate: () => void }) {
  return (
    <>
      <NameField field={props.name} />
      <button className="primary" disabled={props.pending} onClick={props.onCreate}>
        방 만들기
      </button>
    </>
  );
}

// 방 참가 탭: 방 코드·이름 칸, 방 참가 버튼, 기존 플레이어 복구 버튼
function JoinPanel(
  props: { code: EntryFieldState; name: EntryFieldState } & PendingValues & {
      onJoin: () => void;
      onRecover: () => void;
    },
) {
  const { pending } = props;
  return (
    <>
      <CodeField field={props.code} />
      <NameField field={props.name} />
      <button className="primary" disabled={pending} onClick={props.onJoin}>
        방 참가
      </button>
      <p className="entry-help">이전에 이 방에 참가했던 플레이어만 사용할 수 있습니다.</p>
      <button disabled={pending} onClick={props.onRecover}>
        기존 플레이어로 복구
      </button>
    </>
  );
}

// 방 참가 탭의 방 코드 칸
function CodeField(props: { field: EntryFieldState }) {
  const { field } = props;
  return (
    <EntryInput field="code" label="방 코드" error={field.error}>
      {(aria) => (
        <input
          name="code"
          value={field.value}
          onChange={(event) => field.onChange(event.target.value)}
          disabled={field.disabled}
          autoCapitalize="characters"
          {...aria}
        />
      )}
    </EntryInput>
  );
}

// 두 탭이 함께 쓰는 내 이름 칸
function NameField(props: { field: EntryFieldState }) {
  const { field } = props;
  return (
    <EntryInput field="name" label="내 이름" error={field.error} help={NAME_HELP}>
      {(aria) => (
        <input
          name="name"
          value={field.value}
          onChange={(event) => field.onChange(event.target.value)}
          disabled={field.disabled}
          {...aria}
        />
      )}
    </EntryInput>
  );
}

// 입력 칸 하나와 그 아래의 도움말 또는 칸 오류를 그린다
function EntryInput(props: {
  field: EntryField;
  label: string;
  error: string | null;
  help?: string;
  children: (aria: EntryAria) => ReactNode;
}) {
  const { field, error, help } = props;
  return (
    <div className="entry-field">
      <label>
        {props.label}
        {props.children(entryAriaOf(field, error, help))}
      </label>
      {error ? (
        <p role="alert" id={errorIdOf(field)} className="field-error">
          {error}
        </p>
      ) : (
        help && (
          <p id={helpIdOf(field)} className="entry-help">
            {help}
          </p>
        )
      )}
    </div>
  );
}

// 연결 중이거나 승인을 기다리는 중일 때의 안내 문구
function EntryStatus(props: { text: string | null }) {
  if (!props.text) return null;
  return <p role="status">{props.text}</p>;
}

// 참가하려는 방의 게임이 이미 진행 중일 때 바이인 신청을 권하는 대화상자
function BuyInOffer(props: { onRequest: () => void; onClose: () => void }) {
  return (
    <Dialog
      title="바이인 신청"
      onClose={props.onClose}
      actions={
        <button className="primary" onClick={props.onRequest}>
          바이인 신청
        </button>
      }
    >
      <p>게임이 진행 중입니다. 바이인을 신청할까요?</p>
    </Dialog>
  );
}

// 방장 승인을 기다리는 동안 보낸 신청의 종류와 대기 안내만 보여 준다
function ApprovalWaiting(props: { kind: WaitingKind }) {
  return (
    <>
      <p>{props.kind} 신청을 보냈습니다.</p>
      <p role="status">방장의 승인을 기다리고 있습니다.</p>
    </>
  );
}

// ─── 입력 상태 ───

// 이름·방 코드 입력과 선택한 탭을 관리한다. 입력을 고치거나 탭을 바꾸면 해당 칸 오류를 지운다
function useEntryForm(controller: OnlineController) {
  const [name, setName] = useState('');
  const [code, setCode] = useState(initialCodeOf);
  const [tab, setTab] = useState<Tab>(() => (code ? 'join' : 'create'));

  // 이름 입력을 바꾸고 이름 칸 오류를 지운다
  function changeName(value: string) {
    setName(value);
    controller.clearFieldError('name');
  }

  // 방 코드 입력을 정규화해 바꾸고 방 코드 칸 오류를 지운다
  function changeCode(value: string) {
    setCode(normalizeCode(value));
    controller.clearFieldError('code');
  }

  // 탭을 바꾸고 이전 탭에서 남은 칸 오류를 지운다
  function choose(next: Tab) {
    if (next === tab) return;
    controller.clearFieldError('name');
    controller.clearFieldError('code');
    setTab(next);
  }

  return { name, code, tab, changeName, changeCode, choose };
}

// ─── 동작 ───

// 입장 화면의 버튼이 부르는 컨트롤러 명령 묶음
function entryActionsOf(controller: OnlineController, form: EntryForm) {
  return {
    create: () => void controller.create(form.name),
    join: () => void controller.join(form.code, form.name),
    recover: () => void controller.requestRecovery(form.code, form.name),
    requestBuyIn: () => void controller.requestBuyIn(form.code, form.name),
    dismiss: () => controller.dismissError(),
    retry: () => void controller.retry(),
  };
}

// ─── 화면 상태 ───

// 컨트롤러 화면 값과 선택한 탭으로 무엇을 보여 줄지 정한다
function entryScreenOf(view: OnlineView, tab: Tab) {
  return {
    waiting: waitingKindOf(view),
    pending: view.pending,
    nameError: fieldErrorOf(view, 'name'),
    codeError: fieldErrorOf(view, 'code'),
    status: statusTextOf(view.phase),
    // 방 참가 탭에서 게임이 이미 진행 중이라는 거절을 받으면 바이인 신청을 권한다
    showBuyInOffer: tab === 'join' && view.phase === 'entry' && view.errorCode === 'NOT_WAITING',
    // 요청이 결과 불명으로 멈춰 오류를 표시 중이면 다시 시도를 제공한다
    showRetry: !!(view.pending && view.error),
  };
}

// 이름·방 코드 칸의 값, 오류, 비활성 여부, 변경 콜백을 칸마다 묶는다
function entryFieldsOf(form: EntryForm, screen: EntryScreen) {
  return {
    name: fieldStateOf(form.name, screen.nameError, screen.pending, form.changeName),
    code: fieldStateOf(form.code, screen.codeError, screen.pending, form.changeCode),
  };
}

// 입력 칸 하나의 묶음
function fieldStateOf(
  value: string,
  error: string | null,
  disabled: boolean,
  onChange: (value: string) => void,
): EntryFieldState {
  return { value, error, disabled, onChange };
}

// 방장 승인을 기다리는 신청이 있으면 그 종류
function waitingKindOf(view: OnlineView): WaitingKind | null {
  if (view.phase === 'recovering' && view.recovery?.status === 'PENDING') return '복구';
  if (view.phase === 'buying-in' && view.buyIn?.status === 'PENDING') return '바이인';
  return null;
}

// 연결 중이면 연결 안내, 복구·바이인 신청 중이면 승인 대기 안내
function statusTextOf(phase: OnlineView['phase']) {
  if (phase === 'joining') return '방에 연결하고 있습니다.';
  if (phase === 'recovering' || phase === 'buying-in') return '방장의 승인을 기다리고 있습니다.';
  return null;
}

// 서버 오류가 이 칸에 묶여 있으면 그 오류 문구
function fieldErrorOf(view: OnlineView, field: EntryField) {
  return view.errorField === field ? view.error : null;
}

// 칸 오류가 있으면 잘못된 값으로 표시하고 오류 문구를, 없으면 도움말을 입력과 연결한다
function entryAriaOf(field: EntryField, error: string | null, help: string | undefined): EntryAria {
  const describedBy = error ? errorIdOf(field) : help ? helpIdOf(field) : undefined;
  return {
    ...(error ? { 'aria-invalid': true as const } : {}),
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
  };
}

// 칸 오류 문구의 DOM id
function errorIdOf(field: EntryField) {
  return `entry-${field}-error`;
}

// 칸 도움말의 DOM id
function helpIdOf(field: EntryField) {
  return `entry-${field}-help`;
}

// 주소의 code 값을 방 코드 형식으로 바꾼 초기 방 코드
function initialCodeOf() {
  return normalizeCode(new URLSearchParams(location.search).get('code') ?? '');
}

// 영문과 숫자만 남긴 뒤 소문자를 대문자로 바꾼다
function normalizeCode(value: string) {
  return value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

// ─── 상수 ───

const NAME_HELP = '다른 플레이어에게 보이는 이름입니다. 한글·영문·숫자·공백 1~10자로 정해 주세요.';
const TABS = [
  { id: 'create', label: '방 만들기' },
  { id: 'join', label: '방 참가' },
] as const;

// ─── props 타입 ───

type Tab = (typeof TABS)[number]['id'];
type WaitingKind = '복구' | '바이인';
type EntryForm = ReturnType<typeof useEntryForm>;
type EntryScreen = ReturnType<typeof entryScreenOf>;
// 입력 칸에 붙이는 오류·설명 연결 속성
type EntryAria = { 'aria-invalid'?: true; 'aria-describedby'?: string };

// 입장 화면이 보여 줄 컨트롤러 화면 값
interface OnlineEntryValues {
  view: OnlineView;
}

// 입장 화면이 입력과 명령을 연결하는 컨트롤러. 이 진입 컴포넌트만 받고, 하위 조각에는 onX 콜백으로 넘긴다
interface OnlineEntryConnection {
  controller: OnlineController;
}

// 입력 칸 하나를 그리는 데 필요한 값과 변경 콜백. 칸 단위로는 값과 콜백을 한 묶음으로 넘긴다
type EntryFieldState = {
  value: string;
  error: string | null;
  disabled: boolean;
  onChange: (value: string) => void;
};

// 요청 처리 중이라 버튼을 누를 수 없는지
type PendingValues = { pending: boolean };
