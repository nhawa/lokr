chrome.runtime.onInstalled.addListener(() => {
  // No-op: the popup owns connection and capture state. Keeping a listener
  // documents that the service worker intentionally holds no state.
});
