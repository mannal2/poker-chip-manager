import { Dialog } from '../../../shared/ui/Dialog';
import { GameScreen } from '../../gameplay/GameScreen';
import { ConnectionBanner } from './ConnectionBanner';
import { WaitingBar } from './WaitingBar';
import { HostRequests } from './HostRequests';
import { HostBuyIns } from './HostBuyIns';
import { OnlineMenu } from './OnlineMenu';
import type { RoomNoticesRegion, RoomOverlaysRegion, RoomTableRegion } from '../hooks/useRoomPage';

// 온라인 방 화면의 영역(안내 줄·게임 테이블·겹쳐 뜨는 창)과 그 안의 조각 모음.
// 최상위 <main>은 화면 맞춤이 지켜보는 요소라서 방 화면이 직접 그린다

// ─── 영역 ───

// 화면 위쪽 안내 줄: 앱 업데이트, 연결 상태, 대기방 초대, 서버 업데이트, 요청 오류
export function RoomNotices(props: { notices: RoomNoticesRegion }) {
  const { notices } = props;
  return (
    <>
      {notices.updateNotice}
      <ConnectionBanner view={notices.view} controller={notices.controller} />
      {notices.waitingCode !== null && (
        <WaitingBar code={notices.waitingCode} notify={notices.notify} />
      )}
      {notices.deployPending && (
        <div className="notice deploy-notice" role="status">
          서버 업데이트 중입니다. 방이 사라질 수 있습니다.
        </div>
      )}
      <RequestError error={notices.error} canRetry={notices.canRetry} onRetry={notices.onRetry} />
    </>
  );
}

// 공통 게임 화면. 관리 대상을 고르는 동안에는 방장 알림 대신 카드 선택 안내가 보인다
export function RoomTable(props: { table: RoomTableRegion }) {
  const { table } = props;
  const { hostRequests, menu } = table;
  return (
    <GameScreen
      selection={table.selection}
      headerNotice={
        hostRequests && (
          <HostRequests
            snapshot={hostRequests.snapshot}
            busy={hostRequests.busy}
            send={hostRequests.send}
          />
        )
      }
      ref={table.gameRef}
      session={table.session}
      setup={table.setup}
      dialog={table.dialog}
      onDialog={table.onDialog}
      menu={
        <OnlineMenu
          notify={menu.notify}
          snapshot={menu.snapshot}
          choose={menu.choose}
          home={menu.home}
        />
      }
    />
  );
}

// 겹쳐 뜨는 창: 방장 바이인, 기권 뒤 남기·나가기, 관리 확인, 토스트
export function RoomOverlays(props: { overlays: RoomOverlaysRegion }) {
  const { overlays } = props;
  return (
    <>
      <RoomBuyIns buyIns={overlays.buyIns} />
      <StayOrLeaveDialog stayOrLeave={overlays.stayOrLeave} />
      <AdminConfirmDialog confirm={overlays.confirm} />
      <Toast message={overlays.toast} />
    </>
  );
}

// ─── 조각 ───

// 요청이 실패했을 때의 오류와, 다시 보낼 수 있으면 다시 시도 버튼
function RequestError(
  props: { error: string | null; canRetry: boolean } & { onRetry: () => void },
) {
  if (!props.error) return null;
  return (
    <div className="notice" role="alert">
      {props.error}
      {props.canRetry && <button onClick={props.onRetry}>다시 시도</button>}
    </div>
  );
}

// 방장 바이인 창. 열려 있을 때만 그린다
function RoomBuyIns(props: { buyIns: RoomOverlaysRegion['buyIns'] }) {
  const { buyIns } = props;
  if (!buyIns) return null;
  return (
    <HostBuyIns
      snapshot={buyIns.snapshot}
      busy={buyIns.busy}
      send={buyIns.send}
      onClose={buyIns.onClose}
    />
  );
}

// 기권을 확인한 뒤 방에 남을지 나갈지 고르는 창. 대상이 있으면 그 사람을 남길지 내보낼지 묻는다
function StayOrLeaveDialog(props: { stayOrLeave: RoomOverlaysRegion['stayOrLeave'] }) {
  const { stayOrLeave } = props;
  if (!stayOrLeave) return null;
  const { target, busy, onAnswer } = stayOrLeave;
  return (
    <Dialog
      title="기권 후 방 선택"
      stackActions
      closeDisabled={busy}
      onClose={stayOrLeave.onClose}
      actions={
        <>
          <button aria-disabled={busy} onClick={() => onAnswer('stay')}>
            {target ? '방에 남기기' : '방에 남기'}
          </button>
          <button aria-disabled={busy} onClick={() => onAnswer('leave')}>
            {target ? '방에서 내보내기' : '방 나가기'}
          </button>
        </>
      }
    >
      <p>
        {target
          ? `${target.name}님을 방에 남길까요? 내보내면 이 게임에 다시 들어올 수 없습니다.`
          : '방에 남아 관전할까요? 나가면 이 게임에 다시 들어올 수 없습니다.'}
      </p>
    </Dialog>
  );
}

// 관리 명령을 실행하기 전에 확인받는 창
function AdminConfirmDialog(props: { confirm: RoomOverlaysRegion['confirm'] }) {
  const { confirm } = props;
  if (!confirm) return null;
  return (
    <Dialog
      title={confirm.title}
      closeDisabled={confirm.busy}
      onClose={confirm.onClose}
      actions={
        <button className="primary" aria-disabled={confirm.busy} onClick={confirm.onConfirm}>
          확인
        </button>
      }
    >
      {confirm.targetName !== null && <p>{confirm.targetName}</p>}
      <p>{confirm.message}</p>
    </Dialog>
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
