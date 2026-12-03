// Sandboxed Chromium content-script adapter for the shared picker. The
// bootstrap is packaged locally and never adds anything to the page's API.
const require = () => ({ ipcRenderer: {
  on(channel, handler) {
    chrome.runtime.onMessage.addListener((message, sender) => {
      if (sender.id !== chrome.runtime.id || message?.type !== 'picker-delivery' || message.channel !== channel) return;
      const { payload } = message;
      if (payload?.url && new URL(payload.url).href !== location.href) return;
      handler(null, payload);
    });
  },
  send(type, payload) {
    void chrome.runtime.sendMessage({ type, payload }).catch(() => {});
  }
} });
