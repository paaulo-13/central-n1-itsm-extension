"use strict";

const STORAGE_KEYS = {
  BOT_TOKEN: "botToken",
  OPERATOR_NAME: "operatorName",
  DISPATCHED_TICKETS: "dispatched_tickets",
  PENDING_LOGS: "pending_logs",
};

const botTokenInput = document.getElementById("botToken");
const operatorNameInput = document.getElementById("operatorName");
const toggleTokenBtn = document.getElementById("toggleTokenBtn");
const saveBtn = document.getElementById("saveBtn");
const flushLogsBtn = document.getElementById("flushLogsBtn");
const clearHistoryBtn = document.getElementById("clearHistoryBtn");
const statusMsg = document.getElementById("statusMsg");
const dispatchedCountEl = document.getElementById("dispatchedCount");
const pendingLogsCountEl = document.getElementById("pendingLogsCount");

function setStatus(message, type = "success") {
  statusMsg.textContent = message;
  statusMsg.className = `status ${type}`;
}

async function loadState() {
  const data = await chrome.storage.local.get([
    STORAGE_KEYS.BOT_TOKEN,
    STORAGE_KEYS.OPERATOR_NAME,
    STORAGE_KEYS.DISPATCHED_TICKETS,
    STORAGE_KEYS.PENDING_LOGS,
  ]);

  botTokenInput.value = data[STORAGE_KEYS.BOT_TOKEN] || "";
  operatorNameInput.value = data[STORAGE_KEYS.OPERATOR_NAME] || "";

  const dispatched = data[STORAGE_KEYS.DISPATCHED_TICKETS] || {};
  const pendingLogs = Array.isArray(data[STORAGE_KEYS.PENDING_LOGS])
    ? data[STORAGE_KEYS.PENDING_LOGS]
    : [];

  dispatchedCountEl.textContent = Object.keys(dispatched).length;
  pendingLogsCountEl.textContent = pendingLogs.length;
}

toggleTokenBtn.addEventListener("click", () => {
  const isPassword = botTokenInput.type === "password";
  botTokenInput.type = isPassword ? "text" : "password";
  toggleTokenBtn.textContent = isPassword ? "Ocultar" : "Mostrar";
});

saveBtn.addEventListener("click", async () => {
  const botToken = botTokenInput.value.trim();
  const operatorName = operatorNameInput.value.trim();

  if (!botToken || !operatorName) {
    setStatus("⚠️ Preencha o Token do Bot e o Operador N1.", "warning");
    return;
  }

  await chrome.storage.local.set({
    [STORAGE_KEYS.BOT_TOKEN]: botToken,
    [STORAGE_KEYS.OPERATOR_NAME]: operatorName,
  });

  setStatus("✅ Configurações salvas com segurança no navegador.", "success");
});

flushLogsBtn.addEventListener("click", async () => {
  setStatus("Processando fila de logs pendentes...", "warning");
  chrome.runtime.sendMessage({ action: "FLUSH_PENDING_LOGS" }, async (response) => {
    if (response?.ok) {
      setStatus(
        `✅ Fila processada: ${response.flushed} enviado(s), ${response.remaining} pendente(s).`,
        "success"
      );
      await loadState();
    } else {
      setStatus(`❌ Erro ao reenviar: ${response?.error || "desconhecido"}`, "error");
    }
  });
});

clearHistoryBtn.addEventListener("click", async () => {
  const confirmed = confirm(
    "Deseja limpar o histórico local da trava anti-duplicidade? (Recomendado apenas ao encerrar o Dry-Run)."
  );
  if (!confirmed) return;

  await chrome.storage.local.set({ [STORAGE_KEYS.DISPATCHED_TICKETS]: {} });
  setStatus("✅ Histórico anti-duplicidade zerado.", "success");
  await loadState();
});

document.addEventListener("DOMContentLoaded", loadState);