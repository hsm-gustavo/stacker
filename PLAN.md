# PLAN.md — Plano de Implementação do Stacker (MVP)

## 1. Diagnóstico e Estado Atual do Monorepo

Inspeção consolidada de `client/`, `server/` e `Makefile`:

- **[`SPEC.md`](./SPEC.md):** Define o MVP do **Stacker** (block-stacker competitivo a 60 Hz com modos Solo *Sprint 40L* / *Zen* e Multiplayer *1v1* em salas privadas), monorepo `client/` + `server/`, renderização de jogo exclusiva em `<canvas>` WebGL (**PixiJS**) e engine determinística em TypeScript puro (`client/src/engine/`).
- **[`Makefile`](./Makefile):** Configurado e funcional com `make dev`, `make build`, `make run`, `make test`, `make check`, `make detect` e `make clean`.
- **[`server/`](./server/):** Fase 1 concluída. Servidor HTTP Go (`cmd/stacker/main.go`, `internal/httpserver/server.go`, `internal/web/embed.go`) com `GET /api/health`, proteção de prefixos `/api/*` (`404 JSON`), placeholder `GET /ws` (`501 JSON`), entrega de estáticos via `//go:embed all:dist` e SPA fallback coberto por testes (`server_test.go`). `go.mod` ainda sem dependências externas (pronto para receber `github.com/coder/websocket` na Fase 3).
- **[`client/`](./client/):** Fases 1 e 2 concluídas. Vite 8 com proxy `/api` e `/ws` para `:8080`, React 19, TypeScript 6, Tailwind CSS v4, Biome 2.4.5, TanStack Router, **Core Engine 100% TypeScript pura** (`client/src/engine/` com 28 testes Vitest cobrindo `Mulberry32`, `7-Bag`, SRS/180°, `T-Spin`, `10x40`, `DAS`/`ARR`/`SDF`, *lock delay*, *attack/combo/B2B* e fila/cancelamento de *garbage*), **renderização WebGL PixiJS v8** (`BoardView` + `StackerPixiStage` em `client/src/game/pixi-stage.ts`) e modos **Sprint 40L** e **Zen / Endless** jogáveis em `/play`. As rotas `/` e `/room/$roomId` já possuem *nicknames* persistidos (`client/src/lib/settings.ts`) e casca visual de lobby pronta para conexão real na Fase 3.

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

## 4. Fase 3 — Multiplayer 1v1 em Salas Privadas (Em Planejamento)

A execução da Fase 3 está dividida em **3 etapas sequenciais e verificáveis**, preservando o isolamento puro de `client/src/engine/` e renderizando ambos os tabuleiros dentro do `<canvas>` WebGL.

---

### Etapa 1 — Servidor Go: Hub de Salas, Goroutines/Channels e WebSocket (`server/`)

#### Tarefa 3.1.1 — Dependência WebSocket & Protocolo JSON Tipado (`server/go.mod` & `server/internal/protocol/`)
- [ ] Adicionar `github.com/coder/websocket` ao `server/go.mod`.
- [ ] Criar `server/internal/protocol/messages.go` com envelopes JSON compactos e *structs* estritamente tipados (`{ "type": "...", "payload": ... }`):
  - **Client → Server (`SPEC.md` Seção 5):**
    - `join_room`: `{ roomId, nickname }`
    - `player_ready`: `{ ready }`
    - `board_state`: snapshot compacto da partida (`cells` codificado em Base64, `activePiece`, `holdPiece`, `holdLocked`, `nextQueue`, `pendingGarbage`, `lastAction` e `stats`)
    - `send_garbage`: `{ lines }` (validado no servidor: `1 <= lines <= 20`)
    - `player_top_out`: `{ stats }`
  - **Server → Client (`SPEC.md` Seção 5):**
    - `room_state`: `{ roomId, selfId, phase: "waiting" | "countdown" | "playing" | "finished", players: [{ id, slot, nickname, ready }] }`
    - `match_start`: `{ matchId, seed, startAt }` (`seed: uint32` compartilhada do `7-Bag` + `startAt` em Unix ms para contagem regressiva sincronizada de `3s`)
    - `opponent_state`: repasse imediato do `board_state` validado do adversário
    - `receive_garbage`: `{ lines, holeColumn }` (`holeColumn` `0..9` sorteado deterministicamente pelo servidor por lote de ataque, garantindo buraco alinhado nas linhas do mesmo ataque conforme `SPEC.md` Seção 3 & 5)
    - `match_end`: `{ matchId, winnerId, reason: "opponent_top_out" | "opponent_disconnect", stats }`
    - `error`: `{ code: "room_not_found" | "room_full" | "invalid_state" | "bad_payload", message }`

#### Tarefa 3.1.2 — Ator `Room` por Goroutine + `Hub` Concorrente (`server/internal/rooms/`)
- [ ] Implementar `server/internal/rooms/room.go`:
  - Cada `Room` executa seu próprio *event loop* em uma **goroutine dedicada** processando comandos via channels (`joinCh`, `leaveCh`, `msgCh`, timers internos), eliminando *race conditions* de estado de partida sem locks espalhados (`SPEC.md` Seção 5).
  - Capacidade estrita de até **2 jogadores ativos** (`slot 1` e `slot 2`); tentativas excedentes recebem `room_full`.
  - **Limpeza automática (`30s` configurável):** quando a sala fica com `0` jogadores conectados (ou recém-criada via REST aguardando o criador conectar no WS), inicia `time.Timer` de `30s`; se ninguém entrar antes de expirar, a sala remove-se do `Hub` e encerra sua goroutine.
  - **Máquina de estados da sala:**
    1. `waiting`: jogadores conectam e alternam `player_ready`. Quando `len(players) == 2` e ambos estão `ready == true`, sorteia `seed: uint32` (`crypto/rand` → `uint32`), define `startAt = now + 3000ms`, inicializa PRNG do servidor para `holeColumn` de *garbage*, transiciona para `countdown`/`playing` e transmite `room_state` + `match_start`.
    2. `countdown` / `playing`:
       - `board_state` de `P1` → transmite `opponent_state` apenas para `P2` (e vice-versa), descartando *backpressure* caso o buffer de saída do receptor esteja saturado.
       - `send_garbage(lines)` de `P1` → sorteia `holeColumn` (`0..9`) no PRNG de ataques da partida e envia `receive_garbage(lines, holeColumn)` imediatamente para `P2`.
       - `player_top_out` ou desconexão de um jogador durante partida ativa → declara o oponente sobrevivente como `winnerId`, transiciona a sala para `finished`, reseta `ready = false` dos jogadores restantes e transmite `match_end` + `room_state`.
    3. `finished` (**Fluxo de *Rematch***):
       - Jogadores permanecem na mesma sala e podem acionar `player_ready({ ready: true })` para pedir revanche (*Rematch*). Assim que ambos marcarem `ready == true` novamente, uma nova `seed` é sorteada e um novo `match_start` inicia sem precisar recriar link ou reconectar WebSocket.
- [ ] Implementar `server/internal/rooms/hub.go`:
  - Registro `RWMutex` enxuto mapeando `roomId` normalizado (`[a-z0-9-]{3,24}`) → `*Room`, expondo `CreateRoom(requestedID string)`, `GetRoom(roomID string)` e remoção segura disparada pelo próprio `Room` no encerramento.

#### Tarefa 3.1.3 — Endpoints HTTP de Salas & Handler WebSocket (`server/internal/httpserver/`)
- [ ] Adicionar rotas REST leves em `server/internal/httpserver/server.go` para suportar o requisito explícito de `SPEC.md` Seção 4 (*"Se a sala não existir, oferece opção de criar ou voltar ao menu"*):
  - `POST /api/rooms`: cria uma nova sala no `Hub` (aceitando `roomId` opcional válido ou gerando slug curto legível) e retorna `201 Created` `{ roomId, state, playerCount }`.
  - `GET /api/rooms/{roomId}`: consulta existência/ocupação da sala (`{ exists, roomId, state, playerCount, maxPlayers }`) sem efeitos colaterais.
- [ ] Implementar `server/internal/httpserver/ws.go` substituindo o placeholder `501` em `GET /ws`:
  - Faz upgrade via `websocket.Accept`, aguarda `join_room` inicial com timeout, valida existência da sala no `Hub` (retornando evento `error: room_not_found` e fechando limpo caso não exista), e inicia loops dedicados de leitura + escrita com canal de envio bufferizado e *keepalive* (`Ping`).
- [ ] **Testes automatizados Go (`go test -race ./...`):**
  - `server/internal/rooms/room_test.go`: concorrência com `-race`, limite de 2 jogadores (`room_full`), `ready` duplo → `match_start` com mesma `seed`, repasse `board_state` → `opponent_state`, determinismo/validade de `send_garbage` → `receive_garbage`, `player_top_out` → `match_end`, vitória por desconexão, *Rematch* e expiração automática da sala vazia (usando TTL curto injetável nos testes e `30s` em produção).
  - `server/internal/httpserver/ws_test.go` & atualização de `server_test.go`: integração real WebSocket ponta a ponta via `httptest.NewServer` + `POST/GET /api/rooms`.

---

### Etapa 2 — Cliente WebSocket Tipado & Lobby 1v1 em `/room/$roomId` (`client/`)

#### Tarefa 3.2.1 — Contratos de Rede & Codec Compacto de Tabuleiro (`client/src/net/`)
- [ ] Criar `client/src/net/protocol.ts`: uniões discriminadas TypeScript espelhando 1:1 todas as mensagens `ClientMessage` e `ServerMessage` do servidor Go, além dos tipos REST de `/api/rooms`.
- [ ] Criar `client/src/net/board-codec.ts` (+ testes unitários `board-codec.test.ts` no Vitest):
  - Serializar `Uint8Array(400)` (`10x40`) para string Base64 compacta (`536` chars / `400` bytes brutos) e desserializar de volta com validação estrita de tamanho (`400` células) e valores (`0..8`), reconstruindo um `EngineSnapshot` pronto para ser consumido diretamente pelo `BoardView` do PixiJS.
- [ ] Criar `client/src/net/ws-client.ts`:
  - Cliente WebSocket encapsulado resolvendo automaticamente `ws://` ou `wss://` sobre `window.location.host` (`/ws`), gerenciamento de estado de conexão (`connecting | connected | disconnected | error`), fila/envio tipado `send(msg)` e fechamento determinístico no `dispose()` / unmount da rota.

#### Tarefa 3.2.2 — Criação/Verificação de Sala & Lobby 1v1 Completo (`client/src/routes/index.tsx` & `room.$roomId.tsx`)
- [ ] Atualizar `client/src/routes/index.tsx`:
  - Ao clicar em **"Criar nova sala 1v1"**, chamar `POST /api/rooms` para registrar oficialmente a sala no `Hub` antes de navegar para `/room/$roomId` (Já o fluxo **"Entrar por código"** navega diretamente para `/room/$roomId` para inspecionar se a sala existe).
- [ ] Atualizar `client/src/routes/room.$roomId.tsx` com os 4 estados reais do ciclo de sala:
  1. **Sala Inexistente (`!exists` ou `room_not_found`):** cumpre literalmente `SPEC.md` Seção 4 exibindo tela clara no modo `Operate` com as ações **"Criar sala `$roomId`"** (`POST /api/rooms` + conexão WS imediata) ou **"Voltar ao menu"** (`/`).
  2. **Sala Lotada (`room_full`):** feedback direto informando que os 2 slots já estão ocupados, com ações para criar uma nova sala ou voltar ao menu.
  3. **Lobby `waiting` Conectado:**
     - Conecta ao `GET /ws`, envia `join_room({ roomId, nickname })` e sincroniza os slots **Jogador 1** vs **Jogador 2** em tempo real via `room_state`.
     - Permite copiar link de convite, editar `nickname` enquanto não estiver `Ready` (persistindo em `localStorage` e reenviando atualização) e alternar **"Pronto (`Ready`)"** / **"Cancelar Pronto"**.
  4. **Pós-Partida (`finished`) & *Rematch*:**
     - Exibe vencedor, motivo do término (*Top Out* ou desconexão do oponente), placar da sessão na sala, telemetria comparativa (`tabular-nums`) e botão **"Revanche (`Ready`)"** mostrando em tempo real quando o adversário já aceitou a revanche (`1/2 prontos` → `2/2` dispara novo `match_start`).
- [ ] **Conformidade `impeccable` (`Operate` + `craft-floor`):** zero *eyebrows/kickers*, zero cards dentro de cards, hierarquia limpa de ações e validação com `make detect`.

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
