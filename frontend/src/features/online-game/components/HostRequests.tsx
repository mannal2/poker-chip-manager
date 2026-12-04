import { useState } from 'react';
import { Dialog } from '../../../shared/ui/Dialog';
import { BuyInApproval } from './BuyInApproval';
import type { RoomSnapshot, ServerCommand } from '../api/types';

// 복구·바이인 신청과 방장 인수 요청을 한 줄로 표시하고 신청 처리는 대화상자에서 받는다
export function HostRequests(props: HostRequestsValues & HostRequestsEvents) {
  const { snapshot, busy, send } = props;
  const requests = hostRequestsOf(snapshot);
  const dialogs = useRequestDialogs(requests.total, requests.buyIns);
  const actions = hostActionsOf(send, dialogs);
  const screen = hostRequestsScreenOf(snapshot, requests, dialogs);
  return (
    <>
      <section className="host-requests" aria-label="방장 알림">
        {screen.canTakeHost && (
          <button aria-disabled={busy} onClick={actions.takeHost}>
            방장 맡기
          </button>
        )}
        {screen.hasRequests && (
          <button aria-label={`${screen.line} 보기`} onClick={actions.openList}>
            {screen.line} 보기
          </button>
        )}
      </section>
      {screen.approval ? (
        <BuyInApproval
          key={screen.approval.request.buyInRequestId}
          request={screen.approval.request}
          game={screen.approval.game}
          busy={busy}
          send={send}
          onClose={actions.closeApproval}
        />
      ) : (
        screen.showList && (
          <Dialog title={screen.title} onClose={actions.closeList}>
            {requests.recoveries.map((request) => (
              <RecoveryRequestItem
                key={request.recoveryRequestId}
                name={request.name}
                busy={busy}
                onApprove={() => actions.approveRecovery(request.recoveryRequestId)}
                onReject={() => actions.rejectRecovery(request.recoveryRequestId)}
              />
            ))}
            {requests.buyIns.map((request) => (
              <BuyInRequestItem
                key={request.buyInRequestId}
                name={request.name}
                reentry={!!request.reentryOf}
                busy={busy}
                onApprove={() => actions.openApproval(request.buyInRequestId)}
                onReject={() => actions.rejectBuyIn(request.buyInRequestId)}
              />
            ))}
          </Dialog>
        )
      )}
    </>
  );
}

// 복구 신청 하나와 승인·거절 버튼
function RecoveryRequestItem(props: ItemValues & DecisionEvents) {
  const { busy } = props;
  return (
    <div className="host-request">
      <p>{props.name}</p>
      <p>기존 플레이어가 맞는지 확인 후 승인하세요.</p>
      <div className="host-request-actions">
        <button className="primary" aria-disabled={busy} onClick={props.onApprove}>
          복구 승인
        </button>
        <button aria-disabled={busy} onClick={props.onReject}>
          복구 거절
        </button>
      </div>
    </div>
  );
}

// 바이인 신청 하나와 승인(승인 화면 열기)·거절 버튼
function BuyInRequestItem(props: ItemValues & { reentry: boolean } & DecisionEvents) {
  const { busy } = props;
  return (
    <div className="host-request">
      <p>{props.name}</p>
      <p>{props.reentry ? '재입장 바이인 신청입니다.' : '새 플레이어 바이인 신청입니다.'}</p>
      <div className="host-request-actions">
        <button className="primary" aria-disabled={busy} onClick={props.onApprove}>
          승인
        </button>
        <button aria-disabled={busy} onClick={props.onReject}>
          거절
        </button>
      </div>
    </div>
  );
}

// ─── 대화상자 상태 ───

// 신청 목록 대화상자와 바이인 승인 화면의 열림 상태. 처리할 신청이 사라지면 저절로 닫는다
function useRequestDialogs(total: number, buyIns: BuyInRequest[]) {
  const [open, setOpen] = useState(false);
  const [approving, setApproving] = useState<string | null>(null);
  const approval = buyIns.find((r) => r.buyInRequestId === approving);
  // 처리할 신청이 없어지면 다음 신청이 대화상자를 저절로 열지 않게 닫는다
  if (open && total === 0) setOpen(false);
  // 승인 화면의 신청이 처리되거나 만료되면 승인 화면을 닫는다
  if (approving && !approval) setApproving(null);
  return { open, setOpen, approval, setApproving };
}

// ─── 동작 ───

// 방장 알림의 버튼이 부르는 서버 명령과 대화상자 열기·닫기 묶음
function hostActionsOf(send: Send, dialogs: RequestDialogs) {
  return {
    takeHost: () => void send({ type: 'TAKE_HOST', handScoped: false }),
    openList: () => dialogs.setOpen(true),
    closeList: () => dialogs.setOpen(false),
    openApproval: (buyInRequestId: string) => dialogs.setApproving(buyInRequestId),
    closeApproval: () => dialogs.setApproving(null),
    approveRecovery: (id: string) => decideRecovery(send, 'RECOVERY_APPROVE', id),
    rejectRecovery: (id: string) => decideRecovery(send, 'RECOVERY_REJECT', id),
    rejectBuyIn: (buyInRequestId: string) =>
      void send({ type: 'BUY_IN_REJECT', payload: { buyInRequestId }, handScoped: false }),
  };
}

// 복구 처리 명령을 신청 하나에 대해 보낸다
function decideRecovery(
  send: Send,
  type: 'RECOVERY_APPROVE' | 'RECOVERY_REJECT',
  recoveryRequestId: string,
) {
  void send({ type, payload: { recoveryRequestId }, handScoped: false });
}

// ─── 화면 상태 ───

// 방장일 때만 처리할 복구 신청과, 게임이 있을 때만 처리할 바이인 신청
function hostRequestsOf(snapshot: RoomSnapshot) {
  const host = snapshot.hostId === snapshot.you.participantId;
  const recoveries = host ? snapshot.recoveryRequests : [];
  const buyIns = host && snapshot.game ? snapshot.buyInRequests : [];
  return { recoveries, buyIns, total: recoveries.length + buyIns.length };
}

// 방장 알림에서 무엇을 보여 줄지 정한다. 승인 화면이 열려 있으면 신청 목록 대신 승인 화면을 보여 준다
function hostRequestsScreenOf(
  snapshot: RoomSnapshot,
  requests: HostRequestLists,
  dialogs: RequestDialogs,
) {
  const { line, title } = requestLabels(requests.recoveries, requests.buyIns);
  const game = snapshot.game;
  return {
    canTakeHost: snapshot.hostTakeoverOpen && snapshot.you.canTakeHost,
    hasRequests: requests.total > 0,
    line,
    title,
    approval: dialogs.approval && game ? { request: dialogs.approval, game } : null,
    showList: dialogs.open && requests.total > 0,
  };
}

// 알림 줄의 문구와 목록 제목을 신청 종류와 건수로 정한다
function requestLabels(recoveries: { name: string }[], buyIns: { name: string }[]) {
  const total = recoveries.length + buyIns.length;
  if (buyIns.length === 0)
    return {
      line: total === 1 ? `${recoveries[0].name} 복구 신청` : `복구 신청 ${total}건`,
      title: '복구 신청',
    };
  if (total === 1) return { line: `${buyIns[0].name} 바이인 신청`, title: '바이인 신청' };
  return { line: `신청 ${total}건`, title: recoveries.length === 0 ? '바이인 신청' : '신청' };
}

// ─── props 타입 ───

type Send = (command: ServerCommand) => Promise<boolean>;
type BuyInRequest = RoomSnapshot['buyInRequests'][number];
type RequestDialogs = ReturnType<typeof useRequestDialogs>;
type HostRequestLists = ReturnType<typeof hostRequestsOf>;

// 방장 알림이 보여 줄 값
interface HostRequestsValues {
  snapshot: RoomSnapshot;
  busy: boolean;
}

// 방장 알림이 서버 명령을 보내는 콜백. 이 진입 컴포넌트만 받고, 항목 조각에는 onX 콜백으로 넘긴다
interface HostRequestsEvents {
  send: Send;
}

// 신청 항목이 보여 줄 신청자 이름과 처리 중 여부
type ItemValues = { name: string; busy: boolean };
// 신청 항목의 승인·거절 이벤트
type DecisionEvents = { onApprove: () => void; onReject: () => void };
