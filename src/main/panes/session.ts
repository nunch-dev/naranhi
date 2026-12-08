import { session } from 'electron';
import { deviceIdentity, findDevice } from '../../shared/devices.ts';
import type { BrowserIdentity, Device } from '../../shared/devices.ts';
import { partition } from '../../shared/model.ts';
import type { Profile } from '../../shared/model.ts';
import type { Pane } from '../types.ts';

type SessionManagerDeps = {
  getCustomPresets: () => readonly Device[];
  shouldCancelRequest: (details: Electron.OnBeforeRequestListenerDetails) => boolean;
};

export function createSessionManager({
  getCustomPresets,
  shouldCancelRequest,
}: SessionManagerDeps) {
  const protectedProfiles = new Set<Profile>();
  // 요청 훅에서 프레임을 식별할 수 있도록 webContents ID를 키로 기기 정체성을 저장합니다.
  const frameIdentities = new Map<number, BrowserIdentity>();

  function withDeviceHints(details: Electron.OnBeforeSendHeadersListenerDetails) {
    const identity =
      details.webContentsId === undefined ? undefined : frameIdentities.get(details.webContentsId);
    if (!identity) return details.requestHeaders;
    const headers = Object.fromEntries(
      Object.entries(details.requestHeaders).filter(
        ([name]) =>
          !/^sec-ch-ua-(mobile|platform)$/i.test(name) &&
          !(identity.hints === null && /^sec-ch-ua/i.test(name)),
      ),
    );
    if (identity.hints) {
      headers['sec-ch-ua-mobile'] = identity.hints.mobile ? '?1' : '?0';
      headers['sec-ch-ua-platform'] = `"${identity.hints.platform}"`;
    }
    return headers;
  }

  function getSession(profile: Profile) {
    const ses = session.fromPartition(partition(profile));
    if (!protectedProfiles.has(profile)) {
      ses.setPermissionCheckHandler(() => false);
      ses.setPermissionRequestHandler((_contents, _permission, done) => done(false));
      ses.on('will-download', event => event.preventDefault());
      ses.webRequest.onBeforeRequest((details, done) =>
        done({ cancel: shouldCancelRequest(details) }),
      );
      ses.webRequest.onBeforeSendHeaders((details, done) =>
        done({ requestHeaders: withDeviceHints(details) }),
      );
      protectedProfiles.add(profile);
    }
    return ses;
  }

  // 사용자 지정 UA가 프리셋보다 우선하며, 클라이언트 힌트 값은 알 수 없으므로 전송하지 않습니다.
  function presetIdentity(pane: Pane) {
    const preset = findDevice(pane.device?.id, getCustomPresets());
    return preset && deviceIdentity(preset, process.versions.chrome);
  }

  function applyIdentity(pane: Pane) {
    const { contents } = pane;
    const custom = pane.conditions.customUserAgent;
    const identity: BrowserIdentity | undefined = custom
      ? { userAgent: custom, hints: null }
      : presetIdentity(pane);
    if (identity) frameIdentities.set(contents.id, identity);
    else frameIdentities.delete(contents.id);
    contents.setUserAgent(identity?.userAgent ?? contents.session.getUserAgent());
  }

  function deleteIdentity(contentsId: number) {
    frameIdentities.delete(contentsId);
  }

  return {
    getSession,
    presetIdentity,
    applyIdentity,
    deleteIdentity,
  };
}

export type SessionManager = ReturnType<typeof createSessionManager>;
