// Opens SignalDesk with the page URL, title and any selected text.
// Nothing is sent anywhere else, and the founder decides what to do in the app.
const DEFAULT_BASE = "http://localhost:5173";

async function baseUrl() {
  const { signaldeskUrl } = await chrome.storage.sync.get("signaldeskUrl");
  return (signaldeskUrl || DEFAULT_BASE).replace(/\/+$/, "");
}

async function sendToSignalDesk(tab, selection = "") {
  if (!tab?.url || !/^https?:/i.test(tab.url)) return;
  const params = new URLSearchParams({ save: tab.url, title: tab.title || "" });
  if (selection) params.set("text", selection.slice(0, 1000));
  chrome.tabs.create({ url: `${await baseUrl()}/?${params.toString()}` });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "signaldesk-page", title: "Send page to SignalDesk", contexts: ["page", "link"] });
  chrome.contextMenus.create({ id: "signaldesk-selection", title: "Send selection to SignalDesk", contexts: ["selection"] });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const target = info.linkUrl ? { url: info.linkUrl, title: info.linkUrl } : tab;
  sendToSignalDesk(target, info.selectionText || "");
});

chrome.action.onClicked.addListener((tab) => sendToSignalDesk(tab));
