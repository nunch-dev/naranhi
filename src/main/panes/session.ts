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

export function createSessionManager({ getCustomPresets, shouldCancelRequest }: SessionManagerDeps) {
  const protectedProfiles = new Set<Profile>();
  // Device identity per frame, keyed by webContents id so request hooks can match it.
  const frameIdentities = new Map<number, BrowserIdentity>();

  function withDeviceHints(details: Electron.OnBeforeSendHeadersListenerDetails) {
    const identity = details.webContentsId === undefined ? undefined : frameIdentities.get(details.webContentsId);
    if (!identity) return details.requestHeaders;
    const headers = Object.fromEntries(
      Object.entries(details.requestHeaders).filter(
        ([name]) => !/^sec-ch-ua-(mobile|platform)$/i.test(name) && !(identity.hints === null && /^sec-ch-ua/i.test(name)),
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
      ses.webRequest.onBeforeRequest((details, done) => done({ cancel: shouldCancelRequest(details) }));
      ses.webRequest.onBeforeSendHeaders((details, done) => done({ requestHeaders: withDeviceHints(details) }));
      protectedProfiles.add(profile);
    }
    return ses;
  }

  // A custom UA wins over the preset; it sends no client hints because their values are unknown.
  function presetIdentity(pane: Pane) {
    const preset = findDevice(pane.device?.id, getCustomPresets());
    return preset && deviceIdentity(preset, process.versions.chrome);
  }

  function applyIdentity(pane: Pane) {
    const { contents } = pane;
    const custom = pane.conditions.customUserAgent;
    const identity: BrowserIdentity | undefined = custom ? { userAgent: custom, hints: null } : presetIdentity(pane);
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
