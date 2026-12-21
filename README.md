# Central N1 - Triagem e Despacho

![Chrome Extension](https://img.shields.io/badge/Chrome_Extension-Manifest_V3-4285F4?style=flat-square&logo=googlechrome&logoColor=FFFFFF)
![Versão](https://img.shields.io/badge/Vers%C3%A3o-3.0.0-1F6FEB?style=flat-square)
![JavaScript](https://img.shields.io/badge/JavaScript-ES6%2B-F7DF1E?style=flat-square&logo=javascript&logoColor=000000)
![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=FFFFFF)
![LGPD](https://img.shields.io/badge/Privacidade-LGPD-2EA043?style=flat-square)
![Telegram](https://img.shields.io/badge/Despacho-Telegram-26A5E4?style=flat-square&logo=telegram&logoColor=FFFFFF)

Extensão para Google Chrome (**Manifest V3**, versão `3.0.0`) desenvolvida em JavaScript e HTML para apoiar a triagem N1 de chamados ITSM, com extração estruturada de informações, sanitização orientada à LGPD, roteamento multi-contrato e despacho operacional via Telegram.

---

## Sobre o Projeto

- **Problema real:** em rotinas de Service Desk e sustentação de TI (N1), a triagem manual de chamados e o repasse de alertas para grupos operacionais geram retrabalho repetitivo — cópia manual de campos, verificação de contrato responsável e risco de exposição indevida de dados pessoais ao compartilhar informações fora da ferramenta de ITSM.
- **Decisão técnica:** desenvolver a extensão **Central N1 - Triagem e Despacho** (`v3.0.0`) diretamente sobre a especificação **Chrome Manifest V3** utilizando **JavaScript e HTML** puros, sem dependência de bundler ou etapa de compilação, permitindo execução leve no navegador do analista e instalação local em modo desenvolvedor (`chrome://extensions`).
- **Resultado observável:** padronização da coleta de dados do chamado, remoção ou mascaramento prévio de dados sensíveis conforme diretrizes da LGPD (Lei nº 13.709/2018), direcionamento automático segundo regras de cada contrato e despacho formatado para o Telegram, consolidado no repositório `central-n1-itsm-extension`.

---

## Funcionalidades e Arquitetura

### Fluxo Funcional

1. **Extração automatizada multi-plataforma (`extractor.js`):** captura os campos relevantes do chamado diretamente na interface web de plataformas ITSM (**GLPI**, **MyDesk** e **4BIZ Workflow**), evitando transcrição manual e erros de digitação.
2. **Sanitização orientada à LGPD:** aplica tratamento prévio sobre dados pessoais identificáveis antes de compor a mensagem final de encaminhamento.
3. **Roteamento multi-contrato (`background.js`):** identifica o grupo técnico / contrato responsável e consulta a tabela de rotas (`ROUTE_CONFIG`) para selecionar o destino de envio e o log de auditoria.
4. **Despacho operacional para o Telegram:** formata o resumo sanitizado do chamado e realiza o envio estruturado via `https://api.telegram.org/`, registrando histórico local de despachos e pendências.

### Arquitetura Técnica (Manifest V3)

- **Plataforma:** extensão **Google Chrome Manifest V3** (`manifest.json`, versão `3.0.0`, permissões `activeTab`, `scripting`, `storage` e `host_permissions` restrito a `https://api.telegram.org/*`).
- **Implementação sem bundler:** lógica construída em **JavaScript (ES6+)** e **HTML5** puros (`background.js`, `extractor.js`, `options.html`, `options.js`), executando diretamente no navegador sem etapa de build externo.
- **Isolamento de credenciais:** o token do bot (`botToken`) e a identificação do operador (`operatorName`) são configurados pela tela de **Opções** (`options.html` / `options.js`) e armazenados exclusivamente em `chrome.storage.local` — nunca gravados no código-fonte.
- **Distribuição:** empacotamento voltado ao uso local controlado via carregamento em modo desenvolvedor no Chrome.

---

## Segurança e Privacidade (LGPD)

Por atuar diretamente sobre dados de chamados e integrações de mensageria operacional, o projeto adota duas camadas de proteção:

- **Sanitização no fluxo de triagem:** dados pessoais protegidos pela **LGPD (Lei nº 13.709/2018)** presentes no chamado são tratados antes do despacho externo, reduzindo a superfície de exposição em canais operacionais.
- **Higiene de credenciais e dados corporativos:** o repositório não armazena nenhum token real de bot, `chat_id` real, endereço interno de infraestrutura ou nome real de cliente/contrato.

### Configuração Segura no Ambiente Local

1. **Credenciais sensíveis via `options.html` (`chrome.storage.local`):** o `botToken` do Telegram e o `operatorName` são preenchidos na página de opções da extensão e ficam salvos apenas localmente no perfil do navegador.
2. **Tabela de rotas sanitizada em `background.js` (`ROUTE_CONFIG`):** o repositório versiona apenas identificadores genéricos (`CONTRATO1`, `CONTRATO2`, `chatId: "-XXXXX"`). Para uso em homologação (*dry-run*) ou produção, substitua localmente os `chatId` de destino sem commitar valores reais no Git:

```javascript
// exemplo-config-sanitizada
const ROUTE_CONFIG = {
  LOG_CHAT_ID: "-XXXXX",
  ROUTES: {
    "GLPI:N2 - CONTRATO1": {
      contractName: "Contrato1",
      groupName: "Central N1 - Contrato XXX (glpi)",
      chatId: "-XXXXX"
    }
  }
};
```

---

## Como Executar

### Pré-Requisitos

- Navegador **Google Chrome** (ou Chromium compatível com **Manifest V3**);
- **Git** instalado para clonar o repositório localmente;
- Token de um bot próprio do Telegram (criado via `@BotFather`) e `chat_id` de um grupo de testes.

### 1. Clonar o Repositório e Ajustar Rotas Locais

```powershell
git clone https://github.com/paaulo-13/central-n1-itsm-extension.git
Set-Location central-n1-itsm-extension
```

Se desejar testar o envio real para um grupo de homologação, atualize localmente os valores de `chatId` em `ROUTE_CONFIG` dentro de `background.js` (mantendo esses valores fora de commits públicos).

### 2. Instalar no Chrome em Modo Desenvolvedor

1. Abra o Google Chrome e acesse `chrome://extensions` na barra de endereços.
2. Ative a opção **Modo do desenvolvedor** (*Developer mode*) no canto superior direito da tela.
3. Clique em **Carregar sem compactação** (*Load unpacked*) e selecione a pasta raiz do repositório (`central-n1-itsm-extension`) contendo `manifest.json`.
4. Clique com o botão direito no ícone da extensão → **Opções** (`options.html`) e preencha o **Token do Bot** e a **Identificação do Operador N1** (salvos localmente em `chrome.storage.local`).
5. Com um chamado aberto em uma das plataformas suportadas (GLPI, MyDesk ou 4BIZ), clique no ícone da extensão para executar a triagem sanitizada e o despacho.

---

## Autor

**Paulo Sérgio Moreira** — Salvador, BA - Brasil  
Graduando em Análise e Desenvolvimento de Sistemas (UNIJORGE) e Técnico em Eletrônica (IFBA), com atuação em Operações de TI e sustentação ITSM (N1/N2, GLPI, ServiceNow) aplicando desenvolvimento web e automação à eficiência operacional.

- **GitHub:** [github.com/paaulo-13](https://github.com/paaulo-13)
- **LinkedIn:** [linkedin.com/in/paulosergio13](https://www.linkedin.com/in/paulosergio13/)
- **E-mail:** [thepaulo1313@gmail.com](mailto:thepaulo1313@gmail.com)
