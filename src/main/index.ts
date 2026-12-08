import { app, ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import appIconPath from '../assets/icon.png?asset';
import { IPC_CHANNELS } from '../shared/ipc.ts';
import type { startDemo } from '../verify/demo.ts';
import { createCommandHandler } from './ipc/commands.ts';
import { createWorkbenchController } from './panes/workbench-state.ts';
import { setupMenu } from './window/menu.ts';

const verify = process.argv.includes('--verify-desktop');
// Keep existing settings and browser profiles when the product name changes.
const dataPath = verify
  ? join(app.getPath('temp'), 'naranhi-qa-' + randomUUID())
  : join(app.getPath('appData'), 'pane-workbench');
app.setPath('userData', dataPath);
app.setPath('sessionData', dataPath);

const controller = createWorkbenchController({ appIconPath, verify });
const handleCommand = createCommandHandler(controller);

let demo: Awaited<ReturnType<typeof startDemo>> | undefined;

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  demo?.close();
});

void app
  .whenReady()
  .then(async () => {
    await controller.initSettings();
    if (verify) {
      const { startDemo: launchDemo } = await import('../verify/demo.ts');
      demo = await launchDemo();
    }
    if (process.platform === 'darwin') {
      const appIcon = controller.loadAppIcon();
      if (appIcon) app.dock?.setIcon(appIcon);
      app.setAboutPanelOptions({ applicationName: '나란히', iconPath: appIconPath });
    }
    setupMenu(controller.openOptionsInUI);
    ipcMain.handle(IPC_CHANNELS.command, handleCommand);
    ipcMain.on(IPC_CHANNELS.actionSyncIntent, controller.actionSync.relayIntent);
    ipcMain.on(IPC_CHANNELS.actionSyncEvent, controller.actionSync.relayAction);
    ipcMain.on(IPC_CHANNELS.actionSyncScroll, controller.actionSync.relayScroll);
    controller.createWindow();
    if (verify) {
      const { verifyDesktop } = await import('../verify/verify-desktop.ts');
      const timer = setTimeout(() => {
        console.error('Desktop verification timed out');
        app.exit(1);
      }, 20000);
      try {
        await verifyDesktop(controller.desktopHarness(demo));
        clearTimeout(timer);
        app.quit();
      } catch (err) {
        clearTimeout(timer);
        console.error(err);
        app.exit(1);
      }
    }
  })
  .catch(err => {
    console.error(err);
    app.exit(1);
  });
