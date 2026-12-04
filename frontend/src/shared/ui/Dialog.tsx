import {
  useEffect,
  useRef,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import { useScreenFit } from '../hooks/useScreenFit';

// 모달 대화상자를 표시하고, 닫기가 허용된 경우 취소 이벤트나 설정에 따른 바깥 클릭으로 닫는다
export function Dialog(props: DialogValues & DialogEvents) {
  const {
    title,
    onClose,
    scrollable = false,
    dismissOutside = false,
    closeDisabled = false,
  } = props;
  const ref = useModalDialog(scrollable);
  const outsideDismiss = useOutsideDismiss(ref, !closeDisabled && dismissOutside, onClose);
  return (
    <dialog
      ref={ref}
      className={scrollable ? 'scrollable' : undefined}
      aria-label={title}
      onPointerDown={outsideDismiss.onPointerDown}
      onClick={outsideDismiss.onClick}
      onCancel={(event) => cancelDialog(event, closeDisabled, onClose)}
    >
      {(props.showTitle ?? true) && <h2>{title}</h2>}
      {props.children}
      <DialogActions
        actions={props.actions}
        stacked={props.stackActions ?? false}
        showClose={!dismissOutside}
        closeDisabled={closeDisabled}
        onClose={onClose}
      />
    </dialog>
  );
}

// 닫기 버튼과 호출하는 쪽이 넣은 선택지를 담는 하단 버튼 줄
function DialogActions(
  props: {
    actions?: ReactNode;
    stacked: boolean;
    showClose: boolean;
    closeDisabled: boolean;
  } & DialogEvents,
) {
  const { showClose } = props;
  if (!props.actions && !showClose) return null;
  return (
    <div className={actionsClassOf(props.stacked)}>
      {showClose && (
        <button className="dialog-close" disabled={props.closeDisabled} onClick={props.onClose}>
          닫기
        </button>
      )}
      {props.actions}
    </div>
  );
}

// ─── 훅 ───

// 화면 맞춤을 적용한 대화상자를 처음 그릴 때 모달로 연다
function useModalDialog(scrollable: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useScreenFit(ref, scrollable);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return ref;
}

// 바깥에서 누르기 시작해 바깥에서 뗀 클릭만 닫기로 처리한다
function useOutsideDismiss(
  ref: RefObject<HTMLDialogElement | null>,
  enabled: boolean,
  onClose: () => void,
) {
  const startedOutside = useRef(false);
  return {
    onPointerDown: (event: PointerEvent) => {
      startedOutside.current = isOutside(ref.current!, event.clientX, event.clientY);
    },
    onClick: (event: MouseEvent) => {
      if (
        enabled &&
        startedOutside.current &&
        isOutside(ref.current!, event.clientX, event.clientY)
      )
        onClose();
      startedOutside.current = false;
    },
  };
}

// ─── 이벤트 처리 ───

// Esc 취소의 기본 닫기를 막고, 닫기가 허용될 때만 닫는다
function cancelDialog(event: SyntheticEvent, closeDisabled: boolean, onClose: () => void) {
  event.preventDefault();
  if (!closeDisabled) onClose();
}

// ─── 값 계산 ───

// 좌표가 대화상자 영역 밖인지 판단한다
function isOutside(element: HTMLElement, x: number, y: number) {
  const r = element.getBoundingClientRect();
  return x < r.left || x > r.right || y < r.top || y > r.bottom;
}

// 버튼을 세로로 쌓을지에 따라 버튼 줄 클래스를 고른다
function actionsClassOf(stacked: boolean) {
  return stacked ? 'dialog-actions stacked' : 'dialog-actions';
}

// ─── props 타입 ───

// 대화상자가 보여 줄 내용과 표시 방식
interface DialogValues {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  // 선택지가 여럿이라 한 줄이 좁을 때 버튼을 세로로 쌓고 닫기를 맨 아래에 둔다
  stackActions?: boolean;
  dismissOutside?: boolean;
  closeDisabled?: boolean;
  showTitle?: boolean;
  scrollable?: boolean;
}

// 대화상자가 호출하는 쪽에 알리는 닫기 이벤트
interface DialogEvents {
  onClose: () => void;
}
