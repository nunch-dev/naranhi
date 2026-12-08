import { randomUUID } from 'node:crypto';
import type { IpcMainEvent } from 'electron';
import {
  actionPage,
  actionRecipients,
  followTarget,
  mutationKey,
  paneActionSyncKind,
  parsePaneAction,
  parsePaneScroll,
  repeatsLeaderMutation,
  replayWindowMs,
  sameActionPage,
} from '../../shared/actions.ts';
import { IPC_CHANNELS } from '../../shared/ipc.ts';
import { partition } from '../../shared/model.ts';
import type { Mode } from '../../shared/model.ts';
import type { AppSettings } from '../../shared/settings.ts';
import type { ActionSync, Pane } from '../types.ts';

type ActionSyncDeps = {
  getMode: () => Mode;
  getUrl: () => string;
  getSettings: () => AppSettings;
  getActive: () => readonly Pane[];
  getReadyPanes: () => readonly Pane[];
  loadPane: (pane: Pane, target: string) => Promise<void>;
  onStateChange: () => void;
};

function frameNavigation(scope: ActionSync, pane: Pane, reference: Pane) {
  if (pane === reference) return;
  const contents = pane.contents;
  const leader = reference.contents;
  if (contents.isDestroyed() || contents.isCrashed() || leader.isDestroyed() || leader.isCrashed())
    return;
  return {
    origin: scope.origin,
    current: contents.getURL(),
    reference: leader.getURL(),
    loading: contents.isLoadingMainFrame() || leader.isLoadingMainFrame(),
  };
}

function cancelFollow(scope: ActionSync) {
  clearTimeout(scope.follow?.timer);
  scope.follow = undefined;
}

export function createActionSyncController(deps: ActionSyncDeps) {
  let actionSync: ActionSync | undefined;

  function getScope() {
    return actionSync;
  }

  function clear() {
    clearTimeout(actionSync?.follow?.timer);
    actionSync = undefined;
  }

  function configureActionSync(pane: Pane) {
    const contents = pane.view.webContents;
    if (contents.isDestroyed() || contents.isCrashed() || !pane.ready) return;
    const scope = actionSync;
    const settings = deps.getSettings();
    contents.send(
      IPC_CHANNELS.actionSyncConfig,
      scope && actionPage(contents.getURL())?.origin === scope.origin
        ? { id: scope.id, origin: scope.origin, actions: settings.syncActions }
        : null,
    );
  }

  function scopedSender(e: IpcMainEvent, id: unknown, page: unknown) {
    const scope = actionSync;
    const frame = e.senderFrame;
    if (
      !scope ||
      id !== scope.id ||
      typeof page !== 'string' ||
      actionPage(page)?.origin !== scope.origin ||
      !frame ||
      frame !== e.sender.mainFrame ||
      frame.url !== page ||
      e.sender.getURL() !== page
    ) {
      return;
    }
    const pane = deps.getActive().find(p => p.ready && p.view.webContents === e.sender);
    if (pane) return { scope, pane, page };
  }

  function startActionFrom(scope: ActionSync, pane: Pane) {
    if (
      scope.leader === pane.id ||
      actionPage(pane.view.webContents.getURL())?.origin !== scope.origin
    )
      return;
    scope.leader = pane.id;
    scope.leaderMutations.clear();
    cancelFollow(scope);
    deps.onStateChange();
  }

  function relayIntent(e: IpcMainEvent, id: unknown, page: unknown) {
    const sender = scopedSender(e, id, page);
    if (!sender) return;
    sender.scope.replayedAt.delete(sender.pane.id);
    sender.scope.navigationReplayAt.delete(sender.pane.id);
    const { syncActions } = deps.getSettings();
    if (syncActions.scroll || syncActions.navigation) startActionFrom(sender.scope, sender.pane);
  }

  function relayAction(e: IpcMainEvent, id: unknown, page: unknown, raw: unknown) {
    const sender = scopedSender(e, id, page);
    const event = parsePaneAction(raw);
    const { syncActions } = deps.getSettings();
    if (!sender || !event || !syncActions[paneActionSyncKind(event)]) return;
    const { scope, pane, page: sourcePage } = sender;
    startActionFrom(scope, pane);
    const peers = deps
      .getReadyPanes()
      .filter(p => p !== pane && sameActionPage(sourcePage, p.view.webContents.getURL()))
      .map(p => ({ pane: p, partition: partition(p.profile) }));
    const { recipients } = actionRecipients(event, partition(pane.profile), peers);
    const now = Date.now();
    for (const { pane: recipient } of recipients) {
      if (event.kind !== 'input') scope.replayedAt.set(recipient.id, now);
      scope.navigationReplayAt.set(recipient.id, now);
      recipient.view.webContents.send(IPC_CHANNELS.actionSyncApply, scope.id, sourcePage, event);
    }
  }

  function relayScroll(e: IpcMainEvent, id: unknown, page: unknown, raw: unknown) {
    const sender = scopedSender(e, id, page);
    const scroll = parsePaneScroll(raw);
    const { syncActions } = deps.getSettings();
    // 팔로워는 이 전달의 결과로 스크롤되므로 리더의 위치만 기준으로 삼습니다.
    if (!syncActions.scroll || !sender || !scroll || sender.scope.leader !== sender.pane.id) return;
    const now = Date.now();
    for (const p of deps.getReadyPanes()) {
      if (p !== sender.pane && sameActionPage(sender.page, p.view.webContents.getURL())) {
        sender.scope.navigationReplayAt.set(p.id, now);
        p.view.webContents.send(
          IPC_CHANNELS.actionSyncApplyScroll,
          sender.scope.id,
          sender.page,
          scroll,
        );
      }
    }
  }

  function followLeader(scope: ActionSync) {
    const { syncActions } = deps.getSettings();
    const active = deps.getActive();
    const leader = active.find(p => p.id === scope.leader);
    const reference = leader?.view.webContents;
    // 아직 로딩 중인 리더는 did-stop-loading에서 이 동작을 다시 예약합니다.
    if (
      !syncActions.navigation ||
      actionSync !== scope ||
      !scope.follow ||
      !leader ||
      !reference ||
      reference.isDestroyed() ||
      reference.isLoadingMainFrame()
    ) {
      return;
    }
    const { newDocument } = scope.follow;
    scope.follow = undefined;
    for (const p of active) {
      const contents = p.view.webContents;
      if (p === leader || contents.isDestroyed()) continue;
      const target = followTarget({
        origin: scope.origin,
        current: contents.getURL(),
        reference: reference.getURL(),
        newDocument,
      });
      if (target) void deps.loadPane(p, target);
    }
    deps.onStateChange();
  }

  function queueFollow(scope: ActionSync, newDocument: boolean) {
    if (!deps.getSettings().syncActions.navigation) return;
    clearTimeout(scope.follow?.timer);
    // 재현된 페이지 내 경로 이동은 보통 팔로워에서도 자체 처리되므로,
    // 잠시 기다린 뒤 도달하지 못한 프레임만 다시 엽니다.
    scope.follow = {
      newDocument: newDocument || Boolean(scope.follow?.newDocument),
      timer: setTimeout(() => followLeader(scope), 250),
    };
  }

  function repeatedFollowerMutation(details: Electron.OnBeforeRequestListenerDetails) {
    const scope = actionSync;
    const key =
      scope && details.resourceType === 'xhr'
        ? mutationKey(details.method, details.url)
        : undefined;
    const active = deps.getActive();
    const pane =
      key &&
      active.find(
        p => !p.view.webContents.isDestroyed() && p.view.webContents.id === details.webContentsId,
      );
    if (!scope || !key || !pane) return false;
    const now = Date.now();
    if (pane.id === scope.leader) {
      for (const [sent, at] of scope.leaderMutations) {
        if (now - at > replayWindowMs) scope.leaderMutations.delete(sent);
      }
      scope.leaderMutations.set(key, now);
      return false;
    }
    // 다른 프로필은 별도 세션이므로 해당 변경은 자체 요청으로 유지합니다.
    const leader = active.find(p => p.id === scope.leader);
    return (
      leader?.profile === pane.profile &&
      repeatsLeaderMutation({
        leaderSentAt: scope.leaderMutations.get(key),
        replayedAt: scope.replayedAt.get(pane.id),
        now,
      })
    );
  }

  function syncResponsive() {
    const active = deps.getActive();
    const origin = deps.getMode() === 'responsive' ? actionPage(deps.getUrl())?.origin : undefined;
    if (actionSync?.origin !== origin) {
      clearTimeout(actionSync?.follow?.timer);
      actionSync = origin
        ? {
            id: randomUUID(),
            origin,
            leader: active[0]?.id ?? '',
            leaderMutations: new Map(),
            replayedAt: new Map(),
            navigationReplayAt: new Map(),
          }
        : undefined;
    }
    if (actionSync && !deps.getSettings().syncActions.navigation) {
      cancelFollow(actionSync);
      for (const pane of active) pane.rendererNavigation = false;
    }
    active.forEach(configureActionSync);
  }

  function handlePaneRemoved(paneId: string) {
    if (!actionSync) return;
    actionSync.replayedAt.delete(paneId);
    actionSync.navigationReplayAt.delete(paneId);
    if (actionSync.leader === paneId) {
      cancelFollow(actionSync);
      actionSync.leaderMutations.clear();
      actionSync.leader = deps.getActive()[0]?.id ?? '';
    }
  }

  function handleBackNavigation(pane: Pane) {
    if (!actionSync) return;
    actionSync.replayedAt.delete(pane.id);
    actionSync.navigationReplayAt.delete(pane.id);
    const navEnabled = deps.getSettings().syncActions.navigation;
    if (navEnabled) startActionFrom(actionSync, pane);
    pane.rendererNavigation = navEnabled;
  }

  return {
    getScope,
    clear,
    configureActionSync,
    frameNavigation,
    startActionFrom,
    cancelFollow,
    relayIntent,
    relayAction,
    relayScroll,
    queueFollow,
    repeatedFollowerMutation,
    syncResponsive,
    handlePaneRemoved,
    handleBackNavigation,
  };
}

export type ActionSyncController = ReturnType<typeof createActionSyncController>;
