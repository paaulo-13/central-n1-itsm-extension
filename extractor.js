(() => {
  "use strict";

  /* =========================================================================
   * Centralized DOM Selectors (RNF-06)
   * ========================================================================= */
  const SELECTORS = {
    glpi: {
      title: "h3.navigationheader-title",
      serviceType: 'span[id^="select2-dropdown_itilcategories_id"]',
      description: 'div.rich_text_container[data-testid="content"]',
      requesters: '[data-actortype="requester"] .actor_text',
      assignedGroups: '[data-actortype="assign"][data-itemtype="Group"] .actor_text',
    },
    mydesk: {
      modal: 'div.ant-modal[role="dialog"]',
      headerFieldContainer: "div.flex.flex-col",
      headerFieldValue: ".font-medium",
      description: ".guidelines-container",
      requesterCard: '[data-testid="requester-card"]',
      sectionLabel: "span.ant-typography-secondary",
    },
    workflow: {
      headerInfoItems: ".controls-header .info-container .info",
      description: ".service-request-incident-description-view",
      requesterTitle: ".requester-information-title",
      requesterInput: "#request-solicitante",
      portfolioItem: ".citsmart-service-request-portfolio-content-information-portfolio",
      serviceItem: ".citsmart-service-request-portfolio-content-information-service",
      activityItem: ".citsmart-service-request-portfolio-content-information-activity",
      portfolioItemTitle: ".citsmart-service-request-portfolio-content-item-title",
    },
  };

  const MYDESK_LABELS = {
    ticket: ["ticket", "chamado", "número", "número do ticket"],
    requester: ["solicitante", "requerente", "cliente", "usuário", "usuario"],
    portfolio: ["portfólios", "portfolios", "portfólio", "portfolio"],
  };

  const FALLBACK_VALUE = "Não encontrado";
  const EMPTY_DESCRIPTION_FALLBACK = "Descrição não informada";

  /* =========================================================================
   * Sanitization Pipeline Patterns (RF-04 / RNF-03)
   * ========================================================================= */
  const LEADING_TAG_REGEX = /^\[corpo\s+do\s+e-?mail\]\s*/i;

  // Stage 2: Formcreator and Service Desk template markers
  const FORM_MARKER_REGEX =
    /(?:descri[cç][aã]o\s+(?:complementar|detalhada)|relato\s+do\s+problema|^\s*solicita[cç][aã]o)\s*:\s*/im;

  // Stage 3: Trailing noise (attachments, forwarded headers, sign-offs, LGPD)
  const TRAILING_NOISE_PATTERNS = [
    // Formcreator attachment fields (e.g., "3) Anexo: arquivo.pdf", "Anexos: ...")
    /^\s*(?:\d+\)\s*)?anexos?\s*:/im,
    // Forwarded email headers in plain text
    /^\s*de\s*:.*\n\s*(?:enviado(?:\s+em)?|data)\s*:/im,
    // Standalone sign-offs
    /^\s*(?:atenciosamente|cordialmente|att\.?|grato|grata|obrigado|obrigada|abra[cç]os?|sem\s+mais|respeitosamente)[,!.\s]*$/im,
    // Standalone courtesy closing lines
    /^\s*(?:agrade[cç]o\s+desde\s+j[aá]|desde\s+j[aá][,\s]+agrade[cç]o(?:\s+pela\s+colabora[cç][aã]o)?|muito\s+obrigad[oa]|obrigad[oa]\s+pela\s+aten[cç][aã]o|fico\s+no\s+aguardo|aguardo\s+retorno)[,!.\s]*$/im,
    // Privacy / LGPD / Confidentiality / Sustainability notices
    /(?:aviso\s+de\s+privacidade|aviso\s+legal|confidencialidade|antes\s+de\s+imprimir|s[oó]\s+imprima\s+esse\s+e-?mail|esta\s+mensagem\s+pode\s+conter\s+informa[cç][oõ]es)/i,
    // Mobile signatures and standard separators
    /^\s*(?:enviado\s+do\s+meu|sent\s+from\s+my|--\s*$|_{3,})/im,
  ];

  // Stage 4: Standalone top-of-text institutional addressees & greetings
  const STANDALONE_ADDRESSEE_REGEX =
    /^(?:(?:ao|à|a)\s+)?(?:setor\s+de\s+ti|equipe\s+de\s+ti|suporte(?:\s+t[eé]cnico)?|central\s+de\s+servi[cç]os|setor\s+de\s+inform[aá]tica|ti)[,!:\s.-]*$/i;

  const STANDALONE_GREETING_REGEX =
    /^(?:prezados?(?:\(a\))?(?:\s+[\p{L}\s.'-]{1,40})?|caros?(?:\s+[\p{L}\s.'-]{1,40})?|ol[aá](?:\s+[\p{L}\s.'-]{1,30})?|oi|bom\s+dia|boa\s+tarde|boa\s+noite)(?:[,!:\s-]+(?:bom\s+dia|boa\s+tarde|boa\s+noite|tudo\s+bem\??))?[,!:\s.-]*$/iu;

  /* =========================================================================
   * Shared Sanitization & DOM Helpers
   * ========================================================================= */

  function isStandaloneGreetingOrAddressee(line) {
    return (
      STANDALONE_ADDRESSEE_REGEX.test(line) ||
      STANDALONE_GREETING_REGEX.test(line)
    );
  }

  /**
   * 6-stage sequential sanitization pipeline.
   * Preserves inline greetings (e.g., "Bom dia, meu monitor não liga.").
   */
  function sanitizeDescription(rawText) {
    if (!rawText) return EMPTY_DESCRIPTION_FALLBACK;

    // Stage 1: Structural & invisible character normalization
    const normalizedOriginal = rawText
      .replace(/\u00A0/g, " ")
      .replace(/\r\n?/g, "\n")
      .replace(LEADING_TAG_REGEX, "")
      .trim();

    if (!normalizedOriginal) return EMPTY_DESCRIPTION_FALLBACK;

    let cleaned = normalizedOriginal;

    // Stage 2: Extract core text from forms and templates
    if (FORM_MARKER_REGEX.test(cleaned)) {
      const parts = cleaned.split(FORM_MARKER_REGEX);
      cleaned = parts[parts.length - 1].trim();
    }

    // Stage 3: Cut trailing noise (attachments, sign-offs, LGPD, forwarded blocks)
    for (const pattern of TRAILING_NOISE_PATTERNS) {
      const match = cleaned.match(pattern);
      if (match && match.index !== undefined) {
        cleaned = cleaned.slice(0, match.index).trim();
      }
    }

    // Stage 4 & 6: Remove consecutive standalone top vocatives/greetings & compact whitespace
    const lines = cleaned
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    while (lines.length > 0 && isStandaloneGreetingOrAddressee(lines[0])) {
      lines.shift();
    }

    const finalResult = lines.join("\n").trim();

    // Safe fallback if everything was stripped (e.g., user wrote only "Bom dia")
    return finalResult || normalizedOriginal || EMPTY_DESCRIPTION_FALLBACK;
  }

  // Stage 5: Deduplicate consecutive identical words (e.g., "Giovana Conceição Conceição")
  function removeConsecutiveDuplicateWords(text) {
    return text.replace(/(^|\s)(\S+)(?:\s+\2)+(?=\s|$)/gi, "$1$2");
  }

  function isElementVisible(element) {
    if (!element) return false;
    const style = window.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  /**
   * Clones an HTML email container, removes Outlook signatures and forwarded
   * thread blocks, and falls back safely when the sender typed the entire
   * message inside the #Signature wrapper or after a top-level divider.
   */
  function extractCleanEmailHtmlText(container) {
    // Suporte caso o 4biz renderize a descrição dentro de um iframe ou textarea
    const innerIframe = container.querySelector("iframe");
    if (innerIframe) {
      try {
        const iframeBody = innerIframe.contentDocument?.body;
        if (iframeBody && iframeBody.innerText.trim()) {
          return extractCleanEmailHtmlText(iframeBody);
        }
      } catch {
        // Iframe cross-origin: segue para a leitura padrão do container
      }
    }

    const innerTextarea = container.querySelector("textarea");
    if (innerTextarea && innerTextarea.value.trim()) {
      return innerTextarea.value;
    }

    const htmlToText = (node) => {
      const copy = node.cloneNode(true);
      copy.querySelectorAll("style, script, meta").forEach((el) => el.remove());
      copy.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
      copy.querySelectorAll("div, p, li, tr").forEach((block) => {
        block.append("\n");
      });
      return (copy.textContent || "").trim();
    };

    const hasMeaningfulText = (text) => {
      const stripped = text
        .replace(/\u00A0/g, " ")
        .replace(LEADING_TAG_REGEX, "")
        .trim();
      return stripped.length > 0;
    };

    const stripForwardedBlocks = (node) => {
      const cutPoint = node.querySelector(
        'hr, [id*="divRplyFwdMsg" i], [id*="appendonsend" i]'
      );
      if (cutPoint) {
        let current = cutPoint;
        while (current) {
          const next = current.nextSibling;
          current.remove();
          current = next;
        }
      }
    };

    // Tentativa 1: fluxo padrão (remove assinatura HTML + cadeia de e-mails encaminhados)
    const cloneWithoutSignature = container.cloneNode(true);
    cloneWithoutSignature
      .querySelectorAll('style, script, meta, [id*="Signature" i], [data-signature-name]')
      .forEach((node) => node.remove());
    stripForwardedBlocks(cloneWithoutSignature);

    const textWithoutSignature = htmlToText(cloneWithoutSignature);
    if (hasMeaningfulText(textWithoutSignature)) {
      return textWithoutSignature;
    }

    // Tentativa 2 (Fallback): remetente digitou o relato dentro do <div id="Signature">.
    // Mantém o conteúdo (o sanitizeDescription cortará em "Atenciosamente,").
    const cloneWithSignature = container.cloneNode(true);
    stripForwardedBlocks(cloneWithSignature);

    const textWithSignature = htmlToText(cloneWithSignature);
    if (hasMeaningfulText(textWithSignature)) {
      return textWithSignature;
    }

    // Tentativa 3 (Fallback final): texto completo sem cortes estruturais
    return htmlToText(container) || container.innerText || "";
  }

  /* =========================================================================
   * 1. GLPI Extractor (with Technical Group Routing - RF-03)
   * ========================================================================= */

  function extractGlpiAssignedGroup() {
    const groupEls = document.querySelectorAll(SELECTORS.glpi.assignedGroups);
    if (groupEls.length === 0) return "";

    const groups = Array.from(groupEls)
      .map((el) => el.innerText.replace(/\u00A0/g, " ").trim())
      .filter(Boolean);

    if (groups.length === 0) return "";

    // Prioritize an N2 group if multiple technical groups are assigned
    const n2Group = groups.find((g) => /^n2\b/i.test(g));
    return n2Group || groups[0];
  }

  function extractGlpiTicket() {
    const titleElement = document.querySelector(SELECTORS.glpi.title);
    const rawTitle = titleElement ? titleElement.innerText.trim() : "";
    const numberMatch = rawTitle.match(/\((\d+)\)\s*$/);

    const serviceEl = document.querySelector(SELECTORS.glpi.serviceType);
    const descEl = document.querySelector(SELECTORS.glpi.description);
    const reqEls = document.querySelectorAll(SELECTORS.glpi.requesters);

    const requesters =
      reqEls.length > 0
        ? [
            ...new Set(
              Array.from(reqEls)
                .map((el) => removeConsecutiveDuplicateWords(el.innerText.trim()))
                .filter(Boolean)
            ),
          ].join(", ")
        : FALLBACK_VALUE;

    return {
      number: numberMatch ? numberMatch[1] : FALLBACK_VALUE,
      serviceType: serviceEl ? serviceEl.innerText.trim() : FALLBACK_VALUE,
      description: descEl
        ? sanitizeDescription(descEl.innerText)
        : EMPTY_DESCRIPTION_FALLBACK,
      requester: requesters,
      assignedGroup: extractGlpiAssignedGroup(),
    };
  }

  /* =========================================================================
   * 2. Mydesk-4biz Extractor (Modal-scoped)
   * ========================================================================= */

  function getActiveMydeskModal() {
    const modals = document.querySelectorAll(SELECTORS.mydesk.modal);
    for (const modal of modals) {
      const descEl = modal.querySelector(SELECTORS.mydesk.description);
      if (isElementVisible(modal) && descEl) {
        return modal;
      }
    }
    return null;
  }

  function findMydeskHeaderValue(modal, acceptedLabels) {
    const containers = modal.querySelectorAll(SELECTORS.mydesk.headerFieldContainer);
    for (const container of containers) {
      const labelEl = container.querySelector("p.text-sm");
      if (!labelEl) continue;

      const labelText = labelEl.innerText.trim().toLowerCase();
      if (acceptedLabels.includes(labelText)) {
        const valueEl = container.querySelector(SELECTORS.mydesk.headerFieldValue);
        if (valueEl) return valueEl.innerText.trim();
      }
    }
    return FALLBACK_VALUE;
  }

  function findMydeskSectionValue(modal, acceptedLabels, valueSelector) {
    const labels = modal.querySelectorAll(SELECTORS.mydesk.sectionLabel);
    for (const label of labels) {
      const text = label.innerText.trim().toLowerCase();
      if (acceptedLabels.includes(text)) {
        const valueEl = valueSelector
          ? label.parentElement?.querySelector(valueSelector)
          : label.nextElementSibling;
        if (valueEl) return valueEl.innerText.trim();
      }
    }
    return FALLBACK_VALUE;
  }

  function extractMydeskRequester(modal) {
    const card = modal.querySelector(SELECTORS.mydesk.requesterCard);
    if (card) {
      const nameEl = card.querySelector("span.font-semibold[title]");
      if (nameEl) {
        return removeConsecutiveDuplicateWords(nameEl.innerText.trim());
      }
    }

    const headerValue = findMydeskHeaderValue(modal, MYDESK_LABELS.requester);
    return headerValue !== FALLBACK_VALUE
      ? removeConsecutiveDuplicateWords(headerValue)
      : FALLBACK_VALUE;
  }

  function extractMydeskTicket(modal) {
    const descEl = modal.querySelector(SELECTORS.mydesk.description);

    let number = findMydeskHeaderValue(modal, MYDESK_LABELS.ticket);
    if (number === FALLBACK_VALUE) {
      number = findMydeskSectionValue(modal, MYDESK_LABELS.ticket, null);
    }

    return {
      number,
      serviceType: findMydeskSectionValue(modal, MYDESK_LABELS.portfolio, "strong"),
      description: descEl
        ? sanitizeDescription(descEl.innerText)
        : EMPTY_DESCRIPTION_FALLBACK,
      requester: extractMydeskRequester(modal),
      assignedGroup: null,
    };
  }

  /* =========================================================================
   * 3. 4biz Workflow Extractor
   * ========================================================================= */

  function extractWorkflowNumber() {
    const infoItems = document.querySelectorAll(SELECTORS.workflow.headerInfoItems);
    for (const item of infoItems) {
      const titleEl = item.querySelector(".title");
      if (!titleEl) continue;

      const label = titleEl.innerText.trim().toLowerCase();
      if (label === "número" || label === "numero") {
        const valueEl = item.querySelector(".description");
        if (valueEl) return valueEl.innerText.trim();
      }
    }
    return FALLBACK_VALUE;
  }

  function extractWorkflowPortfolioTitle(containerSelector) {
    const titleEl = document.querySelector(
      `${containerSelector} ${SELECTORS.workflow.portfolioItemTitle}`
    );
    if (!titleEl) return null;

    const clone = titleEl.cloneNode(true);
    clone.querySelectorAll("span").forEach((span) => span.remove());

    const text = clone.textContent.trim();
    return text || null;
  }

  function extractWorkflowServiceType() {
    const parts = [
      extractWorkflowPortfolioTitle(SELECTORS.workflow.portfolioItem),
      extractWorkflowPortfolioTitle(SELECTORS.workflow.serviceItem),
      extractWorkflowPortfolioTitle(SELECTORS.workflow.activityItem),
    ].filter(Boolean);

    return parts.length > 0 ? parts.join(" > ") : FALLBACK_VALUE;
  }

  function extractWorkflowRequester() {
    const titleEl = document.querySelector(SELECTORS.workflow.requesterTitle);
    if (titleEl && titleEl.innerText.trim()) {
      return removeConsecutiveDuplicateWords(titleEl.innerText.trim());
    }

    const inputEl = document.querySelector(SELECTORS.workflow.requesterInput);
    if (inputEl && inputEl.value?.trim()) {
      return removeConsecutiveDuplicateWords(inputEl.value.trim());
    }

    return FALLBACK_VALUE;
  }

  function extractWorkflowDescription() {
    const candidates = document.querySelectorAll(SELECTORS.workflow.description);

    // 1. Prioriza o container visível que possua texto
    for (const el of candidates) {
      if (!isElementVisible(el)) continue;
      const raw = extractCleanEmailHtmlText(el);
      if (raw && raw.trim()) {
        return sanitizeDescription(raw);
      }
    }

    // 2. Fallback: lê qualquer container encontrado mesmo que a checagem de visibilidade falhe
    for (const el of candidates) {
      const raw = extractCleanEmailHtmlText(el);
      if (raw && raw.trim()) {
        return sanitizeDescription(raw);
      }
    }

    return EMPTY_DESCRIPTION_FALLBACK;
  }

  function extractWorkflowTicket() {
    return {
      number: extractWorkflowNumber(),
      serviceType: extractWorkflowServiceType(),
      description: extractWorkflowDescription(),
      requester: extractWorkflowRequester(),
      assignedGroup: null,
    };
  }

  /* =========================================================================
   * Platform Detection & Return Payload (RF-01 / RF-02)
   * ========================================================================= */

  function detectAndExtract() {
    if (document.querySelector(SELECTORS.glpi.title)) {
      return {
        found: true,
        platform: "GLPI",
        ticket: extractGlpiTicket(),
      };
    }

    const mydeskModal = getActiveMydeskModal();
    if (mydeskModal) {
      return {
        found: true,
        platform: "MYDESK",
        ticket: extractMydeskTicket(mydeskModal),
      };
    }

    if (document.querySelector(SELECTORS.workflow.description)) {
      return {
        found: true,
        platform: "4BIZ WORKFLOW",
        ticket: extractWorkflowTicket(),
      };
    }

    return { found: false };
  }

  return detectAndExtract();
})();