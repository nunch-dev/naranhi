import { app, Menu } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';

export function setupMenu(onOpenOptions: () => void) {
  const settingsItem: MenuItemConstructorOptions = {
    label: '설정…',
    accelerator: 'CommandOrControl+,',
    click: () => onOpenOptions(),
  };
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              settingsItem,
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : [
          {
            label: '파일',
            submenu: [settingsItem, { type: 'separator' as const }, { role: 'quit' as const }],
          },
        ]),
    { role: 'editMenu' as const },
    {
      role: 'viewMenu',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' as const },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
