import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type SyntheticEvent,
} from 'react';

// 이름을 그 자리에서 눌러 수정하는 입력 컴포넌트
export function InlineName(props: InlineNameValues & InlineNameEvents) {
  const { name, busy } = props;
  const editor = useNameEditor(props);
  return (
    <span className="inline-name" onPointerDown={stopEvent} onClick={stopEvent}>
      {editor.editing ? (
        <>
          <input
            autoFocus
            aria-label={editLabelOf(name)}
            {...refusalAttributesOf(editor.refusal, editor.refusalId)}
            disabled={busy}
            value={editor.draft}
            maxLength={MAX_NAME_LENGTH}
            onFocus={(e) => e.target.select()}
            onChange={(e) => editor.change(e.target.value)}
            onCompositionStart={() => editor.setComposing(true)}
            onCompositionEnd={() => editor.setComposing(false)}
            onBlur={editor.save}
            onKeyDown={editor.handleKey}
          />
          <RefusalMessage id={editor.refusalId} text={editor.refusal} />
        </>
      ) : (
        <button type="button" aria-label={editLabelOf(name)} disabled={busy} onClick={editor.start}>
          {name}
        </button>
      )}
    </span>
  );
}

// 저장이 거절된 이유를 입력 아래에 알린다
function RefusalMessage(props: { id: string; text: string }) {
  if (!props.text) return null;
  return (
    <span role="alert" id={props.id} className="inline-name-error">
      {props.text}
    </span>
  );
}

// ─── 훅 ───

// 편집 여부, 입력 중인 이름, 거절 이유와 저장·취소·입력 처리를 관리한다
function useNameEditor(props: InlineNameValues & InlineNameEvents) {
  const { name, onEditing } = props;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [refusal, setRefusal] = useState('');
  const refusalId = useId();
  const composing = useRef(false);
  const skipBlur = useRef(false);
  const value = useRef(name);
  const pending = useRef<Promise<boolean> | null>(null);
  useEndEditingOnUnmount(onEditing);

  // 편집 모드를 닫고 편집 종료를 알린다
  function close() {
    setRefusal('');
    setEditing(false);
    onEditing(false);
  }

  // 입력한 이름을 저장하고 저장 결과를 돌려준다. 저장 중이면 그 저장을 기다린다
  function save(): Promise<boolean> {
    if (pending.current) return pending.current;
    if (skipBlur.current || composing.current || props.busy) return Promise.resolve(false);
    const result = props.onSave(value.current);
    if (typeof result === 'string') {
      setRefusal(result);
      return Promise.resolve(false);
    }
    if (result === false) return Promise.resolve(false);
    skipBlur.current = true;
    close();
    pending.current = Promise.resolve(result).then((saved) => {
      pending.current = null;
      return saved;
    });
    return pending.current;
  }

  // 현재 이름으로 편집을 시작하고, 바깥에서 편집을 마칠 수 있도록 저장 함수를 알린다
  function start() {
    skipBlur.current = false;
    value.current = name;
    setDraft(name);
    setEditing(true);
    onEditing(true, save);
  }

  // 입력값을 바꾸고 이전 거절 이유를 지운다
  function change(text: string) {
    value.current = text;
    setDraft(text);
    setRefusal('');
  }

  // 저장하지 않고 편집을 닫는다. 이어서 오는 blur가 저장하지 않게 한다
  function cancel() {
    skipBlur.current = true;
    close();
  }

  // Esc는 취소, 한글 조합 중이 아닌 Enter는 저장으로 처리하고, 키 입력이 테이블로 퍼지지 않게 한다
  function handleKey(e: KeyboardEvent<HTMLInputElement>) {
    e.stopPropagation();
    if (e.key === 'Escape') cancel();
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing && !composing.current) {
      e.preventDefault();
      save();
    }
  }

  // 한글 조합 중인지 기록한다
  function setComposing(on: boolean) {
    composing.current = on;
  }

  return { editing, draft, refusal, refusalId, save, start, change, handleKey, setComposing };
}

// 최신 편집 알림 콜백을 기억해 두고, 컴포넌트가 사라질 때 편집 종료를 알린다
function useEndEditingOnUnmount(onEditing: InlineNameEvents['onEditing']) {
  const editingCallback = useRef(onEditing);
  useLayoutEffect(() => {
    editingCallback.current = onEditing;
  });
  useLayoutEffect(() => () => editingCallback.current(false), []);
}

// ─── 이벤트 처리 ───

// 이름 칸의 누르기와 클릭이 좌석 선택·드래그로 퍼지지 않게 한다
function stopEvent(e: SyntheticEvent) {
  e.stopPropagation();
}

// ─── 값 계산 ───

// 이름 수정 입력과 버튼의 접근성 이름
function editLabelOf(name: string) {
  return name + ' 이름 수정';
}

// 거절 이유가 있으면 입력을 잘못된 값으로 표시하고 이유 문구와 연결한다
function refusalAttributesOf(refusal: string, refusalId: string) {
  return refusal ? { 'aria-invalid': true, 'aria-describedby': refusalId } : {};
}

// ─── 상수 ───

const MAX_NAME_LENGTH = 10;

// ─── props 타입 ───

// 이름 칸이 보여 줄 값
interface InlineNameValues {
  name: string;
  busy: boolean;
}

// 이름 칸이 부모에게 알리는 이벤트
interface InlineNameEvents {
  // 문자열을 돌려주면 저장을 거절한 이유로 보고 편집을 유지한 채 입력 아래에 띄운다
  onSave: (name: string) => boolean | string | Promise<boolean>;
  onEditing: (editing: boolean, finish?: () => Promise<boolean>) => void;
}
