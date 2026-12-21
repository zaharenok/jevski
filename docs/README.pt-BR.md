<div align="center">

<img src="banner.svg" alt="jevski: o agente de navegador open source para o Chrome" width="880">

# jevski

**A alternativa a Skydive para controlar o seu navegador: open source e sem coleira.**

Roda dentro do Chrome no macOS, Windows e Linux (funciona na UE, no Reino Unido e no resto do mundo). Leitura do DOM primeiro, ancoragem visual 2x2, voz, Ollama ou BYOK e 27 ferramentas MCP.

[Instalação](#-instalação) · [Recursos](#-recursos) · [Demo](#-veja-em-ação) · [MCP](#-ponte-mcp) · [Segurança](#-segurança-e-privacidade)

[English](../README.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [中文](README.zh.md) · [Español](README.es.md) · [Français](README.fr.md) · [日本語](README.ja.md) · **Português** · [한국어](README.ko.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-00330d?labelColor=0a0a0a&style=flat-square)](../LICENSE)
[![MCP](https://img.shields.io/badge/MCP-27_tools-00330d?labelColor=0a0a0a&style=flat-square)](#-ponte-mcp)
[![Chrome](https://img.shields.io/badge/Chrome-extension-00330d?labelColor=0a0a0a&style=flat-square)](#-instalação)
[![Node](https://img.shields.io/badge/node-18%2B-00330d?labelColor=0a0a0a&style=flat-square)](MCP_CONFIG.md)

</div>

---

## 🧠 O que o Jevski faz de diferente

| Sem o Jevski | Com o Jevski |
|---|---|
| Você clica de novo nos mesmos filtros, formulários e checkouts em todo site | Entregue uma tarefa no painel lateral do Chrome e deixe o Jevski cuidar dos cliques, da digitação e da rolagem |
| Agentes que adivinham pixels a partir do vídeo da tela | Lê primeiro elementos, rótulos e links reais do DOM e só recorre à ancoragem visual 2x2 em canvas ou ícones |
| Você fica sem saber no que o agente clicou | Um cursor verde visível marca cada clique, tecla e rolagem; aperte Esc duas vezes em qualquer lugar para parar |
| A nuvem de um único fornecedor, um único modelo, só no macOS ou bloqueado por região | Traga as suas próprias chaves (z.ai, OpenCode Go, Command Code, TypeSafe), rode local com Ollama ou use uma chave Jevski |
| Binário fechado com permissões de administrador no sistema inteiro | Extensão Chrome MV3 com licença MIT, zero dependências e nenhum acesso fora do seu navegador |

## ⚡ Recursos

- **Modo automático:** você dá um objetivo e o Jevski repete o ciclo de ler, decidir, agir e conferir até concluir a tarefa, confirmando que a página mudou antes de avisar que terminou.
- **Modo Guia (Dry-Run):** destaca o próximo elemento em verde sem clicar, para você manter o controle em abas delicadas.
- **Botão de parada Esc x2:** aperte Esc duas vezes na página ou no painel lateral e tudo para na hora.
- **Fluxos salvos com 1 clique:** salve qualquer execução concluída como um chip de atalho e rode de novo pelo nome ou pela voz.
- **Pausa em logins e captchas:** espera você entrar na conta ou passar na verificação e depois continua. Nunca tenta burlar captcha.
- **Extração de dados:** puxa nomes, preços e links de listas (inclusive páginas com carregamento tardio) e exporta JSON limpo.
- **18 habilidades embutidas:** conhecimento de sites para Excalidraw, Google Search, Docs, Sheets, Maps, YouTube, Amazon, Booking, WordPress e ÖBB, além de desenho, formulários, pesquisa e comparação de preços.
- **27 ferramentas MCP:** comande o Chrome logado a partir do Claude Desktop, Claude Code, Cursor, Windsurf, VS Code ou Codex (`npx -y jevski-mcp`).
- **JavaScript puro:** sem etapa de build, sem bundler, sem telemetria.

## 📦 Instalação

**Pela Chrome Web Store (recomendado):**
[Instale o Jevski pela Chrome Web Store](https://chromewebstore.google.com/detail/jevski/hddikpbagbnnfkkhhiebejbkfoocgpej)

**De um ZIP (instalação manual / desenvolvedor):**

1. Baixe o `jevski-<version>.zip` em [Releases](https://github.com/zaharenok/jevski/releases/latest) e descompacte.
2. Abra `chrome://extensions` e ative o **modo do desenvolvedor**.
3. Clique em **Load unpacked** e selecione a pasta que contém o `manifest.json`.
4. Abra o painel lateral do Jevski. O guia de primeiro uso mostra como conectar a sua própria chave, Ollama, uma chave Jevski ou um cliente MCP.

**Do código-fonte:**

```sh
git clone https://github.com/zaharenok/jevski.git
cd jevski
```

Depois **Load unpacked** → selecione a pasta `jevski/`.

A ponte MCP opcional precisa de Node.js 18 ou mais novo: `npx -y jevski-mcp`.

## ⏱ Veja em ação

<img src="demo.gif" alt="o Jevski coletando todos os títulos de artigos de um arquivo de notícias: o painel lateral mostra a tarefa enquanto o cursor verde percorre a página" width="720">

<img src="how-it-works.svg" alt="O ciclo do Jevski: ler a página, decidir a próxima ação, agir com o cursor verde, conferir o que mudou" width="880">

| Etapa | O que acontece |
|---|---|
| **01 Ler** | O Jevski encontra os links, campos e botões da página. |
| **02 Decidir** | Ele escolhe a próxima ação com base no seu objetivo. |
| **03 Agir** | O cursor verde mostra onde o Jevski clica ou digita. |
| **04 Conferir** | Ele confere o que mudou e para quando a tarefa termina. |

As decisões vêm de um modelo pequeno e rápido que responde perguntas estruturadas (clicar, digitar, selecionar, rolar, concluído ou bloqueado) sobre os elementos reais da página. As respostas em texto livre vêm de um modelo de chat. Sem screenshots, sem adivinhação de pixels.

## 🔌 Ponte MCP

Dê ao seu cliente de IA um navegador que dá para usar de verdade. A ponte roda local com **zero dependências de execução**.

```sh
npx -y jevski-mcp
```

```json
{
  "mcpServers": {
    "jevski": { "command": "npx", "args": ["-y", "jevski-mcp", "--stdio"] }
  }
}
```

Funciona com Claude Desktop, Cursor, Windsurf, VS Code e qualquer cliente MCP; a configuração está em [MCP_CONFIG.md](MCP_CONFIG.md).
Dois modos, um arquivo só: `npx -y jevski-mcp` sobe o servidor HTTP na porta 8766; `--stdio` fala MCP por stdin/stdout e reserva a porta para você.

### Ferramentas MCP (26)

| Ferramenta | Descrição |
|------|-------------|
| `jev_list_tabs` | Lista todas as abas abertas do Chrome |
| `jev_open_tab` | Abre uma URL em nova aba |
| `jev_switch_tab` | Muda o foco para uma aba pelo ID |
| `jev_close_tab` | Fecha uma aba pelo ID |
| `jev_unlock_tab` | Libera um bloqueio de aba que ficou preso |
| `jev_get_snapshot` | Tira um snapshot do DOM: elementos interativos com índices, papéis, rótulos e `href`/`src` |
| `jev_execute` | Executa uma ação numa aba: `click`, `fill`, `select` (precisam de um nó do snapshot) ou `scroll` sem nó; também `gesture`, `drag`, `slider`, `keys` |
| `jev_chat` | Manda um objetivo para o agente de IA do Jevski (`auto: true` para o loop autônomo, `async: true` para receber `{ jobId }` na hora) |
| `jev_job` | Consulta o status/resultado de uma execução assíncrona do `jev_chat` (`running`, `awaiting_auth`, `done`) |
| `jev_wait` | Espera a página ficar pronta (`load`, `selector` ou `text`) |
| `jev_find` | Acha elementos ou texto que batem com um trecho (devolve os `href` sem clicar) |
| `jev_status` | Autodiagnóstico da extensão (versão, chaves/provedor ativos, bloqueio de aba, sessão em andamento) |
| `jev_scrape` | Extrai dados estruturados por tarefa ou seletores CSS (ex.: coletar todos os comentários de um vídeo do YouTube); carrega conteúdo tardio rolando a página |
| `jev_automate` | Roda uma sequência de automação em vários passos (`open`, `snapshot`, `click`, `fill`, `select`, `scroll`, `chat`, `close`) |
| `jev_get_page_text` | Pega o texto visível da página atual (até 6000 caracteres) |
| `jev_get_elements` | Devolve a lista estruturada de elementos interativos com rótulos, papéis e contexto |
| `jev_find_element` | Acha o elemento que melhor corresponde a uma intenção em linguagem natural |
| `jev_type_text` | Digita texto num elemento específico pelo ID do nó |
| `jev_click` | Clica num elemento pelo ID do nó |
| `jev_evaluate` | Executa JavaScript na página e devolve o resultado |
| `jev_wait_for` | Espera aparecer um elemento que bata com um seletor CSS (legado; prefira `jev_wait`) |
| `jev_multi_step` | Executa ações em sequência numa mesma aba (`click`, `type`, `wait`, `scroll`, `open`, `evaluate`) |
| `jev_list_sessions` | Lista as sessões de automação salvas |
| `jev_replay_session` | Reexecuta uma sessão salva na aba atual |
| `jev_delete_session` | Apaga uma sessão salva |
| `jev_segment_resolve` | Diz qual elemento bate com o objetivo por probabilidade de segmentos de texto |

### Arquitetura

```
MCP Client (Claude / Cursor / etc.)
        │ stdio (JSON-RPC 2.0)
        ▼
   jev-mcp.js          ← Node.js, zero dependencies
        │ HTTP localhost:8766
        ▼
Chrome Extension        ← background.js, side panel, content scripts
        │ chrome.tabs / chrome.scripting
        ▼
  Active Tab DOM
```

**Dois modos, um arquivo só:**

| Modo | Comando | Quem conversa com ele |
|------|---------|-----------------------|
| Servidor HTTP | `npx -y jevski-mcp` (ou `node jev-mcp.js`) | Extensão do Chrome + clientes HTTP/SSE na `:8766` |
| MCP stdio | `npx -y jevski-mcp --stdio` (ou `node jev-mcp.js --stdio`) | Claude Desktop, Cursor etc. (stdin/stdout) |

No modo `--stdio`, o `jev-mcp.js` reserva a `:8766` sozinho, então o processo iniciado pelo cliente já se basta. Se outro `jev-mcp.js` (o daemon em segundo plano, por exemplo) já ocupa a `:8766`, o stdio encaminha as chamadas de ferramenta via `POST /api/command`.

### API HTTP

Todos os endpoints, exceto `/health`, exigem `Authorization: Bearer <chave>` ou `?key=<chave>` (chave padrão: `test-key-change-me`).

```
GET  /health               → bridge health check (no auth)
GET  /api/status           → bridge info + live extension self-diagnostics
POST /api/command          → run any jev_* tool: {"tool":"jev_list_tabs","args":{}}
POST /api/agent            → run autonomous loop: {"goal":"...","maxSteps":20}
GET  /api/sse              → SSE stream for live step updates and tool results
GET  /api/session/:id      → poll async job status/result (jev_job)
GET  /api/sessions         → list saved sessions (jev_list_sessions)
POST /api/sessions/replay  → replay a saved session: {"sessionId":"..."}
```

Exemplo:

```bash
curl -s http://localhost:8766/api/command \
  -H "Authorization: Bearer test-key-change-me" \
  -H "Content-Type: application/json" \
  -d '{"tool":"jev_list_tabs","args":{}}'
```

### Fluxo SSE

Agentes externos podem acompanhar o progresso em tempo real:

```bash
curl -N -H "Authorization: Bearer $API_KEY" http://localhost:8766/api/sse
# Events: {"type":"connected"}, {"id":N, "result":{"type":"step", ...}}, ...
```

### Variáveis de ambiente

| Variável | Padrão | Descrição |
|----------|--------|-----------|
| `JEV_PORT` | `8766` | Porta do servidor HTTP |
| `JEV_HOST` | `127.0.0.1` | Endereço de escuta do servidor HTTP. Use `0.0.0.0` para alcançar a ponte de outras máquinas da rede, mas antes defina uma `JEVSKI_API_KEY` forte. |
| `JEVSKI_API_KEY` | `test-key-change-me` | Chave(s) de API dos endpoints HTTP. Aceita várias chaves separadas por vírgula para rodízio. Vai no header `Authorization: Bearer <chave>` ou no parâmetro `?key=<chave>`. `/health` fica de fora. |

### Solução de problemas

**"✗ Failed to fetch" / `CONNECT ✗` ao lado de `http://localhost:8766` no painel lateral:** não há nada escutando na porta 8766. Suba a ponte com `npx -y jevski-mcp` (ou `./mcp.sh` num checkout do código; no macOS, `npx -y jevski-mcp@latest --install-daemon` instala de vez) e aperte CONNECT de novo no painel. Confira com `curl http://localhost:8766/health`.

**A ponte roda, mas o "Failed to fetch" continua:** a porta precisa bater. A extensão chama `http://localhost:8766` (`MCP_URL` fixo no `background.js`) e a ponte pega a porta do `JEV_PORT`. A chave também precisa bater: `MCP_KEY` no `background.js` é igual à `JEVSKI_API_KEY` (as duas valem `test-key-change-me` por padrão).

## 🔑 Use o modelo que quiser

O Jevski é open source até o fim. Traga as suas próprias chaves ou deixe o Jevski Cloud carregá-las.

| | Traga as suas próprias chaves | Jevski Cloud |
|---|---|---|
| O que você precisa | Uma chave z.ai + uma TypeSafe, **ou** uma chave Command Code única | Uma chave Jevski |
| Para onde vão as requisições | Direto do seu navegador para o provedor | Via `relay.jevski.com`: as chaves dos provedores nunca entram na extensão |
| O que você paga | Ao provedor, nos preços dele | Uma assinatura do Jevski |
| A extensão | Este repositório, MIT | A mesma extensão, o mesmo repositório |

Com as suas chaves, o núcleo vem completo: nada fica de fora. O Jevski Cloud é o caminho fácil para quem não quer gerenciar chaves de provedor, e é assim que o projeto se paga. O Jevski Cloud está em acesso antecipado:
[entre na lista de espera](https://jevski.com/early-access/).

## 🧩 Habilidades

Habilidades são arquivos JSON pequenos e declarativos que dizem ao Jevski o que um site ou tarefa precisa. Sem scripts, sem downloads: o catálogo vem na extensão, e só as habilidades embutidas chegam ao modelo.

| Tipo | Habilidades |
|---|---|
| **Essenciais** | `mouse-control` · `keyboard` · `drag-drop` |
| **Tarefas** | `drawing` · `form-filling` · `data-extraction` · `research` · `price-comparison` |
| **Sites** | `amazon` · `booking` · `excalidraw` · `google-docs` · `google-maps` · `google-search` · `google-sheets` · `oebb` · `wordpress` · `youtube` |

Cada habilidade de site vive em [`skills/sites/<id>/`](../skills/sites) ao lado de um `SKILL.md` legível. Abra o painel SKILLS no painel lateral para ver quais habilidades estão ativas na página atual, fixá-las ou desligá-las.

## 🛡 Segurança e privacidade

**O controle fica com você**

- **Pare a qualquer momento:** o botão ■ STOP encerra a execução, e o loop também para sozinho: quando a tarefa termina ou trava, depois de três passos sem mudança na página, numa oscilação de estado, numa ação idêntica repetida ou no limite de passos.
- **Páginas restritas:** `chrome://`, Chrome Web Store e outros endereços internos nunca são tocados.
- **Logins e captchas são seus:** o Jevski pausa diante de telas de login e captchas e segue quando você já passou.
- **Cada passo fica visível:** o cursor verde mostra onde ele age; o painel imprime cada ação.

**O que sai do seu navegador**

| O quê | Para onde | Quando |
|---|---|---|
| URL da página, título, texto visível, tag/papel/rótulo dos elementos interativos (links incluem a URL) e a sua tarefa | O provedor que você escolheu: z.ai, Command Code, TypeSafe, ou `relay.jevski.com` | A cada passo de decisão |

Essa é a lista inteira. Sem screenshots, sem cookies, sem histórico de navegação: a extensão não pede essas permissões (`sidePanel`, `activeTab`, `storage`, `scripting`, `tabs`, `tabGroups`, `alarms`). A lista de abas abertas serve para o gerenciador de abas do painel e para a ponte MCP local. Não há telemetria nem analytics; chaves e logs de sessão ficam no `chrome.storage.local` da sua máquina. Os módulos de habilidades não fazem requisições de rede, e só as habilidades embutidas são enviadas ao modelo.

**O MCP fica local:** a ponte escuta em `127.0.0.1:8766` (mude com `JEV_HOST`), não manda cabeçalhos CORS, então páginas web não conseguem chamá-la, e todo endpoint menos `/health` exige uma chave bearer. A chave padrão é `test-key-change-me`; defina a sua com `JEVSKI_API_KEY`.

Achou um problema de segurança? Use os relatórios privados de vulnerabilidade do GitHub (**Security → Report a vulnerability**) em vez de uma issue pública.

## 📊 Comparação do Jevski

| | Jevski | OpenAI Skydive |
|---|---|---|
| Open source | **Sim: MIT, este repositório** | Não |
| Modelos | z.ai, Command Code, TypeSafe ou Jevski Cloud | Só OpenAI |
| Onde roda | Uma extensão do Chrome, em qualquer sistema desktop que rode Chrome | App macOS |
| Preço | Grátis com as suas chaves; assinatura Jevski Cloud opcional | ChatGPT Pro, a partir de US$ 100 por mês |

O Jevski é um projeto independente, sem vínculo ou endosso da OpenAI. Dados de outros produtos referentes a dezembro de 2026.

## ❓ Perguntas frequentes

**Qual é a diferença para o OpenAI Skydive?**
O Jevski se concentra nas abas do Chrome. Você digita a tarefa no painel lateral e ele lê os links, botões e campos da página. Dá para conectar um cliente MCP também. O Jevski é open source sob licença MIT.

**Extensão do Chrome ou servidor MCP?**
Os dois, e eles dividem o mesmo cérebro. A extensão MV3 faz o trabalho no navegador pelo painel lateral. O `jev-mcp.js` é uma ponte Node sem dependências que expõe 26 ferramentas MCP para Claude Desktop, Cursor, Windsurf ou qualquer cliente MCP. A ponte stdio sobe o servidor HTTP na porta 8766 para você.

**Preciso das minhas próprias chaves de API?**
Não. Traga chaves de z.ai, Command Code ou TypeSafe, ou use uma única chave do Jevski Cloud: as requisições passam pelo relay.jevski.com e as chaves reais dos provedores nunca entram na extensão.

**Como ele lida com logins e captchas?**
Ele pausa. Quando o loop automático bate numa tela de login ou num captcha, espera você terminar. Depois que você passa, ele tira um snapshot novo e continua. Ele não resolve captcha sozinho.

**Uma execução automática pode rodar para sempre?**
Não. Ela para ao concluir ou travar, e o loop tem proteções: três passos seguidos sem mudança na página, oscilação entre dois estados ou URLs puras, ações idênticas repetidas, limite de passos, páginas restritas e o botão de parada. Cada passo sai no log.

**Quais sites ele controla?**
Qualquer página que você consiga usar no Chrome, com proteções para os endereços `chrome://` restritos e para a Web Store. O Jevski lê elementos por IDs e rótulos estáveis em vez de seletores fixos, e os playbooks embutidos deixam os fluxos comuns determinísticos e sem chamada de modelo.

**É grátis?**
A extensão e a ponte são open source com licença MIT. O modo direto funciona com as suas próprias chaves de API. A chave hospedada do Jevski Cloud é a opção paga.

## 🤝 Contribuir

- ⭐ **Deixe uma estrela no repositório** se o Jevski te poupou uma centena de cliques: ajuda mais gente a encontrar o projeto
- 💬 **Participe da conversa** no [GitHub Discussions](https://github.com/zaharenok/jevski/discussions) para ideias, dúvidas e para mostrar o que você fez
- 🐛 [Abra uma issue](https://github.com/zaharenok/jevski/issues) com os passos para reproduzir e a sua versão do Chrome
- 🔀 **PRs são bem-vindos:** JavaScript puro, sem etapa de build. Rode os testes antes:

```sh
node --test testing/*.test.js
```

Convenções do repositório para pessoas e agentes de código ficam em [AGENTS.md](../AGENTS.md); a habilidade portátil "deixar o modelo Jev decidir cada passo do navegador" está em [docs/agents/jev-decide.md](agents/jev-decide.md).

## 📄 Licença

[MIT](../LICENSE) © 2026 zaharenok

O Jevski Cloud é um serviço hospedado e não faz parte deste repositório.
