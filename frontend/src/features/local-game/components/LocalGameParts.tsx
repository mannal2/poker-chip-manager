import { Dialog } from '../../../shared/ui/Dialog';
import { GameScreen } from '../../gameplay/GameScreen';
import { UpdateNotice } from '../../pwa/UpdateNotice';
import { InstallNotice } from '../../pwa/InstallNotice';
import { BuyInDialog } from './BuyInDialog';
import { LocalHome } from './LocalHome';
import { ManagerMenu } from './ManagerMenu';
import { StorageErrorDetails } from './StorageErrorDetails';
import type {
  ConfirmRegion,
  HomeRegion,
  NoticesRegion,
  OverlaysRegion,
  RestoreRegion,
  TableRegion,
} from '../hooks/useLocalGame';

// 단일 기기 본 화면의 영역(안내·홈·테이블·겹쳐 뜨는 창)과 그 안의 조각 모음.
// 최상위 <main>은 여기에 두지 않는다. 화면 맞춤이 처음 붙은 <main> 하나를 계속 지켜보므로, 상태가 바뀌어도 같은 요소가 유지되도록 본 화면이 직접 그린다

// ─── 영역 ───

// 화면 위쪽 안내 줄: 저장 오류·조작권 상실 안내와 오프라인 준비 실패 안내
export function LocalNotices(props: { notices: NoticesRegion }) {
  const { notices } = props;
  return (
    <>
      <StatusNotice notices={notices} />
      <OfflineNotice text={notices.offlineError} />
    </>
  );
}

// 홈 화면
export function HomeArea(props: { home: HomeRegion }) {
  const { home } = props;
  return (
    <LocalHome
      busy={home.busy}
      onLocal={home.onLocal}
      onUpdate={home.onUpdate}
      hasUpdate={home.hasUpdate}
      onInstall={home.onInstall}
    />
  );
}

// 게임 테이블 화면과 관리 메뉴
export function LocalTable(props: { table: TableRegion }) {
  const { table } = props;
  return (
    <GameScreen
      ref={table.gameRef}
      session={table.session}
      setup={table.setup}
      dialog={table.dialog}
      onDialog={table.onDialog}
      onUndoApplied={table.onUndoApplied}
      menu={
        <ManagerMenu
          onHome={table.menu.onHome}
          buyInBlockReason={table.menu.buyInBlockReason}
          onBuyIn={table.menu.onBuyIn}
          onNew={table.menu.onNew}
        />
      }
    />
  );
}

// 겹쳐 뜨는 창: 업데이트, 바이인, 설치 안내, 확인 대화상자, 토스트
export function LocalOverlays(props: { overlays: OverlaysRegion }) {
  const { overlays } = props;
  return (
    <>
      <UpdateDialog update={overlays.update} />
      <LocalBuyIn buyIn={overlays.buyIn} />
      <InstallNotice install={overlays.install} />
      <ConfirmationDialog confirm={overlays.confirm} />
      <Toast message={overlays.toast} />
    </>
  );
}

// ─── 조각 ───

// 저장된 게임을 불러오지 못했을 때 다시 시도와 새 토너먼트 시작을 고르게 하는 안내
export function RestoreErrorContent(props: { restore: RestoreRegion }) {
  const { restore } = props;
  return (
    <>
      <p role="alert">저장된 게임을 불러오지 못했습니다.</p>
      {restore.error && <p>{restore.error}</p>}
      <p>먼저 다시 시도를 눌러 보세요. 새 토너먼트를 시작하면 저장된 게임과 기록이 지워집니다.</p>
      <button onClick={restore.onRetry}>다시 시도</button>
      <button onClick={restore.onRestart}>새 토너먼트 시작</button>
      <StorageErrorDetails />
    </>
  );
}

// 되돌릴 수 없는 단계를 확인받는 대화상자. 묻는 중일 때만 보인다
export function ConfirmationDialog(props: { confirm: ConfirmRegion }) {
  const { message, onAnswer } = props.confirm;
  if (message === null) return null;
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
      <p>{message}</p>
    </Dialog>
  );
}

// 저장 오류나 조작권 상실을 알리고, 상황에 맞는 다시 시도·이어하기 버튼을 보여 준다
function StatusNotice(props: { notices: NoticesRegion }) {
  const { error, status, onRetry, onContinue } = props.notices;
  if (!error) return null;
  return (
    <div className="notice" role="alert">
      {error}
      {status === 'storageError' && <button onClick={onRetry}>다시 시도</button>}
      {status === 'controlLost' && <button onClick={onContinue}>이 창에서 이어하기</button>}
      {status === 'storageError' && <StorageErrorDetails />}
    </div>
  );
}

// 홈 화면에서 오프라인 사용 준비가 실패한 이유를 알린다
function OfflineNotice(props: { text: string }) {
  if (!props.text) return null;
  return (
    <p className="notice" role="alert">
      {props.text}
    </p>
  );
}

// 앱 업데이트 확인·적용 대화상자. 보여 줄 때만 그린다
function UpdateDialog(props: { update: OverlaysRegion['update'] }) {
  const { update } = props;
  if (!update) return null;
  return (
    <Dialog
      dismissOutside
      closeDisabled={update.closeDisabled}
      title="앱 업데이트"
      onClose={update.onClose}
    >
      <UpdateNotice
        updateStatus={update.updateStatus}
        updateError={update.updateError}
        automatic={update.automatic}
        onLater={update.onClose}
        canApply={update.canApply}
        onCheck={update.onCheck}
        onApply={update.onApply}
      />
    </Dialog>
  );
}

// 바이인 대화상자. 열려 있을 때만 그린다
function LocalBuyIn(props: { buyIn: OverlaysRegion['buyIn'] }) {
  const { buyIn } = props;
  if (!buyIn) return null;
  return (
    <BuyInDialog
      state={buyIn.state}
      busy={buyIn.busy}
      onSubmit={buyIn.onSubmit}
      onClose={buyIn.onClose}
      onDone={buyIn.onDone}
    />
  );
}

// 잠깐 보였다 사라지는 안내
function Toast(props: { message: string }) {
  if (!props.message) return null;
  return (
    <div className="toast" role="status">
      {props.message}
    </div>
  );
}
