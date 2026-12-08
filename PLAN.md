# PLAN.md — Plano de Implementação do Stacker (MVP)

## 1. Diagnóstico e Estado Atual do Monorepo

Inspeção consolidada de `client/`, `server/` e `Makefile`:

- **[`SPEC.md`](./SPEC.md):** Define o MVP do **Stacker** (block-stacker competitivo a 60 Hz com modos Solo *Sprint 40L* / *Zen* e Multiplayer *1v1* em salas privadas), monorepo `client/` + `server/`, renderização de jogo exclusiva em `<canvas>` WebGL (**PixiJS**) e engine determinística em TypeScript puro (`client/src/engine/`).
- **[`Makefile`](./Makefile):** Configurado e funcional com `make dev`, `make build`, `make run`, `make test`, `make check`, `make detect` e `make clean`.
- **[`server/`](./server/):** Fase 1 concluída. Servidor HTTP Go (`cmd/stacker/main.go`, `internal/httpserver/server.go`, `internal/web/embed.go`) com `GET /api/health`, proteção de prefixos `/api/*` (`404 JSON`) e `/ws` (`501 JSON`), entrega de estáticos via `//go:embed all:dist` e SPA fallback coberto por testes (`server_test.go`).
- **[`client/`](./client/):** Fases 1 e 2 concluídas. Vite 8 com proxy `/api` e `/ws` para `:8080`, React 19, TypeScript 6, Tailwind CSS v4, Biome 2.4.5, TanStack Router, **Core Engine 100% TypeScript pura** (`client/src/engine/`), **renderização WebGL PixiJS v8** (`client/src/game/`) e modos **Sprint 40L** e **Zen / Endless** totalmente jogáveis em `/play`.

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
> 1. `client/src/engine/*` é **100% TypeScript puro**, zero imports de React, DOM (`window`/`document`) ou PixiJS, permitindo execução idêntica em testes Node/Vitest, partidas Solo e futura simulação/replay 1v1.
> 2. O tabuleiro `10x20` visível, peças ativas, peças travadas, *ghost piece*, animações de *line clear* e blocos das filas *Hold* / *Next (5)* são renderizados **exclusivamente no `<canvas>` WebGL do PixiJS**, nunca via grades DOM/React.

### Tarefa 2.1 — Dependências e Suíte de Testes da Engine (`client/package.json` & `Makefile`) ✅
- [x] Instalar `pixi.js` (v8) como dependência de runtime e `vitest` como `devDependency` em `client/`.
- [x] Adicionar script `"test": "vitest run"` e `"test:watch": "vitest"` em `client/package.json`.
- [x] Atualizar o alvo `make test` no `Makefile` para executar tanto `go test ./...` (`server/`) quanto `pnpm --dir client test` (`client/`).

### Tarefa 2.2 — PRNG Determinístico & Gerador 7-Bag (`client/src/engine/rng.ts`) ✅
- [x] Implementar PRNG determinístico `Mulberry32` operando sobre `seed: uint32` (`number >>> 0`), expondo métodos puros/serializáveis de geração de float `[0, 1)` e inteiros limitados, além de permitir clonar estado para *replays*/testes.
- [x] Implementar classe/módulo `BagGenerator` (*7-Bag*) com `next()` e `peek(5)`.
- [x] Testes unitários (`rng.test.ts`).

### Tarefa 2.3 — Geometria das Peças, Rotação (CW / CCW / 180°) e Wall Kicks (`client/src/engine/pieces.ts` & `rotation.ts`) ✅
- [x] Definir matrizes/coordenadas locais das 7 peças (`I, O, T, S, Z, J, L`) nos 4 estados de rotação, coordenadas iniciais de *spawn* e paleta cromática canônica de alto contraste.
- [x] Implementar tabelas padrão de *Wall Kicks* (SRS + kicks de 180°) para `JLSTZ` e `I`.
- [x] Implementar detector de **Spin (`T-Spin` e `T-Spin Mini`)** baseado na regra dos 4 cantos diagonais.
- [x] Testes unitários (`rotation.test.ts`).

### Tarefa 2.4 — Matriz `10x40`, Colisão, Ghost Piece e Limpeza de Linhas (`client/src/engine/board.ts`) ✅
- [x] Tabuleiro de **10 colunas × 40 linhas** (`0..19` buffer superior invisível + `20..39` área visível) em `Uint8Array(400)`.
- [x] Operações puras `canPlace`, `computeGhostY`, `lockPiece`, `clearFullLines` e `insertGarbageLines`.
- [x] Testes unitários (`board.test.ts`).

### Tarefa 2.5 — Física 60 Hz, Handling (`DAS`/`ARR`/`SDF`), Lock Delay, Hold e Eventos (`client/src/engine/game-engine.ts` & `attack.ts`) ✅
- [x] Expandir `client/src/engine/types.ts` com `EngineSnapshot`, `ActivePieceSnapshot`, `ActionBanner` e `EngineStats`.
- [x] Implementar `GameEngine` a `60 Hz` com prioridade direcional limpa, `DAS` (incluindo pré-carga na contagem regressiva), `ARR` (incluindo `0ms` instantâneo até a parede) e `SDF` (incluindo descida instantânea até `ghostY`).
- [x] Implementar *Lock Delay* de `500ms` com limite estrito de `15` resets por peça (`lowestMinoY`), *Hard Drop* e *Hold Piece* (`1` uso por queda, incluindo *pre-hold* no countdown).
- [x] Implementar `attack.ts` (Single/Double/Triple/Quad, T-Spins, Back-to-Back `+1`, tabela progressiva de Combo), cancelamento/subida de *garbage* e modos **Sprint 40L** / **Zen**.
- [x] Testes unitários (`attack.test.ts` e `game-engine.test.ts`).

### Tarefa 2.6 — Loop de Simulação Fixed Timestep + Captura de Teclado (`client/src/game/game-loop.ts` & `input-controller.ts`) ✅
- [x] Implementar `FixedTimestepLoop` (`60 Hz` desacoplado de `requestAnimationFrame` com teto anti-*spiral of death*).
- [x] Implementar `KeyboardInputController` mapeando `KeyBindings`, ignorando `event.repeat` do SO, bloqueando scroll de `Space`/setas e liberando inputs em `blur`/`visibilitychange`.

### Tarefa 2.7 — Renderizador WebGL PixiJS & Ciclo de Vida (`client/src/game/pixi-stage.ts`) ✅
- [x] Implementar `BoardView` e `StackerPixiStage` em **PixiJS v8**, renderizando *Hold*, medidor lateral de *Garbage*, matriz `10×20` (+ 2 linhas de *peek*), *Ghost Piece*, peça ativa, *Next Queue (5)*, flash de *line clear*, callout de ação (`QUAD`, `T-SPIN`, `B2B`, `COMBO`) e overlay de contagem regressiva **100% no `<canvas>` WebGL**.
- [x] Garantir inicialização assíncrona compatível com `React.StrictMode` e cleanup `app.destroy(true, { children: true })` no unmount.

### Tarefa 2.8 — Arena Solo Jogável em `/play` + Polimento `impeccable` (`client/src/routes/play.tsx` & `client/src/lib/records.ts`) ✅
- [x] Integrar palco PixiJS, telemetria com `tabular-nums` (Tempo `MM:SS.mmm`, Linhas, PPS, Melhor Tempo PB), overlay de fim de partida (*40 Linhas Concluídas* / *Top Out*) e reinício instantâneo via tecla configurada (`R`).
- [x] Persistência de *Personal Best* (*PB*) do Sprint 40L em `localStorage` (`client/src/lib/records.ts`).

---

## 4. Diretrizes de Frontend com a Skill `impeccable`

1. **Hierarquia centrada no `<canvas>` (Modo `Operate` em `/play`):** O palco PixiJS domina o campo de visão; o HUD lateral usa contraste equilibrado e `font-variant-numeric: tabular-nums` para zero *jitter* horizontal a 60 Hz.
2. **Piso `craft-floor` & Detector Anti-Slop:** Zero *eyebrows/kickers*, zero cards aninhados, elevação declarada uma única vez e validação contínua com `make detect`.

---

## 5. Próximos Passos (Fase 3 — Multiplayer 1v1)

1. Implementar Hub de Salas (`Room` com goroutine dedicada + channels e timeout de limpeza de 30s) e servidor WebSocket (`github.com/coder/websocket`) em `server/`.
2. Implementar protocolo JSON tipado (`join_room`, `player_ready`, `room_state`, `match_start`, `board_state`, `opponent_state`, `send_garbage`, `receive_garbage`, `player_top_out`, `match_end`).
3. Instanciar dois `BoardView` lado a lado no PixiJS em `/room/$roomId` com envio/cancelamento em tempo real de *garbage* e fluxo de revanche (*Rematch*).
