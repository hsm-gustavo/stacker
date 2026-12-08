# PLAN.md — Fase 1: Infraestrutura, Scaffolding & Design System (`impeccable`)

## 1. Diagnóstico da Estrutura Atual

Inspeção realizada sobre o repositório antes do scaffolding da Fase 1:

- **[`SPEC.md`](./SPEC.md):** Define o MVP do **Stacker** (block-stacker competitivo 60 Hz com modos Solo *Sprint 40L* / *Zen* e Multiplayer *1v1* em salas privadas), monorepo `client/` + `server/`, renderização de jogo exclusiva em `<canvas>` WebGL (**PixiJS**) e engine determinística em TypeScript puro (`client/src/engine/`).
- **[`Makefile`](./Makefile):** Arquivo existente na raiz, porém vazio (`0 bytes`).
- **[`server/`](./server/):** Contém apenas `go.mod` (`module github.com/hsm-gustavo/stacker/server`, `go 1.26.11`), sem `main.go`, handlers HTTP/WebSocket ou estrutura de `embed.FS`.
- **[`client/`](./client/):** Starter inicial com **Vite 8**, **React 19**, **TypeScript 6**, **Tailwind CSS v4**, **Biome** e **TanStack Router** (`__root.tsx` e `index.tsx` genéricos). Ainda não possui:
  - Proxy de desenvolvimento (`/api` e `/ws`) em `vite.config.ts`;
  - Rotas previstas na especificação (`/play`, `/room/$roomId`, `/settings`);
  - Persistência tipada de *handling* (`DAS`, `ARR`, `SDF`) e *keybindings* em `localStorage`;
  - Contratos iniciais desacoplados em `client/src/engine/`.
- **[`.gitignore`](./.gitignore):** Já configurado com o bloco `# impeccable-ignore-start ... # impeccable-ignore-end` preservando os artefatos compartilhados da skill `impeccable`.

---

## 2. Escopo e Tarefas da Fase 1 (Infra & Scaffolding)

### Tarefa 1.1 — Automação Unificada (`Makefile` & `.gitignore`)
- [x] Implementar alvos obrigatórios do `SPEC.md`:
  - `make dev`: Executa o servidor Go (`:8080`) e o Vite (`:3000`, `pnpm dev`) em paralelo com `trap` de sinais (`SIGINT`/`SIGTERM`) para encerramento limpo sem processos órfãos.
  - `make build`: Executa `pnpm build` em `client/`, sincroniza `client/dist/` para `server/internal/web/dist/` e compila o binário único em `bin/stacker`.
  - `make run`: Executa o binário compilado `./bin/stacker`.
- [x] Adicionar alvos auxiliares de qualidade:
  - `make test`: Executa `go test ./...` no backend.
  - `make check`: Valida formatação/lint com Biome e checagem de tipos TypeScript (`tsc --noEmit`).
  - `make detect`: Executa o detector determinístico anti-slop da skill `impeccable` sobre `client/src`.
  - `make clean`: Remove artefatos de build (`bin/`, `client/dist/`, `server/internal/web/dist/*` preservando `.keep`).
- [x] Atualizar `.gitignore` para ignorar binários Go (`bin/`) e assets copiados no build (`server/internal/web/dist/*`, mantendo `!server/internal/web/dist/.keep`).

### Tarefa 1.2 — Servidor Go Básico + `embed.FS` com SPA Fallback (`server/`)
- [x] Estruturar pacotes idiomáticos em Go:
  - `server/cmd/stacker/main.go`: Entrypoint HTTP com configuração via variável `PORT`/`ADDR` (padrão `:8080`) e *graceful shutdown*.
  - `server/internal/web/embed.go`: Diretiva `//go:embed all:dist` com `dist/.keep` versionado para permitir `go run` e `go test` em desenvolvimento mesmo antes de um `pnpm build`.
  - `server/internal/httpserver/server.go`:
    - `GET /api/health`: Retorna JSON `200 OK` com status do serviço e timestamp UTC.
    - `/api/*` desconhecido: Retorna `404 Not Found` em JSON (nunca cai no fallback HTML da SPA).
    - `GET /ws`: Endpoint reservado da Fase 1 (`501 Not Implemented` JSON) pronto para o upgrade WebSocket (`github.com/coder/websocket`) na Fase 3.
    - **SPA Fallback Handler:** Serve arquivos estáticos existentes do `embed.FS` e redireciona internamente rotas desconhecidas de navegação (`/play`, `/room/xyz`, `/settings`) para `index.html`.
- [x] Criar testes unitários em `server/internal/httpserver/server_test.go` cobrindo healthcheck, proteção de prefixos `/api` e `/ws`, entrega de estáticos e fallback SPA.

### Tarefa 1.3 — Proxy de Desenvolvimento no Vite (`client/vite.config.ts`)
- [x] Configurar `server.port = 3000` e proxy reverso local:
  - `/api` → `http://localhost:8080`
  - `/ws` → `ws://localhost:8080` (`ws: true`)

### Tarefa 1.4 — Rotas Base (TanStack Router) & Contratos Desacoplados (`client/src/`)
- [x] `client/src/engine/types.ts`: Constantes e tipos puros da engine (`10x40`, `7-bag`, `60 Hz`, `Lock Delay 500ms / 15 resets`, eventos `lineClear`, `gameOver`, `garbageSent`), 100% livres de dependências de React ou PixiJS.
- [x] `client/src/lib/settings.ts`: Persistência tipada em `localStorage` para `DAS` (`133ms`), `ARR` (`10ms`), `SDF` (`20x` ou `∞`) e mapa de teclas padrão competitivo.
- [x] `client/src/routes/__root.tsx`: Shell enxuto com cabeçalho de navegação rápida e telemetria de conectividade com `/api/health`.
- [x] `client/src/routes/index.tsx` (`/`): Menu principal com seleção direta para **Sprint 40L**, **Zen / Endless**, criação/entrada em **Sala 1v1** e resumo do *handling* ativo.
- [x] `client/src/routes/play.tsx` (`/play?mode=sprint|zen`): Validação tipada de query string (`validateSearch`) e estrutura espacial da arena solo (painel *Hold*, métricas com `tabular-nums`, container `10:20` dedicado ao futuro `<canvas>` do PixiJS e *Next Queue* de 5 peças).
- [x] `client/src/routes/room.$roomId.tsx` (`/room/$roomId`): Lobby 1v1 inicial com código da sala, cópia de link compartilhável, edição de nickname, estado *Ready* local e slots de confronto.
- [x] `client/src/routes/settings.tsx` (`/settings`): Sliders e campos sincronizados para `DAS` / `ARR` / `SDF` + captura interativa de `KeyboardEvent.code` para remapeamento de controles.

---

## 3. Diretrizes de Frontend com a Skill `impeccable`

O desenvolvimento de todas as superfícies React/CSS do **Stacker** (menus, lobby 1v1, HUD periférico ao canvas PixiJS e tela de calibração de controles) utiliza a skill **[`impeccable`](https://github.com/pbakaus/impeccable)** para estabelecer vocabulário de direção de design, evitar padrões genéricos gerados por IA (*AI slop*) e auditar qualidade técnica e ergonômica.

> **Regra de ouro arquitetural (`SPEC.md` + `impeccable`):** O React/CSS governa o *chrome* operacional (navegação, lobby, configurações, telemetria externa), enquanto o tabuleiro `10x20`, peças, *ghost piece* e efeitos de ataque vivem exclusivamente no `<canvas>` WebGL do PixiJS. A interface DOM deve ter baixa fricção visual, contraste preciso e zero distração periférica durante partidas a 60 Hz.

### 3.1 Inicialização de Contexto Durável (`PRODUCT.md` e `DESIGN.md`)
Antes de expandir ou redesenhar a identidade visual definitiva das telas nas próximas etapas, o fluxo recomendado do `impeccable` ancora o contexto em dois documentos versionados na raiz do repositório:

1. **`/impeccable init` → gera `PRODUCT.md`:**
   - Captura a verdade durável do produto por meio de entrevista curta: perfil do jogador competitivo de *block-stacker*, contexto de uso (teclado mecânico, sessões rápidas de Sprint 40L e duelos 1v1 por link), restrições técnicas (60 Hz, PixiJS canvas, latência mínima) e princípios de produto.
2. **`/impeccable shape <superfície>` ou fluxo `new-work` → estabelece o mundo visual e surface briefs (`.impeccable/surfaces/*.md`):**
   - Usa `concept-seed` para explorar direções visuais autênticas em vez de cair em clichês (como gradientes roxo-azul, *cards* aninhados ou tipografia genérica).
3. **`/impeccable document` → gera `DESIGN.md` + `.impeccable/design.json`:**
   - Extrai e formaliza tokens reais de cor, escala tipográfica, raios de borda e superfícies a partir do código aprovado, permitindo que o detector valide desvios do sistema de design.

### 3.2 Modos de Superfície (*Surface Modes*) por Rota do Stacker
O `impeccable` calibra a ambição estética pelo modo de sucesso do usuário em cada rota:

| Rota | Modo `impeccable` | Objetivo de Design na Superfície |
|---|---|---|
| `/` | **Experience** / **Operate** | Entrada imediata em partida com 1 clique (Sprint 40L, Zen ou Criar Sala 1v1), identidade forte e leitura instantânea do estado do servidor e controles ativos. |
| `/play` | **Operate** | Precisão e contenção máxima: o `<canvas>` PixiJS domina o centro; cronômetro e contadores usam `tabular-nums` sem jitter horizontal; fundo escuro de baixo reflexo. |
| `/room/$roomId` | **Operate** | Clareza de estado de sala (`waiting`, `countdown`, `playing`, `finished`), compartilhamento rápido de URL e leitura limpa de *Ready* entre os 2 jogadores. |
| `/settings` | **Operate** | Escaneabilidade de tabela de teclas, estados claros de escuta de input (*listening*), feedback numérico exato em milissegundos (`133 ms`, `10 ms`, `20x`). |

### 3.3 Vocabulário de Comandos para Evolução Iterativa
Ao refinar componentes específicos (sempre apontando para alvos estreitos para melhores resultados):

- **Planejamento e Construção:**
  - `/impeccable shape the 1v1 room lobby` — planeja UX, estados e hierarquia antes do código.
  - `/impeccable onboard` — refina estados vazios, sala inexistente em `/room/$roomId` e primeiro acesso.
- **Direção e Refinamento Estético:**
  - `/impeccable distill /play` — remove ruído visual ao redor do palco WebGL do PixiJS.
  - `/impeccable bolder the main menu` / `/impeccable quieter the HUD` — ajusta energia visual por superfície.
  - `/impeccable typeset` & `/impeccable layout` — calibra ritmo vertical, alinhamento óptico e hierarquia de dados numéricos.
  - `/impeccable animate` — orquestra transições pontuais (ex: contagem regressiva de partida e entrada no lobby) respeitando `prefers-reduced-motion`.
  - `/impeccable polish` & `/impeccable harden` — passe final antes de entrega, cobrindo estados de erro, desconexão WebSocket, overflow de nicknames longos e navegação completa por teclado.
- **Iteração Visual no Navegador (Vite):**
  - `/impeccable live` — abre overlay interativo sobre o servidor Vite para inspecionar elementos, testar variantes em tempo real e gravar a escolha diretamente no código-fonte.
  - `/impeccable generate 3 variants of the mode selector` — compara alternativas reais no browser.
- **Avaliação e Auditoria:**
  - `/impeccable critique <alvo>` — revisão heurística de UX com pontuação e priorização.
  - `/impeccable audit <alvo>` — auditoria técnica classificada de **P0** (bloqueante) a **P3** (polimento) cobrindo acessibilidade (WCAG AA), performance, responsividade e foco de teclado.

### 3.4 Piso de Qualidade (`craft-floor`) e Detector Anti-Slop (62 Regras)
Já aplicado neste scaffolding inicial da Fase 1:
- **Zero padrões banidos pelo `craft-floor`:** Sem *eyebrows/kickers* artificiais acima de títulos, sem texto em gradiente, sem cards aninhados, sem borda lateral única (`border-l-4`) em caixas arredondadas, sem emojis substituindo ícones (uso exclusivo de SVGs vetoriais consistentes) e elevação declarada uma única vez (borda sutil, sem sombra difusa duplicada).
- **Superfícies nativas do navegador tematizadas (`styles.css`):** `::selection`, `caret-color`, `:focus-visible`, barras de rolagem e `font-variant-numeric: tabular-nums` integrados à paleta da arena.
- **Verificação automatizada via CLI / CI:**
  ```bash
  # Escaneamento estático de componentes JSX/TSX/CSS (via Makefile)
  make detect

  # Escaneamento completo da página renderizada (contraste real, line-length, padding, tipografia)
  npx impeccable detect http://localhost:3000

  # Exportação SARIF 2.1.0 para GitHub Code Scanning em PRs
  npx impeccable detect --sarif client/src/ > impeccable.sarif
  ```

### 3.5 Governança de Artefatos no Git
Conforme já preparado no `.gitignore` do projeto:
- **Devem ser commitados no repositório:** `PRODUCT.md`, `DESIGN.md`, `.impeccable/config.json`, `.impeccable/live/config.json`, `.impeccable/design.json`, `.impeccable/surfaces/*.md` e `.impeccable/critique/ignore.md`.
- **Permanecem locais/ignorados:** capturas de tela, caches de hooks, sessões temporárias do modo `live` e `.impeccable/config.local.json`.

---

## 4. Critérios de Aceite da Fase 1

1. `go test ./...` em `server/` passa validando `/api/health`, isolamento de `/api/*` e `/ws`, entrega de estáticos e SPA fallback.
2. `pnpm --dir client check` (Biome + TypeScript) e `make detect` (`impeccable detect`) executam sem erros ou alertas de slop.
3. `make build` gera `client/dist`, embute os estáticos no binário `bin/stacker` e `bin/stacker` serve todas as rotas SPA (`/`, `/play?mode=sprint`, `/room/test-room`, `/settings`) e `/api/health` em uma única porta.
4. `make dev` sobe Go (`:8080`) e Vite (`:3000`) simultaneamente com proxy funcional de `/api/health` e `/ws`.

---

## 5. Próximos Passos (Transição para a Fase 2)

1. Rodar `/impeccable init` para consolidar `PRODUCT.md` e `/impeccable shape /play` para travar o *surface brief* da arena de jogo.
2. Instalar `pixi.js` em `client/` e implementar o controller de ciclo de vida WebGL (`app.destroy(true, { children: true })` no unmount).
3. Implementar a **Core Engine** determinística em `client/src/engine/` (matriz `10x40`, PRNG `Mulberry32` + `7-Bag`, SRS + tabela de *wall kicks*, loop de *fixed timestep* a `60 Hz`, `DAS`/`ARR`/`SDF` e *Lock Delay* de `500ms` com limite de 15 resets) entregando o modo **Sprint 40L** completo.
