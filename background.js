"use strict";

/* ===========================================================================
 * ROUTE CONFIGURATION (Tabela De/Para - RNF-06)
 * - Em Homologação (Dry-Run): aponte os chatId dos contratos para o grupo de testes.
 * - Em Produção: substitua pelos chat_ids reais de cada contrato externo.
 * - NUNCA insira o Token do Bot neste arquivo (use a tela de Opções).
 * =========================================================================== */
const ROUTE_CONFIG = {
  // Chat ID do grupo exclusivo de auditoria ("Central N1 - Logs")
  LOG_CHAT_ID: "-XXXXX",

  // Mapeamento de rotas (chaves GLPI devem seguir o formato normalizado "GLPI:N2 - NOME")
  ROUTES: {
    "GLPI:N2 - CONTRATO1": {
      contractName: "Contrato1",
      groupName: "Central N1 - Contrato XXX (glpi)",
      chatId: "-XXXXX",
    },
    "GLPI:N2 - CONTRATO2": {
      contractName: "Contrato2",
      groupName: "Central N1 - Contrato XXX (glpi)",
      chatId: "-XXXXXX",
    },
    "GLPI:N2 - XXXXX": {
      contractName: "Contrato3",
      groupName: "Central N1 - Contrato XXXXX (glpi)",
      chatId: "-XXXXXXX",
    },
    MYDESK: {
      contractName: "Contrato XXX (Mydesk)",
      groupName: "Central N1 - Contrato XXXX",
      chatId: "-XXXXXX",
    },
    "4BIZ WORKFLOW": {
      contractName: "Contrato XXX (4BIZ OXYGEN)",
      groupName: "Central XXXX - Contrato XXXXX",
      chatId: "-XXXXXX",
    },
  },
};

const STORAGE_KEYS = {
  BOT_TOKEN: "botToken",
  OPERATOR_NAME: "operatorName",
  DISPATCHED_TICKETS: "dispatched_tickets",
  PENDING_LOGS: "pending_logs",
};

const MAX_DISPATCH_HISTORY = 2000;

/* ===========================================================================
 * Main Extension Click Orchestrator
 * =========================================================================== */
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;

  try {
    // 1. Validar credenciais locais (RF-08 / RNF-02)
    const storage = await chrome.storage.local.get([
      STORAGE_KEYS.BOT_TOKEN,
      STORAGE_KEYS.OPERATOR_NAME,
      STORAGE_KEYS.DISPATCHED_TICKETS,
    ]);

    const botToken = (storage[STORAGE_KEYS.BOT_TOKEN] || "").trim();
    const operatorName = (storage[STORAGE_KEYS.OPERATOR_NAME] || "").trim();

    if (!botToken || !operatorName) {
      await notifyTopFrame(
        tab.id,
        "Configure o Token do Bot e o Operador N1 nas Opções da extensão.",
        "warning"
      );
      chrome.runtime.openOptionsPage();
      return;
    }

    // 2. Tentar reenviar logs pendentes na fila offline (RF-07 / CT-06)
    await flushPendingLogs(botToken);

    // 3. Injetar extrator na aba ativa e iframes (RF-01 / RF-02)
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ["extractor.js"],
    });

    const match = results.find((entry) => entry?.result?.found)?.result;

    if (!match) {
      await notifyTopFrame(tab.id, "⚠️ Chamado não encontrado nesta tela.", "warning");
      return;
    }

    const { platform, ticket } = match;

    // 4. Resolver rota e validar trava de escopo do GLPI (RF-03 / CT-02)
    const routeResolution = resolveRoute(platform, ticket.assignedGroup);
    if (!routeResolution.allowed) {
      await notifyTopFrame(tab.id, routeResolution.warningMessage, "warning");
      return;
    }

    const { route, platformLabel } = routeResolution;

    // Monta o card antes da trava para permitir cópia/debug no Ctrl+C
    const cardMessage = formatTechnicalCard(ticket);

    // 5. Verificar trava anti-duplicidade (RF-05 / CT-04)
    const dispatchedMap = storage[STORAGE_KEYS.DISPATCHED_TICKETS] || {};
    const ticketKey = `${platform}_${ticket.number}`;

    if (dispatchedMap[ticketKey]) {
      await copyAndNotifyTopFrame(
        tab.id,
        cardMessage,
        `Chamado ${ticket.number} (${platform}) já enviado ao Telegram. Copiado para o Ctrl+C!`,
        "warning"
      );
      return;
    }

    // 6. Disparo 1: Enviar card formatado ao grupo técnico do contrato (RF-06)
    const dispatchResult = await sendTelegramMessage(botToken, route.chatId, cardMessage);

    const timestamp = formatBrazilDateTime(new Date());
    let auditLogMessage = "";

    if (dispatchResult.ok) {
      // Registrar idempotência no storage local
      await recordDispatchedTicket(ticketKey, {
        timestamp,
        platform,
        contract: route.contractName,
        groupName: route.groupName,
        operator: operatorName,
      });

      await copyAndNotifyTopFrame(
        tab.id,
        cardMessage,
        `✅ Chamado ${ticket.number} enviado para ${route.groupName} (e copiado no Ctrl+C)!`,
        "success"
      );

      auditLogMessage = formatSuccessAuditLog({
        timestamp,
        platformLabel,
        contractName: route.contractName,
        groupName: route.groupName,
        ticketNumber: ticket.number,
        operatorName,
      });
    } else {
      await copyAndNotifyTopFrame(
        tab.id,
        cardMessage,
        `❌ Falha ao enviar chamado ${ticket.number} (copiado no Ctrl+C): ${dispatchResult.error}`,
        "error"
      );

      auditLogMessage = formatFailureAuditLog({
        timestamp,
        platformLabel,
        contractName: route.contractName,
        groupName: route.groupName,
        ticketNumber: ticket.number,
        operatorName,
        errorReason: dispatchResult.error,
      });
    }

    // 7. Disparo 2: Gravar recibo no grupo Central N1 - Logs com contingência offline (RF-06 / RF-07)
    await sendAuditLogWithContingency(botToken, auditLogMessage);
  } catch (error) {
    console.error("[CentralN1Dispatch] Erro inesperado na orquestração:", error);
    await notifyTopFrame(
      tab.id,
      "❌ Erro interno na extensão. Verifique o console do Service Worker.",
      "error"
    );
  }
});

/* ===========================================================================
 * Routing & GLPI Scope Guard (RF-03)
 * =========================================================================== */

function normalizeGlpiGroupName(rawGroup) {
  return rawGroup
    .replace(/\u00A0/g, " ")
    .trim()
    .toUpperCase()
    .replace(/\s*-\s*/g, " - ")
    .replace(/\s+/g, " ");
}

function resolveRoute(platform, assignedGroup) {
  if (platform === "GLPI") {
    if (!assignedGroup || !assignedGroup.trim()) {
      return {
        allowed: false,
        warningMessage:
          "⚠️ Bloqueado: atribua o chamado a um grupo técnico N2 no GLPI antes de enviar.",
      };
    }

    const normalizedGroup = normalizeGlpiGroupName(assignedGroup);

    // Bloqueia filas N1, Sede ou qualquer grupo que não inicie com N2
    if (!normalizedGroup.startsWith("N2") || normalizedGroup.includes("SEDE")) {
      return {
        allowed: false,
        warningMessage: `⚠️ Bloqueado: grupo "${assignedGroup}" é de atendimento N1/Sede (envio externo dispensado).`,
      };
    }

    const routeKey = `GLPI:${normalizedGroup}`;
    const route = ROUTE_CONFIG.ROUTES[routeKey];

    if (!route) {
      return {
        allowed: false,
        warningMessage: `⚠️ Grupo técnico "${assignedGroup}" não possui rota configurada no Telegram.`,
      };
    }

    return {
      allowed: true,
      route,
      platformLabel: `GLPI (${assignedGroup})`,
    };
  }

  const route = ROUTE_CONFIG.ROUTES[platform];
  if (!route) {
    return {
      allowed: false,
      warningMessage: `⚠️ Plataforma "${platform}" não possui rota configurada.`,
    };
  }

  return {
    allowed: true,
    route,
    platformLabel: platform,
  };
}

/* ===========================================================================
 * Telegram Bot API Client & Offline Contingency Queue (RF-06 / RF-07)
 * =========================================================================== */

async function sendTelegramMessage(botToken, chatId, text) {
  const endpoint = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
    });

    const data = await response.json().catch(() => null);

    if (response.ok && data?.ok) {
      return { ok: true, isNetworkError: false };
    }

    const apiError = data?.description || `HTTP ${response.status}`;
    return { ok: false, isNetworkError: false, error: apiError };
  } catch (networkError) {
    return {
      ok: false,
      isNetworkError: true,
      error: `Falha de rede (${networkError.message || "sem conexão"})`,
    };
  }
}

async function sendAuditLogWithContingency(botToken, auditLogText) {
  const logResult = await sendTelegramMessage(
    botToken,
    ROUTE_CONFIG.LOG_CHAT_ID,
    auditLogText
  );

  if (!logResult.ok && logResult.isNetworkError) {
    const storage = await chrome.storage.local.get(STORAGE_KEYS.PENDING_LOGS);
    const pendingLogs = Array.isArray(storage[STORAGE_KEYS.PENDING_LOGS])
      ? storage[STORAGE_KEYS.PENDING_LOGS]
      : [];

    pendingLogs.push({
      text: auditLogText,
      queuedAt: new Date().toISOString(),
    });

    await chrome.storage.local.set({ [STORAGE_KEYS.PENDING_LOGS]: pendingLogs });
  }
}

async function flushPendingLogs(botToken) {
  const storage = await chrome.storage.local.get(STORAGE_KEYS.PENDING_LOGS);
  const pendingLogs = Array.isArray(storage[STORAGE_KEYS.PENDING_LOGS])
    ? storage[STORAGE_KEYS.PENDING_LOGS]
    : [];

  if (pendingLogs.length === 0) return { flushed: 0, remaining: 0 };

  const stillPending = [];
  let flushedCount = 0;

  for (const item of pendingLogs) {
    const res = await sendTelegramMessage(botToken, ROUTE_CONFIG.LOG_CHAT_ID, item.text);
    if (res.ok) {
      flushedCount++;
    } else if (res.isNetworkError) {
      stillPending.push(item);
    } else {
      // Erro permanente de API (ex.: chat_id inválido): mantém na fila para inspeção
      stillPending.push(item);
    }
  }

  await chrome.storage.local.set({ [STORAGE_KEYS.PENDING_LOGS]: stillPending });
  return { flushed: flushedCount, remaining: stillPending.length };
}

// Permite acionamento manual do reenvio de fila pela página de Opções
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.action === "FLUSH_PENDING_LOGS") {
    chrome.storage.local
      .get(STORAGE_KEYS.BOT_TOKEN)
      .then(async (storage) => {
        const token = (storage[STORAGE_KEYS.BOT_TOKEN] || "").trim();
        if (!token) {
          sendResponse({ ok: false, error: "Token não configurado." });
          return;
        }
        const summary = await flushPendingLogs(token);
        sendResponse({ ok: true, ...summary });
      })
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});

/* ===========================================================================
 * Storage & Formatting Helpers (RNF-03 - Zero PII in Logs)
 * =========================================================================== */

async function recordDispatchedTicket(ticketKey, metadata) {
  const storage = await chrome.storage.local.get(STORAGE_KEYS.DISPATCHED_TICKETS);
  const map = storage[STORAGE_KEYS.DISPATCHED_TICKETS] || {};

  map[ticketKey] = metadata;

  // Limita o tamanho do histórico local para evitar crescimento indefinido
  const keys = Object.keys(map);
  if (keys.length > MAX_DISPATCH_HISTORY) {
    delete map[keys[0]];
  }

  await chrome.storage.local.set({ [STORAGE_KEYS.DISPATCHED_TICKETS]: map });
}

function formatBrazilDateTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatTechnicalCard(ticket) {
  return [
    "Abertura de Ticket",
    "",
    `🔹 Número do Chamado: ${ticket.number}`,
    `🔹 Tipo de Atendimento: ${ticket.serviceType}`,
    `🔹 Descrição: ${ticket.description}`,
    `⚠️ Requerente: ${ticket.requester}`,
  ].join("\n");
}

function formatSuccessAuditLog({
  timestamp,
  platformLabel,
  contractName,
  groupName,
  ticketNumber,
  operatorName,
}) {
  return [
    "✅ LOG DE TRIAGEM | SUCESSO",
    `🕒 Data/Hora: ${timestamp}`,
    `🏢 Plataforma: ${platformLabel}`,
    `📄 Contrato: ${contractName}`,
    `🎯 Grupo Destino: ${groupName}`,
    `🎫 Ticket: ${ticketNumber}`,
    `👤 Operador N1: ${operatorName}`,
  ].join("\n");
}

function formatFailureAuditLog({
  timestamp,
  platformLabel,
  contractName,
  groupName,
  ticketNumber,
  operatorName,
  errorReason,
}) {
  return [
    "❌ LOG DE TRIAGEM | FALHA DE ENVIO",
    `🕒 Data/Hora: ${timestamp}`,
    `🏢 Plataforma: ${platformLabel}`,
    `📄 Contrato: ${contractName}`,
    `🎯 Grupo Destino: ${groupName}`,
    `🎫 Ticket: ${ticketNumber}`,
    `👤 Operador N1: ${operatorName}`,
    `⚠️ Motivo Técnico: ${errorReason}`,
  ].join("\n");
}

/* ===========================================================================
 * Visual Toast Notification & Clipboard Helpers (Top Frame)
 * =========================================================================== */

async function notifyTopFrame(tabId, message, type) {
  const colors = {
    success: "#16a34a",
    warning: "#d97706",
    error: "#dc2626",
  };

  await chrome.scripting.executeScript({
    target: { tabId },
    args: [message, colors[type] || colors.warning],
    func: (msg, bgColor) => {
      const existing = document.getElementById("central-n1-dispatch-toast");
      if (existing) existing.remove();

      const toast = document.createElement("div");
      toast.id = "central-n1-dispatch-toast";
      toast.innerText = msg;

      Object.assign(toast.style, {
        position: "fixed",
        top: "20px",
        right: "20px",
        maxWidth: "420px",
        backgroundColor: bgColor,
        color: "#ffffff",
        padding: "12px 18px",
        borderRadius: "8px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        fontSize: "14px",
        fontWeight: "600",
        lineHeight: "1.4",
        zIndex: "2147483647",
        boxShadow: "0 4px 14px rgba(0, 0, 0, 0.28)",
      });

      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 4500);
    },
  });
}

async function copyAndNotifyTopFrame(tabId, textToCopy, message, type) {
  const colors = {
    success: "#16a34a",
    warning: "#d97706",
    error: "#dc2626",
  };

  await chrome.scripting.executeScript({
    target: { tabId },
    args: [textToCopy, message, colors[type] || colors.warning],
    func: async (text, msg, bgColor) => {
      const showToast = (toastMsg, color) => {
        const existing = document.getElementById("central-n1-dispatch-toast");
        if (existing) existing.remove();

        const toast = document.createElement("div");
        toast.id = "central-n1-dispatch-toast";
        toast.innerText = toastMsg;

        Object.assign(toast.style, {
          position: "fixed",
          top: "20px",
          right: "20px",
          maxWidth: "420px",
          backgroundColor: color,
          color: "#ffffff",
          padding: "12px 18px",
          borderRadius: "8px",
          fontFamily: "system-ui, -apple-system, sans-serif",
          fontSize: "14px",
          fontWeight: "600",
          lineHeight: "1.4",
          zIndex: "2147483647",
          boxShadow: "0 4px 14px rgba(0, 0, 0, 0.28)",
        });

        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 4500);
      };

      const copyWithFallback = (value) => {
        const textarea = document.createElement("textarea");
        textarea.value = value;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        const copied = document.execCommand("copy");
        textarea.remove();
        return copied;
      };

      try {
        await navigator.clipboard.writeText(text);
      } catch {
        copyWithFallback(text);
      }

      showToast(msg, bgColor);
    },
  });
}