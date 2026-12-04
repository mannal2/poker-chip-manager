import { useRoomPage, type RoomPageOptions } from './hooks/useRoomPage';
import { RoomNotices, RoomOverlays, RoomTable } from './components/RoomParts';
import '../gameplay/styles/header.css';
import '../gameplay/styles/table.css';
import '../gameplay/styles/controls.css';

// 온라인 방의 연결 안내와 공통 게임 화면 및 토스트를 조립한다
export function RoomPage(props: RoomPageOptions) {
  const page = useRoomPage(props);
  return (
    <main ref={page.screen} className="phone online-room" aria-busy={page.pending}>
      <RoomNotices notices={page.notices} />
      <RoomTable table={page.table} />
      <RoomOverlays overlays={page.overlays} />
    </main>
  );
}
