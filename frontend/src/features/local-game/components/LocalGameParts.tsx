import { Dialog } from '../../../shared/ui/Dialog';
import { UpdateNotice } from '../../pwa/UpdateNotice';
import type { UpdateStatus } from '../../pwa/register';
import { StorageErrorDetails } from './StorageErrorDetails';
import type { AppState } from '../model/appState';

// 단일 기기 화면을 이루는 복원 실패 안내, 안내 줄, 대화상자, 토스트 조각 모음.
// 최상위 <main>은 여기에 두지 않는다. 화면 맞춤이 처음 붙은 <main> 하나를 계속 지켜보므로, 상태가 바뀌어도 같은 요소가 유지되도록 본 화면이 직접 그린다

// 저장된 게임을 불러오지 못했을 때 다시 시도와 새 토너먼트 시작을 고르게 하는 안내
export function RestoreErrorContent(
  props: { error: string } & { onRetry: () => void; onRestart: () => void },
) {
  return (
    <>
      <p role="alert">저장된 게임을 불러오지 못했습니다.</p>
      {props.error && <p>{props.error}</p>}
      <p>먼저 다시 시도를 눌러 보세요. 새 토너먼트를 시작하면 저장된 게임과 기록이 지워집니다.</p>
      <button onClick={props.onRetry}>다시 시도</button>
      <button onClick={props.onRestart}>새 토너먼트 시작</button>
      <StorageErrorDetails />
    </>
  );
}

// 저장 오류나 조작권 상실을 알리고, 상황에 맞는 다시 시도·이어하기 버튼을 보여 준다
export function StatusNotice(
  props: { error: string; status: AppState['status'] } & {
    onRetry: () => void;
    onContinue: () => void;
  },
) {
  const { status } = props;
  if (!props.error) return null;
  return (
    <div className="notice" role="alert">
      {props.error}
      {status === 'storageError' && <button onClick={props.onRetry}>다시 시도</button>}
      {status === 'controlLost' && <button onClick={props.onContinue}>이 창에서 이어하기</button>}
      {status === 'storageError' && <StorageErrorDetails />}
    </div>
  );
}

// 홈 화면에서 오프라인 사용 준비가 실패한 이유를 알린다
export function OfflineNotice(props: { text: string }) {
  if (!props.text) return null;
  return (
    <p className="notice" role="alert">
      {props.text}
    </p>
  );
}

// 앱 업데이트 확인·적용 대화상자
export function UpdateDialog(
  props: {
    updateStatus: UpdateStatus;
    updateError: string;
    automatic: boolean;
    canApply: boolean;
    closeDisabled: boolean;
  } & { onClose: () => void; onCheck: () => void; onApply: () => void },
) {
  return (
    <Dialog
      dismissOutside
      closeDisabled={props.closeDisabled}
      title="앱 업데이트"
      onClose={props.onClose}
    >
      <UpdateNotice
        updateStatus={props.updateStatus}
        updateError={props.updateError}
        automatic={props.automatic}
        onLater={props.onClose}
        canApply={props.canApply}
        onCheck={props.onCheck}
        onApply={props.onApply}
      />
    </Dialog>
  );
}

// 되돌릴 수 없는 단계를 확인받는 대화상자. 묻는 중일 때만 보인다
export function ConfirmationDialog(
  props: { message: string | null } & { onAnswer: (accepted: boolean) => void },
) {
  const { onAnswer } = props;
  if (props.message === null) return null;
  return (
    <Dialog
      title="새 토너먼트"
      onClose={() => onAnswer(false)}
      actions={
        <button className="primary" onClick={() => onAnswer(true)}>
          확인
        </button>
      }
    >
      <p>{props.message}</p>
    </Dialog>
  );
}

// 잠깐 보였다 사라지는 안내
export function Toast(props: { message: string }) {
  if (!props.message) return null;
  return (
    <div className="toast" role="status">
      {props.message}
    </div>
  );
}
