# PLAN.md — Plano de Implementação do Stacker (MVP)

## 1. Diagnóstico e Estado Atual do Monorepo

Inspeção consolidada de `SPEC.md`, `PLAN.md`, `client/`, `server/` e `Makefile`:

- **[`SPEC.md`](./SPEC.md):** Define o MVP do **Stacker** (block-stacker competitivo a 60 Hz com modos Solo *Sprint 40L* / *Zen* e Multiplayer *1v1* em salas privadas), monorepo `client/` + `server/`, renderização de jogo exclusiva em `<canvas>` WebGL (**PixiJS**), engine determinística em TypeScript puro (`client/src/engine/`) e binário único Go em produção via `//go:embed`.
- **[`Makefile`](./Makefile):** Configurado com `make dev`, `make build`, `make run`, `make test` (`go test -race` + Vitest), `make check` (Biome + `tsc --noEmit`), `make detect` (`impeccable detect`) e `make clean`.
- **[`server/`](./server/):** Fases 1 e 3 concluídas. Servidor HTTP + WebSocket Go (`cmd/stacker/main.go`, `internal/httpserver/`, `internal/rooms/`, `internal/protocol/`, `internal/web/embed.go`) com `github.com/coder/websocket`, `Hub` concorrente, goroutine dedicada por `Room` via channels (2 jogadores, TTL `30s`, ciclo `waiting → countdown → playing → finished` + *Rematch* e vitória por desconexão), `embed.FS` com SPA fallback e suíte `go test -race ./...` passando.
- **[`client/`](./client/):** Fases 1, 2 e 3 concluídas.
  - **Core Engine & Renderização:** `client/src/engine/` 100% TypeScript puro (`32` testes Vitest) + PixiJS v8 (`BoardView`, `StackerPixiStage`, `DuelPixiStage`) com cores competitivas de peças definidas em `CELL_COLORS_HEX` (`client/src/engine/pieces.ts`).
  - **Pontos mapeados para a Fase 4 (Polimento do MVP):**
    1. **Tema visual do site:** `client/src/styles.css` ainda usa uma paleta cinza-azulada básica da Fase 1 (`#0c0e12` / `#13171f`, sem token `--status-danger` declarado no `:root` embora usado em `index.tsx` e `room.$roomId.tsx`, sliders `<input type="range">` nativos sem estilização dedicada e sem favicon/identidade consolidada em `client/index.html`).
    2. **Tela `/settings`:** já possui base funcional em `client/src/routes/settings.tsx`, mas carece de resolução de conflitos/duplicatas de teclas (hoje duas ações podem receber o mesmo `KeyboardEvent.code`), inputs numéricos precisos + *presets* de handling (`DAS`/`ARR`/`SDF`), configuração de nickname padrão e controles de áudio salvos em `localStorage`.
    3. **Áudio:** ainda não há sintetizador Web Audio API para feedback sonoro de movimento, rotação, *lock*, *line clears*, *spins*, combos, *garbage* e contagem regressiva.
    4. **Desconexão/Reconexão 1v1:** `RoomWsClient` ainda não faz reconexão automática com *backoff* em quedas transitórias de rede, e a saída do oponente durante `waiting`/`finished` ou queda local durante `playing` pode receber feedback visual/estado de recuperação muito mais claro.
    5. **Build único (`go:embed`):** `make build` já compila `bin/stacker`, faltando endurecer cabeçalhos de cache (`immutable` em `/assets/*` vs `no-cache` no `index.html`), *graceful shutdown* no binário Go e validação ponta a ponta (*smoke test*) servindo `client/dist` + SPA fallback + WebSocket diretamente pelo binário compilado.

---

## 2. Fase 1 — Infraestrutura & Scaffolding (Concluída ✅)

### Tarefa 1.1 — Automação Unificada (`Makefile` & `.gitignore`)
- [x] Alvos `make dev`, `make build`, `make run`, `make test`, `make check`, `make detect` e `make clean`.
- [x] `.gitignore` configurado para artefatos do `impeccable`, `bin/` e bundle embutido `server/internal/web/dist/*`.

### Tarefa 1.2 — Servidor Go Básico + `embed.FS` com SPA Fallback (`server/`)
- [x] `server/cmd/stacker/main.go`, `server/internal/web/embed.go` e `server/internal/httpserver/server.go`.
- [x] Testes automatizados em `server/internal/httpserver/server_test.go`.

### Tarefa 1.3 — Proxy de Desenvolvimento no Vite (`client/vite.config.ts`)
- [x] Proxy reverso de `/api` e `/ws` (`ws: true`) apontando para `:8080`.

### Tarefa 1.4 — Rotas Base (TanStack Router) & Contratos Desacoplados (`client/src/`)
- [x] Contratos iniciais em `client/src/engine/types.ts` e persistência em `client/src/lib/settings.ts`.
- [x] Rotas `/`, `/play`, `/room/$roomId` e `/settings` validadas com Biome, TypeScript e `impeccable detect`.

---

## 3. Fase 2 — Core Engine Determinística, PixiJS & Modo Solo (Concluída ✅)

> **Princípio Arquitetural Obrigatório (`SPEC.md` Seções 2, 3 e 6):**
> 1. `client/src/engine/*` é **100% TypeScript puro**, zero imports de React, DOM (`window`/`document`), WebSocket, Web Audio ou PixiJS.
> 2. O tabuleiro `10x20` visível, peças ativas, peças travadas, *ghost piece*, animações de *line clear*, barras de *garbage* e blocos das filas *Hold* / *Next (5)* são renderizados **exclusivamente no `<canvas>` WebGL do PixiJS**, nunca via grades DOM/React.

### Tarefas 2.1 a 2.8 ✅
- [x] **2.1:** `pixi.js` v8, `vitest` e execução integrada via `make test`.
- [x] **2.2:** PRNG determinístico `Mulberry32` + `BagGenerator` (*7-Bag*) (`client/src/engine/rng.ts`).
- [x] **2.3:** Geometria das 7 peças, SRS + rotação 180° e detecção de `T-Spin` / `T-Spin Mini` (`pieces.ts` & `rotation.ts`).
- [x] **2.4:** Matriz `10x40` (`Uint8Array(400)`), colisão, *ghost piece*, *line clear* e inserção de *garbage* (`board.ts`).
- [x] **2.5:** Simulação `GameEngine` a `60 Hz`, `DAS`/`ARR`/`SDF`, *lock delay* (`500ms` / `15` resets), *Hold*, tabela competitiva de ataque/B2B/Combo e eventos desacoplados `lineClear`, `garbageSent`, `pieceLocked` e `gameOver` (`game-engine.ts` & `attack.ts`).
- [x] **2.6:** `FixedTimestepLoop` a `60 Hz` e `KeyboardInputController` (`game-loop.ts` & `input-controller.ts`).
- [x] **2.7:** `BoardView` reutilizável e `StackerPixiStage` em PixiJS v8 com cleanup `app.destroy(true, { children: true })` (`pixi-stage.ts`).
- [x] **2.8:** Arena Solo jogável em `/play` (*Sprint 40L* + *Zen*) e persistência de *Personal Best* (`play.tsx` & `records.ts`).

---

## 4. Fase 3 — Multiplayer 1v1 em Salas Privadas (ConcluídaConcluída ✅✅)

### Etapas 1 a 3 ✅
- [x] **Etapa 1 (`server/`):** Protocolo JSON tipado (`internal/protocol/`), `Hub` + goroutine dedicada por `Room` via channels (`internal/rooms/`), endpoints `POST /api/rooms`, `GET /api/rooms/{roomId}` e `GET /ws` com `github.com/coder/websocket` + `go test -race ./...`.
- [x] **Etapa 2 (`client/src/net/` & Lobby):** Contratos TypeScript `protocol.ts`, codec Base64 `10x40` `board-codec.ts`, `RoomWsClient` e lobby 1v1 ao vivo em `/room/$roomId` (criação de sala inexistente, sala lotada, `ready`, placar e *Rematch*).
- [x] **Etapa 3 (PixiJS Duplo & Garbage):** Modo `"versus"` na `GameEngine`, `DuelPixiStage` renderizando dois `BoardView` lado a lado em um único `<canvas>` WebGL e sincronização em tempo real de `board_state`/`opponent_state`, `send_garbage`/`receive_garbage` e `player_top_out`/`match_end`.

---

## 5. Fase 4 — Polimento do MVP (Planejada — 3 Etapas)

A execução da Fase 4 está dividida em **3 etapas sequenciais e verificáveis**, mantendo **intactas as cores atuais das peças do tabuleiro** (`CELL_COLORS_HEX` em `client/src/engine/pieces.ts`) e preservando `client/src/engine/*` 100% livre de dependências externas.

---

### Etapa 1 — Tema Visual Dark Minimalista/Competitivo & Tela `/settings` Completa (`client/`) ✅

#### Tarefa 3.3.1 — Modo `"versus"` na Engine Pura & Alinhamento de Countdown (`client/src/engine/`) ✅
- [x] Estender `GameMode` (`SoloMode | "versus"`) em `client/src/engine/types.ts` e `client/src/engine/game-engine.ts` mantendo **100% TypeScript puro**:
  - No modo `"versus"`, a partida não encerra aos `40` clears (opera até `topOut`, contabilizando métricas competitivas de ataque/defesa).
  - Suportar `countdownTicks` configurável + helper puro `computeCountdownTicksForStartAt` em `GameEngine` para alinhar a contagem regressiva local ao timestamp `match_start.startAt` recebido do servidor.
- [x] Adicionar testes unitários em `client/src/engine/game-engine.test.ts` validando determinismo idêntico de duas instâncias `"versus"` com a mesma `seed`, continuação além de 40 linhas, troca cruzada de `garbageSent` → `enqueueGarbage(lines, holeColumn)` e `topOut`.
#### Tarefa 4.1.1 — Nova Paleta & Sistema Visual Dark Minimalista/Competitivo (`client/src/styles.css`, `client/index.html` & Rotas)
- [ ] Redefinir os tokens de design em `client/src/styles.css` para um tema **grafite/obsidiana minimalista e competitivo** de alta legibilidade e baixa fadiga ocular (modo `Operate` da skill `impeccable`), **sem alterar `CELL_COLORS_HEX` das peças do jogo**:
  - Superfícies neutras profundas e nítidas (`--bg-ground`, `--bg-panel`, `--bg-elevated`, `--bg-inset`) com separação estrutural por bordas precisas de `1px` (`--border-subtle`, `--border-strong`, `--border-focus`), eliminando qualquer aspecto residual de boilerplate.
  - Hierarquia tipográfica e cromática refinada (`--fg-primary`, `--fg-secondary`, `--fg-muted`), cor de ação competitiva de alto contraste (`--accent`, `--accent-strong`, `--accent-subtle`, `--accent-ink`) e tokens semânticos completos (`--status-ok`, `--status-warn`, `--status-danger` — corrigindo o token ausente no `:root`).
  - Utilitários CSS dedicados e limpos para botões táticos, *keycaps* (`<kbd>`), inputs monoespaçados e sliders customizados (`input[type="range"]` cross-browser WebKit/Firefox).
- [ ] Atualizar `client/index.html` com `<meta name="theme-color">` alinhado ao novo `--bg-ground`, título descritivo e favicon SVG minimalista embutido.
- [ ] Harmonizar os tons neutros da moldura/cabeçalho interno dos palcos WebGL (`pixi-stage.ts` e `duel-pixi-stage.ts` — apenas fundo de painéis laterais, grade sutil e textos de cabeçalho, **mantendo 100% intactas todas as cores de `CELL_COLORS_HEX` das 7 peças e do bloco de garbage**).
- [ ] Refinar o acabamento visual de `__root.tsx` (barra superior compacta e discreta durante partidas), `index.tsx` (menu principal competitivo), `play.tsx` (HUD e telemetria Solo) e `room.$roomId.tsx` (lobby, badges de prontidão e placar 1v1), validando `0` violações no `make detect` (`impeccable`).

#### Tarefa 3.3.2 — Palco WebGL Duplo `DuelPixiStage` (`client/src/game/duel-pixi-stage.ts`) ✅
- [x] Reutilizar `BoardView` exportado de `client/src/game/pixi-stage.ts` sem duplicar código de renderização de blocos, *ghost*, *Hold*, *Next 5*, flash de *line clear*, barra vermelha lateral de *garbage* ou banners `T-SPIN`/`B2B`/`COMBO`.
- [x] Criar `client/src/game/duel-pixi-stage.ts`:
  - Uma única instância `PIXI.Application` WebGL montando **dois `BoardView` lado a lado no mesmo `<canvas>`** (Jogador Local à esquerda, Oponente à direita), com cabeçalhos WebGL (`Nickname` + `ATK · Linhas · PPS`) e escalonamento responsivo proporcional.
#### Tarefa 4.1.2 — Tela `/settings` Completa & Persistência em `localStorage` (`client/src/lib/settings.ts` & `client/src/routes/settings.tsx`)
- [ ] Evoluir `PlayerSettings` em `client/src/lib/settings.ts` (com migração retrocompatível segura da chave `stacker:settings:v1` no `localStorage`):
  - Adicionar preferências persistidas de áudio (`audio: { enabled: boolean, volume: number }`) junto a `nickname`, `handling` (`dasMs`, `arrMs`, `sdf`) e `bindings`.
  - Implementar helper puro `assignKeyBinding(bindings, action, newCode)` com **resolução automática de conflito** (se `newCode` já estiver atribuído a outra ação, realiza *swap* atômico entre as duas teclas e informa qual ação foi trocada, impedindo teclas duplicadas que colidiriam no `KeyboardInputController`).
- [ ] Aprimorar a rota `/settings` (`client/src/routes/settings.tsx`):
  - **Perfil & Áudio:** campo de Nickname padrão (usado automaticamente ao entrar em salas 1v1) + switch de Áudio Ativo e slider de Volume Mestre (`0%..100%`) salvos em `localStorage`.
  - **Calibração de Handling (`DAS`, `ARR`, `SDF`):** sliders customizados acompanhados de inputs numéricos diretos sincronizados ao milissegundo (`DAS: 16..300 ms`, `ARR: 0..80 ms`, `SDF: 5x..40x` + `∞ Instantâneo`) e *presets* rápidos de 1 clique (*Padrão* `133/10/20x`, *Rápido* `100/5/30x`, *Competitivo 0-ARR* `83/0/∞`).
  - **Remapeamento de Teclas:** captura interativa por ação com visual de *keycaps* (`<kbd>`), cancelamento via `Escape`, aviso claro quando um *swap* automático de conflito ocorrer, confirmação discreta de persistência automática e botão `"Restaurar padrões"`.
- [ ] Adicionar testes unitários `client/src/lib/settings.test.ts` cobrindo serialização, migração retrocompatível, *clamping* de limites e *swap* de conflitos de teclas.

---

### Etapa 2 — Feedback Sonoro (Web Audio API) & Tratamento de Desconexão/Reconexão no 1v1 (`client/` & `server/`)

#### Tarefa 4.2.1 — Sintetizador Procedural Web Audio API Sem Assets Externos (`client/src/audio/sound-engine.ts`)
- [ ] Criar `client/src/audio/sound-engine.ts` utilizando exclusivamente a **Web Audio API** nativa (`AudioContext`, osciladores, envelopes ADSR curtos via `GainNode` e filtros `BiquadFilterNode`, sem arquivos `.mp3`/`.wav` externos):
  - Inicialização preguiçosa (*lazy*) e `resume()` automático no primeiro input do jogador, respeitando bloqueios de *autoplay* e operando como *no-op* seguro quando `audio.enabled === false` ou em ambiente de teste/SSR.
  - Síntese sonora distinta, curta e de zero latência perceptível para:
    - Movimento lateral (`move`), rotação (`rotate`), rotação com `T-Spin` (`spin`), `hold`, *hard drop* / travamento (`lock`).
    - *Line clear* escalonado (`1..3` linhas vs `Quad` / `Back-to-Back`) + progressão harmônica de `Combo` (frequência crescente conforme o nível do combo).
    - Recebimento de *garbage* na fila (`garbageIncoming`), envio/cancelamento de ataque (`attackSend`), contagem regressiva (`3, 2, 1` e `GO!`) e desfecho (`victory` / `sprintComplete` vs `topOut`).
- [ ] Integrar o `SoundEngine` externamente às rotas `/play` e `/room/$roomId` (consumindo eventos da `GameEngine` e mensagens de partida sem acoplar áudio em `client/src/engine/*`), incluindo botão rápido de *Mute/Unmute* no cabeçalho das arenas sincronizado com `localStorage` e botão `"Testar som"` em `/settings`.

#### Tarefa 4.2.2 — Feedback Visual & Tratamento Robusto de Desconexão/Reconexão no 1v1 (`ws-client.ts`, `room.$roomId.tsx` & `server/`)
- [ ] **Feedback visual de combate:** adicionar pulso/destaque visual no medidor lateral de *garbage* do `BoardView` quando novas linhas de lixo entram na fila ou são canceladas.
- [ ] **Desconexão do Oponente em qualquer estado da sala:**
  - Durante `countdown` ou `playing`: exibir claramente no placar de encerramento o motivo `"Vitória por desconexão (W.O.)"` com o nickname do adversário que saiu, tocar som de encerramento e preparar imediatamente o lobby para receber um novo oponente caso o jogador clique em `"Voltar ao lobby"`.
  - Durante `waiting` ou `finished` (aguardando *Rematch*): detectar a saída do oponente no `room_state`, limpar estados pendentes de revanche órfãos e exibir aviso contextual no lobby (`"<Nickname> saiu da sala — compartilhe o link para aguardar outro jogador"`).
- [ ] **Queda de Conexão Local & Reconexão Automática/Manual:**
  - Aprimorar `client/src/net/ws-client.ts` com reconexão automática opcional (*exponential backoff* curto: ex. `600ms → 1.5s → 3s`, até limite configurável) para quedas inesperadas de socket (exceto fechamento intencional `dispose()` ou erros terminais `room_not_found` / `room_full`), expondo estado `"reconnecting"` e contador de tentativas.
  - Em `/room/$roomId`: se o WebSocket cair durante uma partida ativa, interromper imediatamente o loop/input local da partida interrompida (evitando jogar offline sem sincronização), exibir banner claro de reconexão com ação imediata `"Reconectar agora"` ou `"Voltar ao menu"`, e reidratar o estado real da sala ao reconectar (ou oferecer recriar a sala caso tenha expirado após os `30s` vazia).
- [ ] Adicionar testes automatizados validando o fluxo de desconexão/reconexão no cliente (`ws-client.test.ts`) e cenários de desconexão em `countdown`/`playing`/`finished` no servidor Go (`room_test.go`).

---

### Etapa 3 — Validação do `make build` & Binário Único Go com `go:embed` e SPA Fallback (`Makefile` & `server/`)

#### Tarefa 4.3.1 — Endurecimento do Servidor Estático Embutido & Graceful Shutdown (`server/`)
- [ ] Refinar `server/internal/httpserver/server.go`:
  - Definir `Cache-Control: public, max-age=31536000, immutable` para assets versionados servidos sob `/assets/` e `Cache-Control: no-cache` para `index.html` (raiz `/` e rotas de SPA fallback).
  - Garantir que métodos/rotas sob `/api/*` inexistentes sempre retornem `404 application/json` e `/ws` nunca caia no SPA fallback.
- [ ] Atualizar `server/cmd/stacker/main.go` com *graceful shutdown* (`signal.NotifyContext` para `SIGINT`/`SIGTERM` + `srv.Shutdown`) para encerramento limpo do binário em produção.
- [ ] Expandir `server/internal/httpserver/server_test.go` testando cabeçalhos de cache, assets estáticos e SPA fallback em todas as rotas do TanStack Router (`/`, `/play`, `/settings`, `/room/duel-42` e caminhos desconhecidos).

#### Tarefa 4.3.2 — Validação Completa do Pipeline `make build` e Smoke Test do Binário Único (`bin/stacker`)
- [ ] Executar ciclo completo limpo: `make clean && make check && make test && make detect && make build`.
- [ ] Realizar *smoke test* real executando exclusivamente o binário único `./bin/stacker` (sem Vite):
  - Verificar entrega de `GET /`, `GET /assets/*.js` e `GET /assets/*.css` diretamente do `embed.FS`.
  - Verificar SPA fallback HTTP `200` (`text/html`) em `GET /play?mode=sprint`, `GET /settings` e `GET /room/smoke-test`.
  - Verificar `GET /api/health`, criação/consulta de sala (`POST /api/rooms`, `GET /api/rooms/smoke-test`) e handshake/partida WebSocket 1v1 (`ws://127.0.0.1:<PORT>/ws`) servidos pelo mesmo binário autocontido.

---

## 6. Diretrizes de Frontend com a Skill `impeccable`

1. **Hierarquia centrada no `<canvas>` (Modo `Operate` em `/play`, `/room/$roomId` e `/settings`):** O palco PixiJS domina o campo de visão nas arenas e os controles em `/settings` priorizam leitura imediata e resposta tátil; toda telemetria numérica usa `font-variant-numeric: tabular-nums` (`.tabular-data`) para zero *jitter* horizontal.
2. **Identidade Dark Competitiva com Peças Intactas:** O tema visual atua sobre fundos, superfícies, tipografia, bordas, botões, sliders e HUD, mantendo **100% intacta** a paleta `CELL_COLORS_HEX` das peças no tabuleiro.
3. **Piso `craft-floor` & Detector Anti-Slop:** Zero *eyebrows/kickers* acima de títulos, zero texto em gradiente, zero cards aninhados, elevação declarada uma única vez e validação contínua via `make detect`.
