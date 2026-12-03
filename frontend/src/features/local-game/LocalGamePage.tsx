import { useState } from 'react';
import type { ControlLease } from './storage/types';
import { useLocalGame, type LocalGameOptions } from './hooks/useLocalGame';
import {
  ConfirmationDialog,
  HomeArea,
  LocalNotices,
  LocalOverlays,
  LocalTable,
  RestoreErrorContent,
} from './components/LocalGameParts';
import '../../shared/styles/tokens.css';
import '../../shared/styles/base.css';
import '../gameplay/styles/header.css';
import '../gameplay/styles/table.css';
import '../gameplay/styles/controls.css';

// 단일 기기 모드의 최상위 화면으로, 저장소 복구 시 게임 화면을 새로 마운트한다
export function LocalGamePage() {
  const [updateDeferred, setUpdateDeferred] = useState(false);
  const [recovery, setRecovery] = useState({
    version: 0,
    inGame: false,
    lease: null as ControlLease | null,
  });
  return (
    <LocalGame
      key={recovery.version}
      restartOnMount={recovery.version > 0}
      updateDeferred={updateDeferred}
      onDeferUpdate={() => setUpdateDeferred(true)}
      recoveryContext={recovery}
      onRecover={(inGame, lease) =>
        setRecovery((previous) => ({ version: previous.version + 1, inGame, lease }))
      }
    />
  );
}

// 저장 세션, 홈/게임 화면, 업데이트·설치 안내, 토스트를 조립하는 본 화면
function LocalGame(props: LocalGameOptions) {
  const page = useLocalGame(props);
  // 세 상태 모두 같은 자리에 <main ref={page.screen}>을 직접 그려, 화면 맞춤이 지켜보는 요소가 바뀌지 않게 한다
  if (page.status === 'loading')
    return (
      <main ref={page.screen} className="phone home" role="status">
        저장 상태 확인 중…
      </main>
    );
  if (page.status === 'restoreError')
    return (
      <main ref={page.screen} className="phone home">
        <RestoreErrorContent restore={page.restore} />
        <ConfirmationDialog confirm={page.confirm} />
      </main>
    );
  return (
    <main ref={page.screen} className="phone" aria-busy={page.status === 'saving'}>
      <LocalNotices notices={page.notices} />
      {page.home ? <HomeArea home={page.home} /> : page.table && <LocalTable table={page.table} />}
      <LocalOverlays overlays={page.overlays} />
    </main>
  );
}
