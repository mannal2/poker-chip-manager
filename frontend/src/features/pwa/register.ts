import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import { registerSW } from 'virtual:pwa-register';
import { checkForUpdate } from './checkUpdate';

// 서비스 워커 등록, 오프라인 준비, 업데이트 확인/적용을 관리하는 훅
export function useLocalPWA() {
  const [state, setState] = useState<PwaState>(INITIAL_STATE);
  const ctx: PwaContext = {
    setState,
    checkController: useRef<AbortController | null>(null),
    applying: useRef(false),
    registration: useRef<ServiceWorkerRegistration | null>(null),
    registerAgain: useRef<(() => void) | null>(null),
  };
  useServiceWorkerRegistration(ctx);
  return {
    ...state,
    check: () => checkUpdate(ctx),
    apply: (beforeApply: () => Promise<unknown>) => applyUpdate(ctx, beforeApply),
    // 진행 중인 업데이트 확인을 취소한다
    cancelCheck: () => abortCheck(ctx.checkController),
  };
}

// 앱 업데이트 확인/적용 단계
export type UpdateStatus =
  'idle' | 'checking' | 'available' | 'current' | 'error' | 'applyError' | 'applying';

// ─── 등록 ───

// 처음 그릴 때 서비스 워커를 등록하고, 사라질 때 진행 중인 확인을 취소한다
function useServiceWorkerRegistration(ctx: PwaContext) {
  const { setState, registerAgain, checkController } = ctx;
  useEffect(() => {
    if (!('serviceWorker' in navigator)) {
      setState(withOfflineError('이 브라우저에서는 인터넷 없이 사용할 수 없습니다.'));
      return;
    }
    const startup: StartupCheck = { controller: null, timer: undefined, checked: false };
    const register = () => registerServiceWorker(ctx, startup);
    registerAgain.current = register;
    register();
    return () => {
      startup.controller?.abort();
      clearTimeout(startup.timer);
      registerAgain.current = null;
      abortCheck(checkController);
    };
    // 등록은 처음 그릴 때 한 번만 한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

// 서비스 워커를 등록하고 준비·새 버전·등록 실패 알림을 상태에 반영한다
function registerServiceWorker(ctx: PwaContext, startup: StartupCheck) {
  const { setState } = ctx;
  registerSW({
    immediate: true,
    onOfflineReady() {
      void markOfflineReadyWhenCached(setState);
    },
    onNeedRefresh() {
      setState(withUpdateFound);
    },
    onNeedReload() {
      setState(withUpdateFound);
    },
    onRegisteredSW(_url, r) {
      ctx.registration.current = r ?? null;
      if (r) onRegistered(ctx, startup, r);
    },
    onRegisterError() {
      setState(
        withOfflineError('앱 파일을 받지 못했습니다. 인터넷에 연결한 뒤 앱을 다시 열어 주세요.'),
      );
    },
  });
}

// 등록이 끝나면 오프라인 준비를 확인하고, 첫 실행 확인을 한 번 하고, 새 워커 설치 실패를 지켜본다
function onRegistered(ctx: PwaContext, startup: StartupCheck, r: ServiceWorkerRegistration) {
  if (r.active) void markOfflineReadyWhenCached(ctx.setState);
  if (!startup.checked && r.active && navigator.serviceWorker.controller)
    runStartupCheck(ctx, startup, r);
  const watch = () => watchInstallFailure(ctx.setState, r);
  watch();
  r.addEventListener('updatefound', watch);
}

// 실행 시 새 버전이 있는지 조용히 확인한다. 실패는 알리지 않고, 수동 확인에서 오류와 재시도를 제공한다
function runStartupCheck(ctx: PwaContext, startup: StartupCheck, r: ServiceWorkerRegistration) {
  startup.checked = true;
  const controller = new AbortController();
  startup.controller = controller;
  startup.timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  void checkForUpdate(Promise.resolve(r), controller.signal)
    .then((available) => {
      if (available && !controller.signal.aborted) ctx.setState(withStartupUpdateFound);
    })
    .catch(() => {})
    .finally(() => clearTimeout(startup.timer));
}

// 설치 중인 워커가 버려지면 오프라인 파일을 받지 못했다고 알린다
function watchInstallFailure(setState: SetPwaState, r: ServiceWorkerRegistration) {
  const worker = r.installing;
  if (!worker) return;
  worker.addEventListener('statechange', () => {
    if (worker.state === 'redundant')
      setState(
        withOfflineError(
          '오프라인용 파일을 받지 못했습니다. 인터넷에 연결한 뒤 앱을 다시 열어 주세요.',
        ),
      );
  });
}

// 워커가 이 화면을 제어하고 앱 첫 화면이 캐시에 들어간 뒤에 오프라인 준비 완료로 표시한다
async function markOfflineReadyWhenCached(setState: SetPwaState) {
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await nextControllerChange();
  const shell = await caches.match(SHELL_URL, { ignoreSearch: true });
  if (shell) setState((s) => ({ ...s, offlineReady: true, offlineError: '' }));
}

// 이 화면을 제어하는 워커가 바뀔 때까지 기다린다
function nextControllerChange() {
  return new Promise<void>((resolve) =>
    navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }),
  );
}

// ─── 수동 확인 ───

// 새 버전이 있는지 확인하고 결과를 상태에 반영한다. 더 새 확인이 시작됐으면 결과를 버린다
async function checkUpdate(ctx: PwaContext) {
  if (ctx.applying.current) return;
  abortCheck(ctx.checkController);
  const controller = new AbortController();
  ctx.checkController.current = controller;
  ctx.setState((s) => ({ ...s, updateStatus: 'checking', updateError: '' }));
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  const current = () => ctx.checkController.current === controller;
  try {
    if (!('serviceWorker' in navigator)) throw Error('Unsupported');
    const available = await checkForUpdate(readyRegistrationOf(ctx), controller.signal);
    if (current()) ctx.setState((s) => withCheckResult(s, available));
  } catch {
    if (current())
      ctx.setState((s) => ({
        ...s,
        updateStatus: 'error',
        updateError: '인터넷 연결을 확인한 뒤 다시 시도해 주세요.',
      }));
  } finally {
    clearTimeout(timer);
    if (current()) ctx.checkController.current = null;
  }
}

// 확인에 쓸 등록을 준비한다. 오프라인이면 실패하고, 등록이 비어 있으면 다시 등록한다
async function readyRegistrationOf(ctx: PwaContext) {
  const r = ctx.registration.current ?? (await navigator.serviceWorker.getRegistration(SCOPE));
  if (!navigator.onLine && !r?.waiting) throw Error('Offline');
  if (!r?.active && !r?.installing && !r?.waiting) {
    if (!navigator.serviceWorker.controller) await clearPartialPrecache();
    ctx.registerAgain.current?.();
  }
  return r?.active ? r : navigator.serviceWorker.ready;
}

// WebKit에서 첫 설치가 실패하면 남는 반쪽짜리 사전 캐시를 지운다
async function clearPartialPrecache() {
  const scope = new URL(SCOPE, location.origin).href;
  for (const name of await caches.keys())
    if (name.startsWith('workbox-precache-') && name.endsWith(scope)) await caches.delete(name);
}

// 진행 중인 업데이트 확인을 취소한다
function abortCheck(checkController: RefObject<AbortController | null>) {
  const controller = checkController.current;
  checkController.current = null;
  controller?.abort();
}

// ─── 적용 ───

// 대기 중인 새 서비스 워커를 활성화하고 앱을 다시 불러온다
async function applyUpdate(ctx: PwaContext, beforeApply: () => Promise<unknown>) {
  if (ctx.applying.current) return;
  ctx.applying.current = true;
  abortCheck(ctx.checkController);
  ctx.setState((s) => ({ ...s, updateStatus: 'applying', updateError: '' }));
  try {
    await beforeApply();
    const r = ctx.registration.current ?? (await navigator.serviceWorker.getRegistration(SCOPE));
    if (!r) throw Error('Registration missing');
    if (r.waiting) await activate(r.waiting);
    location.reload();
  } catch {
    ctx.setState((s) => ({
      ...s,
      updateStatus: 'applyError',
      updateError: '잠시 후 다시 시도해 주세요.',
    }));
  } finally {
    ctx.applying.current = false;
  }
}

// 대기 중인 워커에 대기를 건너뛰라고 알리고 활성화될 때까지 기다린다. 버려지거나 시간이 지나면 실패한다
function activate(worker: ServiceWorker) {
  return new Promise<void>((resolve, reject) => {
    let done = false;
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.removeEventListener('statechange', changed);
      if (error) reject(error);
      else resolve();
    };
    const changed = () => {
      if (worker.state === 'activated') finish();
      else if (worker.state === 'redundant') finish(new Error('Activation failed'));
    };
    const timer = setTimeout(
      () => finish(new Error('Activation timed out')),
      ACTIVATION_TIMEOUT_MS,
    );
    worker.addEventListener('statechange', changed);
    try {
      worker.postMessage({ type: 'SKIP_WAITING' });
      changed();
    } catch {
      finish(new Error('Activation failed'));
    }
  });
}

// ─── 상태 변화 ───

// 오프라인 사용 오류 문구를 바꾸는 상태 변화
function withOfflineError(message: string) {
  return (s: PwaState): PwaState => ({ ...s, offlineError: message });
}

// 새 버전을 알게 됐을 때. 확인·적용 중이 아니면 새 버전 있음으로 바꾼다
function withUpdateFound(s: PwaState): PwaState {
  return {
    ...s,
    hasUpdate: true,
    updateStatus: ['idle', 'current', 'error'].includes(s.updateStatus)
      ? 'available'
      : s.updateStatus,
  };
}

// 실행 시 확인에서 새 버전을 찾았을 때. 적용 중이거나 적용에 실패한 상태는 그대로 둔다
function withStartupUpdateFound(s: PwaState): PwaState {
  return {
    ...s,
    hasUpdate: true,
    updateStatus: ['applying', 'applyError'].includes(s.updateStatus)
      ? s.updateStatus
      : 'available',
  };
}

// 수동 확인 결과. 이미 알고 있던 새 버전도 계속 있음으로 표시한다
function withCheckResult(s: PwaState, available: boolean): PwaState {
  return {
    ...s,
    hasUpdate: available || s.hasUpdate,
    updateStatus: available || s.hasUpdate ? 'available' : 'current',
    updateError: '',
  };
}

// ─── 상수 ───

const INITIAL_STATE: PwaState = {
  offlineReady: false,
  hasUpdate: false,
  offlineError: '',
  updateError: '',
  updateStatus: 'idle',
};
// 로컬 앱 서비스 워커의 범위와 앱 첫 화면 주소
const SCOPE = '/local/';
const SHELL_URL = '/local/index.html';
// 업데이트 확인과 새 워커 활성화의 시간 제한(ms)
const CHECK_TIMEOUT_MS = 15000;
const ACTIVATION_TIMEOUT_MS = 30000;

// ─── 타입 ───

// 오프라인 준비와 업데이트 확인·적용 상태
type PwaState = {
  offlineReady: boolean;
  hasUpdate: boolean;
  offlineError: string;
  updateError: string;
  updateStatus: UpdateStatus;
};
type SetPwaState = Dispatch<SetStateAction<PwaState>>;

// 등록·확인·적용 함수가 함께 쓰는 상태 변경 함수와 진행 기록
type PwaContext = {
  setState: SetPwaState;
  checkController: RefObject<AbortController | null>;
  applying: RefObject<boolean>;
  registration: RefObject<ServiceWorkerRegistration | null>;
  registerAgain: RefObject<(() => void) | null>;
};

// 실행 시 한 번 하는 업데이트 확인의 진행 기록
type StartupCheck = {
  controller: AbortController | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  checked: boolean;
};
