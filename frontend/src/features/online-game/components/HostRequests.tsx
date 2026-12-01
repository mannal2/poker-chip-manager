import { useState } from 'react';
import { Dialog } from '../../../shared/ui/Dialog';
import { BuyInApproval } from './BuyInApproval';
import type { RoomSnapshot, ServerCommand } from '../api/types';

// 복구·바이인 신청과 방장 인수 요청을 한 줄로 표시하고 신청 처리는 대화상자에서 받는다
export function HostRequests(props: HostRequestsValues & HostRequestsEvents) {
  const { snapshot, busy, send } = props;
  const { recoveries, buyIns } = hostRequestsOf(snapshot);
  const total = recoveries.length + buyIns.length;
  const dialogs = useRequestDialogs(total, buyIns);
  const { line, title } = requestLabels(recoveries, buyIns);
  return (
    <>
      <section className="host-requests" aria-label="방장 알림">
        {canTakeHostOf(snapshot) && (
          <button aria-disabled={busy} onClick={() => takeHost(send)}>
            방장 맡기
          </button>
        )}
        {total > 0 && (
          <button aria-label={`${line} 보기`} onClick={() => dialogs.setOpen(true)}>
            {line} 보기
          </button>
        )}
      </section>
      {dialogs.approval && snapshot.game ? (
        <BuyInApproval
          key={dialogs.approval.buyInRequestId}
          request={dialogs.approval}
          game={snapshot.game}
          busy={busy}
          send={send}
          onClose={() => dialogs.setApproving(null)}
        />
      ) : (
        dialogs.open &&
        total > 0 && (
          <Dialog title={title} onClose={() => dialogs.setOpen(false)}>
            {recoveries.map((request) => (
              <RecoveryRequestItem
                key={request.recoveryRequestId}
                request={request}
                busy={busy}
                send={send}
              />
            ))}
            {buyIns.map((request) => (
              <BuyInRequestItem
                key={request.buyInRequestId}
                request={request}
                busy={busy}
                send={send}
                onApprove={() => dialogs.setApproving(request.buyInRequestId)}
              />
            ))}
          </Dialog>
        )
      )}
    </>
  );
}

// 복구 신청 하나와 승인·거절 버튼
function RecoveryRequestItem(props: { request: RecoveryRequest; busy: boolean } & SendEvents) {
  const { request, busy, send } = props;
  return (
    <div className="host-request">
      <p>{request.name}</p>
      <p>기존 플레이어가 맞는지 확인 후 승인하세요.</p>
      <div className="host-request-actions">
        <button
          className="primary"
          aria-disabled={busy}
          onClick={() => decideRecovery(send, 'RECOVERY_APPROVE', request.recoveryRequestId)}
        >
          복구 승인
        </button>
        <button
          aria-disabled={busy}
          onClick={() => decideRecovery(send, 'RECOVERY_REJECT', request.recoveryRequestId)}
        >
          복구 거절
        </button>
      </div>
    </div>
  );
}

// 바이인 신청 하나와 승인(승인 화면 열기)·거절 버튼
function BuyInRequestItem(
  props: { request: BuyInRequest; busy: boolean } & SendEvents & { onApprove: () => void },
) {
  const { request, busy } = props;
  return (
    <div className="host-request">
      <p>{request.name}</p>
      <p>{request.reentryOf ? '재입장 바이인 신청입니다.' : '새 플레이어 바이인 신청입니다.'}</p>
      <div className="host-request-actions">
        <button className="primary" aria-disabled={busy} onClick={props.onApprove}>
          승인
        </button>
        <button
          aria-disabled={busy}
          onClick={() => rejectBuyIn(props.send, request.buyInRequestId)}
        >
          거절
        </button>
      </div>
    </div>
  );
}

// ─── 훅 ───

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

// ─── 명령 ───

// 방장 인수를 요청한다
function takeHost(send: Send) {
  void send({ type: 'TAKE_HOST', handScoped: false });
}

// 복구 처리 명령을 신청 하나에 대해 보낸다
function decideRecovery(
  send: Send,
  type: 'RECOVERY_APPROVE' | 'RECOVERY_REJECT',
  recoveryRequestId: string,
) {
  void send({ type, payload: { recoveryRequestId }, handScoped: false });
}

// 바이인 신청 하나를 거절한다
function rejectBuyIn(send: Send, buyInRequestId: string) {
  void send({ type: 'BUY_IN_REJECT', payload: { buyInRequestId }, handScoped: false });
}

// ─── 값 계산 ───

// 방장일 때만 처리할 복구 신청과, 게임이 있을 때만 처리할 바이인 신청
function hostRequestsOf(snapshot: RoomSnapshot) {
  const host = snapshot.hostId === snapshot.you.participantId;
  return {
    recoveries: host ? snapshot.recoveryRequests : [],
    buyIns: host && snapshot.game ? snapshot.buyInRequests : [],
  };
}

// 방장 인수가 열려 있고 이 참가자가 맡을 수 있는지 판단한다
function canTakeHostOf(snapshot: RoomSnapshot) {
  return snapshot.hostTakeoverOpen && snapshot.you.canTakeHost;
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
type RecoveryRequest = RoomSnapshot['recoveryRequests'][number];
type BuyInRequest = RoomSnapshot['buyInRequests'][number];

// 방장 알림이 보여 줄 값
interface HostRequestsValues {
  snapshot: RoomSnapshot;
  busy: boolean;
}

// 방장 알림이 서버 명령을 보내는 이벤트
interface HostRequestsEvents {
  send: Send;
}

// 서버 명령을 보내는 이벤트를 받는 조각의 이벤트
type SendEvents = HostRequestsEvents;
