import { useState, type ReactNode } from 'react';
import { Dialog } from '../../../shared/ui/Dialog';
import { Tabs } from '../../../shared/ui/Tabs';
import type { EntryField, OnlineController, OnlineView } from '../session/onlineController';

// 방 만들기와 방 참가를 탭으로 나눠 입력을 받고 기존 자리 복구를 제공한다
export function OnlineEntry(props: OnlineEntryValues & OnlineEntryEvents) {
  const { view, controller } = props;
  const form = useEntryForm(controller);
  const waiting = waitingKindOf(view);
  if (waiting) return <ApprovalWaiting kind={waiting} />;
  return (
    <>
      <Tabs
        tabs={TABS}
        selected={form.tab}
        onSelect={form.choose}
        disabled={view.pending}
        label="입장 방법"
        idPrefix="entry"
      />
      <div
        className="entry-panel"
        id="entry-panel"
        role="tabpanel"
        aria-labelledby={`entry-tab-${form.tab}`}
      >
        {form.tab === 'create' ? (
          <CreatePanel view={view} form={form} controller={controller} />
        ) : (
          <JoinPanel view={view} form={form} controller={controller} />
        )}
      </div>
      <EntryStatus phase={view.phase} />
      {form.tab === 'join' && <BuyInOffer view={view} form={form} controller={controller} />}
      {view.pending && view.error && (
        <button onClick={() => void controller.retry()}>다시 시도</button>
      )}
    </>
  );
}

// 방 만들기 탭: 이름 칸과 방 만들기 버튼
function CreatePanel(props: FormValues & OnlineEntryEvents) {
  const { view, form } = props;
  return (
    <>
      <NameField view={view} form={form} />
      <button
        className="primary"
        disabled={view.pending}
        onClick={() => void props.controller.create(form.name)}
      >
        방 만들기
      </button>
    </>
  );
}

// 방 참가 탭: 방 코드·이름 칸, 방 참가 버튼, 기존 플레이어 복구 버튼
function JoinPanel(props: FormValues & OnlineEntryEvents) {
  const { view, form, controller } = props;
  return (
    <>
      <EntryInput field="code" label="방 코드" error={fieldErrorOf(view, 'code')}>
        {(aria) => (
          <input
            name="code"
            value={form.code}
            onChange={(event) => form.changeCode(event.target.value)}
            disabled={view.pending}
            autoCapitalize="characters"
            {...aria}
          />
        )}
      </EntryInput>
      <NameField view={view} form={form} />
      <button
        className="primary"
        disabled={view.pending}
        onClick={() => void controller.join(form.code, form.name)}
      >
        방 참가
      </button>
      <p className="entry-help">이전에 이 방에 참가했던 플레이어만 사용할 수 있습니다.</p>
      <button
        disabled={view.pending}
        onClick={() => void controller.requestRecovery(form.code, form.name)}
      >
        기존 플레이어로 복구
      </button>
    </>
  );
}

// 두 탭이 함께 쓰는 내 이름 칸
function NameField(props: FormValues) {
  const { view, form } = props;
  return (
    <EntryInput field="name" label="내 이름" error={fieldErrorOf(view, 'name')} help={NAME_HELP}>
      {(aria) => (
        <input
          name="name"
          value={form.name}
          onChange={(event) => form.changeName(event.target.value)}
          disabled={view.pending}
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
  children: (aria: { 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode;
}) {
  const { field, error, help } = props;
  const errorId = `entry-${field}-error`;
  const helpId = `entry-${field}-help`;
  const describedBy = error ? errorId : help ? helpId : undefined;
  return (
    <div className="entry-field">
      <label>
        {props.label}
        {props.children({
          ...(error ? { 'aria-invalid': true as const } : {}),
          ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        })}
      </label>
      {error ? (
        <p role="alert" id={errorId} className="field-error">
          {error}
        </p>
      ) : (
        help && (
          <p id={helpId} className="entry-help">
            {help}
          </p>
        )
      )}
    </div>
  );
}

// 방에 연결하는 중이거나 방장 승인을 기다리는 중임을 알린다
function EntryStatus(props: { phase: OnlineView['phase'] }) {
  if (props.phase === 'joining') return <p role="status">방에 연결하고 있습니다.</p>;
  if (props.phase === 'recovering' || props.phase === 'buying-in')
    return <p role="status">방장의 승인을 기다리고 있습니다.</p>;
  return null;
}

// 참가하려는 방의 게임이 이미 진행 중이면 바이인 신청을 권한다
function BuyInOffer(props: FormValues & OnlineEntryEvents) {
  const { view, form, controller } = props;
  if (view.phase !== 'entry' || view.errorCode !== 'NOT_WAITING') return null;
  return (
    <Dialog
      title="바이인 신청"
      onClose={() => controller.dismissError()}
      actions={
        <button
          className="primary"
          onClick={() => void controller.requestBuyIn(form.code, form.name)}
        >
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

// ─── 훅 ───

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

// ─── 값 계산 ───

// 주소의 code 값을 방 코드 형식으로 바꾼 초기 방 코드
function initialCodeOf() {
  return normalizeCode(new URLSearchParams(location.search).get('code') ?? '');
}

// 영문과 숫자만 남긴 뒤 소문자를 대문자로 바꾼다
function normalizeCode(value: string) {
  return value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

// 방장 승인을 기다리는 신청이 있으면 그 종류
function waitingKindOf(view: OnlineView): WaitingKind | null {
  if (view.phase === 'recovering' && view.recovery?.status === 'PENDING') return '복구';
  if (view.phase === 'buying-in' && view.buyIn?.status === 'PENDING') return '바이인';
  return null;
}

// 서버 오류가 이 칸에 묶여 있으면 그 오류 문구
function fieldErrorOf(view: OnlineView, field: EntryField) {
  return view.errorField === field ? view.error : null;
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

// 입장 화면이 보여 줄 컨트롤러 화면 값
interface OnlineEntryValues {
  view: OnlineView;
}

// 입장 화면이 입력을 전달하는 컨트롤러
interface OnlineEntryEvents {
  controller: OnlineController;
}

// 입장 화면 조각이 함께 받는 화면 값과 입력 상태
type FormValues = OnlineEntryValues & { form: EntryForm };
