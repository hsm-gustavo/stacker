# PLAN.md — Plano de Implementação do Stacker (MVP)

## 1. Diagnóstico e Estado Atual do Monorepo

Inspeção consolidada de `client/`, `server/` e `Makefile`:

- **[`SPEC.md`](./SPEC.md):** Define o MVP do **Stacker** (block-stacker competitivo a 60 Hz com modos Solo *Sprint 40L* / *Zen* e Multiplayer *1v1* em salas privadas), monorepo `client/` + `server/`, renderização de jogo exclusiva em `<canvas>` WebGL (**PixiJS**) e engine determinística em TypeScript puro (`client/src/engine/`).
- **[`Makefile`](./Makefile):** Configurado e funcional com `make dev`, `make build`, `make run`, `make test` (`go test -race` + Vitest), `make check`, `make detect` e `make clean`.
- **[`server/`](./server/):** Fase 1 e **Fase 3 (Etapa 1)** concluídas. Servidor HTTP + WebSocket Go (`cmd/stacker/main.go`, `internal/httpserver/`, `internal/rooms/`, `internal/protocol/`, `internal/web/embed.go`) com `github.com/coder/websocket`, `Hub` de salas concorrente, ator `Room` em goroutine dedicada via channels (2 jogadores, limpeza automática de `30s`, ciclo `waiting → countdown → playing → finished` + *Rematch*), endpoints `POST /api/rooms` e `GET /api/rooms/{roomId}`, `GET /ws` com *keepalive* e testes `go test -race ./...`.
- **[`client/`](./client/):** Fases 1, 2 e **Fase 3 (Etapa 2)** concluídas. Vite 8 com proxy `/api` e `/ws` para `:8080`, React 19, TypeScript 6, Tailwind CSS v4, Biome 2.4.5, TanStack Router, **Core Engine 100% TypeScript pura** (`client/src/engine/`), **renderização WebGL PixiJS v8** (`BoardView` + `StackerPixiStage` em `client/src/game/pixi-stage.ts`), modos **Sprint 40L** / **Zen** jogáveis em `/play`, camada de rede tipada (`client/src/net/protocol.ts`, `board-codec.ts`, `ws-client.ts` com 31 testes Vitest) e **Lobby 1v1 ao vivo** em `/room/$roomId` (tratamento de sala inexistente/lotada, `join_room`, `set_nickname`, `player_ready`, placar e *Rematch*).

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
> 1. `client/src/engine/*` é **100% TypeScript puro**, zero imports de React, DOM (`window`/`document`), WebSocket ou PixiJS.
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

## 4. Fase 3 — Multiplayer 1v1 em Salas Privadas (Em Andamento)

A execução da Fase 3 está dividida em **3 etapas sequenciais e verificáveis**, preservando o isolamento puro de `client/src/engine/` e renderizando ambos os tabuleiros dentro do `<canvas>` WebGL.

---

### Etapa 1 — Servidor Go: Hub de Salas, Goroutines/Channels e WebSocket (`server/`) ✅

#### Tarefa 3.1.1 — Dependência WebSocket & Protocolo JSON Tipado (`server/go.mod` & `server/internal/protocol/`) ✅
- [x] Adicionar `github.com/coder/websocket` ao `server/go.mod`.
- [x] Criar `server/internal/protocol/messages.go` (+ `messages_test.go`) com envelopes JSON compactos e *structs* estritamente tipados (`{ "type": "...", "payload": ... }`).

#### Tarefa 3.1.2 — Ator `Room` por Goroutine + `Hub` Concorrente (`server/internal/rooms/`) ✅
- [x] Implementar `server/internal/rooms/room.go` (goroutine dedicada via channels, 2 jogadores, limpeza automática de `30s`, ciclo `waiting → countdown → playing → finished` + *Rematch*).
- [x] Implementar `server/internal/rooms/hub.go`.

#### Tarefa 3.1.3 — Endpoints HTTP de Salas & Handler WebSocket (`server/internal/httpserver/`) ✅
- [x] Rotas `POST /api/rooms` e `GET /api/rooms/{roomId}` em `server/internal/httpserver/server.go`.
- [x] Handler WebSocket `GET /ws` em `server/internal/httpserver/ws.go` + suíte `go test -race ./...` (`room_test.go`, `ws_test.go`, `server_test.go`).

---

### Etapa 2 — Cliente WebSocket Tipado & Lobby 1v1 em `/room/$roomId` (`client/`) ✅

#### Tarefa 3.2.1 — Contratos de Rede & Codec Compacto de Tabuleiro (`client/src/net/`) ✅
- [x] Criar `client/src/net/protocol.ts`: uniões discriminadas TypeScript espelhando 1:1 todas as mensagens `ClientMessage` e `ServerMessage` do servidor Go, além dos helpers REST `createRoomApi` e `fetchRoomInfoApi`.
- [x] Criar `client/src/net/board-codec.ts` (+ testes unitários `board-codec.test.ts` no Vitest):
  - Serialização `Uint8Array(400)` (`10x40`) ↔ Base64 (`536` chars) com validação estrita de tamanho (`400` células) e valores (`0..8`), reconstruindo `EngineSnapshot` pronto para o `BoardView` do PixiJS.
- [x] Criar `client/src/net/ws-client.ts`:
  - Cliente WebSocket `RoomWsClient` resolvendo `ws://` / `wss://` sobre `window.location.host` (`/ws`), fila de mensagens durante `CONNECTING`, status reativo e `dispose()` seguro sob `React.StrictMode`.

#### Tarefa 3.2.2 — Criação/Verificação de Sala & Lobby 1v1 Completo (`client/src/routes/index.tsx` & `room.$roomId.tsx`) ✅
- [x] Atualizar `client/src/routes/index.tsx` chamando `POST /api/rooms` ao criar nova sala 1v1 e validando códigos na entrada manual.
- [x] Atualizar `client/src/routes/room.$roomId.tsx` cobrindo sala inexistente (`"Criar sala $roomId"` ou `"Voltar ao menu"` conforme `SPEC.md` Seção 4), sala lotada (`room_full`), lobby conectado em tempo real (`join_room`, `set_nickname`, `player_ready`, cópia de convite) e pós-partida (`match_end` com tabela `tabular-nums` e fluxo de *Rematch*).
- [x] Validado com `make check` (Biome + `tsc --noEmit`), `make test` (`go test -race` + 31 testes Vitest) e `make detect` (`impeccable detect client/src`).

---

### Etapa 3 — Arena PixiJS Dupla (Tabuleiro do Oponente) & Sistema de Garbage (`client/`)

#### Tarefa 3.3.1 — Modo `"versus"` na Engine Pura & Alinhamento de Countdown (`client/src/engine/`)
- [ ] Estender `GameMode` (`SoloMode | "versus"`) em `client/src/engine/types.ts` e `client/src/engine/game-engine.ts` mantendo **100% TypeScript puro**:
  - No modo `"versus"`, a partida não encerra aos `40` clears (opera até `topOut`, como o Zen, mas contabilizando métricas competitivas de ataque/defesa).
  - Suportar `countdownTicks` configurável no `reset()` / construtor de `GameEngine` para alinhar a contagem regressiva local ao timestamp `match_start.startAt` recebido do servidor (`Math.round(Math.max(0, startAt - Date.now()) / ENGINE_TICK_MS)`).
- [ ] Adicionar testes unitários em `client/src/engine/game-engine.test.ts` validando determinismo idêntico de duas instâncias `"versus"` com a mesma `seed`, troca cruzada de `garbageSent` → `enqueueGarbage(lines, holeColumn)`, cancelamento recíproco e subida apenas em travamento sem *line clear*.

#### Tarefa 3.3.2 — Palco WebGL Duplo `DuelPixiStage` (`client/src/game/duel-pixi-stage.ts`)
- [ ] Extrair/exportar `BoardView` de `client/src/game/pixi-stage.ts` (sem duplicar código de renderização de blocos, *ghost*, *Hold*, *Next 5*, flash de *line clear*, barra vermelha lateral de *garbage* ou banners `T-SPIN`/`B2B`/`COMBO`).
- [ ] Criar `client/src/game/duel-pixi-stage.ts`:
  - Uma única instância `PIXI.Application` WebGL montando **dois `BoardView` lado a lado no mesmo `<canvas>`**:
    - **Esquerda (Jogador Local):** `BoardView` em escala principal (`1.0`) com resposta a `60 Hz` de `FixedTimestepLoop` + `KeyboardInputController` (sem tecla `R` de restart solo acidental durante duelo online).
    - **Direita (Oponente):** `BoardView` espelhando todo o `EngineSnapshot` decodificado de `opponent_state` (matriz `10x20` + *peek*, peça ativa/*ghost* na última posição conhecida, *Hold*, *Next 5*, medidor lateral de *garbage* pendente e banners de ataque/combo do adversário).
  - Cabeçalhos integrados e responsivos identificando cada tabuleiro (`Você` vs `Nickname do Oponente`) e `ResizeObserver` escalando o palco duplo proporcionalmente sem distorcer a razão de aspecto.
  - Cleanup rigoroso `app.destroy(true, { children: true })` no unmount / transição da rota.

#### Tarefa 3.3.3 — Integração Tempo Real de Rede (`board_state` + `garbage` + `top_out`) em `/room/$roomId`
- [ ] Conectar os eventos da `GameEngine` local ao `ws-client` durante `countdown` / `playing`:
  - **Sincronização eficiente de tabuleiro (`SPEC.md` Seção 5):** enviar `board_state` imediatamente ao início da partida, a cada `pieceLocked`, ao usar `hold` e com *throttle* leve (`~100ms` apenas quando a pose `x/y/rotation` da peça ativa mudar), mantendo baixíssimo consumo de banda e dando leitura fluida do oponente.
  - **Ataque e Cancelamento (`garbageSent`):** a `GameEngine` local já abate automaticamente o ataque gerado da própria fila de *garbage* pendente e emite `garbageSent({ lines, canceledLines })` com o excedente líquido; quando `lines > 0`, o cliente envia imediatamente `send_garbage({ lines })` ao servidor.
  - **Recebimento de Garbage (`receive_garbage`):** ao receber `{ lines, holeColumn }` do servidor, invoca `engine.enqueueGarbage(lines, holeColumn)` — atualizando instantaneamente a barra vermelha lateral no PixiJS, permitindo contra-ataque/cancelamento antes de travar uma peça sem limpar linha.
  - **Fim de Partida (`gameOver` / `match_end`):** ao detectar `topOut` local, envia último `board_state` + `player_top_out` imediatamente; ao receber `match_end`, congela o loop de input/simulação, exibe o banner de Vitória/Derrota + estatísticas comparativas (`Linhas`, `Ataques Enviados`, `PPS`, `Tempo`) e habilita o botão de **Revanche (*Rematch*)**.
- [ ] **Verificação Ponta a Ponta da Fase 3:**
  - `make test` (`go test -race ./...` + suíte Vitest completa)
  - `make check` (`biome check` + `tsc --noEmit`)
  - `make detect` (`impeccable detect client/src` com 0 violações)
  - `make build` validando o binário único `bin/stacker` servindo SPA + REST + WebSocket 1v1.

---

## 5. Diretrizes de Frontend com a Skill `impeccable`

1. **Hierarquia centrada no `<canvas>` (Modo `Operate` em `/play` e `/room/$roomId` during match):** O palco PixiJS domina o campo de visão; em partidas 1v1, os dois `BoardView` dentro do `<canvas>` são o foco absoluto, cercados apenas por telemetria enxuta com `font-variant-numeric: tabular-nums` para zero *jitter* horizontal.
2. **Lobby Funcional & Sem Atrito:** Zero login/cadastro; estados vazios ou de erro (sala inexistente, sala cheia, desconexão) oferecem ações diretas e autoexplicativas.
3. **Piso `craft-floor` & Detector Anti-Slop:** Zero *eyebrows/kickers* acima de títulos, zero texto em gradiente, zero cards aninhados, elevação declarada uma única vez e validação contínua via `make detect`.
