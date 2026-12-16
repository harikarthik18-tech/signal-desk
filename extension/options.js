const input = document.getElementById("url");
const status = document.getElementById("status");
chrome.storage.sync.get("signaldeskUrl").then(({ signaldeskUrl }) => {
  input.value = signaldeskUrl || "http://localhost:5173";
});
document.getElementById("save").addEventListener("click", async () => {
  const value = input.value.trim();
  if (!/^https?:\/\//i.test(value)) {
    status.textContent = "Enter a full address starting with http:// or https://";
    return;
  }
  await chrome.storage.sync.set({ signaldeskUrl: value });
  status.textContent = "Saved.";
});
