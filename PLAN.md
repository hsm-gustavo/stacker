# PLAN.md — Plano de Implementação do Stacker (MVP)

## 1. Diagnóstico e Estado Atual do Monorepo

Inspeção consolidada de `client/`, `server/` e `Makefile`:

- **[`SPEC.md`](./SPEC.md):** Define o MVP do **Stacker** (block-stacker competitivo a 60 Hz com modos Solo *Sprint 40L* / *Zen* e Multiplayer *1v1* em salas privadas), monorepo `client/` + `server/`, renderização de jogo exclusiva em `<canvas>` WebGL (**PixiJS**) e engine determinística em TypeScript puro (`client/src/engine/`).
- **[`Makefile`](./Makefile):** Configurado e funcional com `make dev`, `make build`, `make run`, `make test`, `make check`, `make detect` e `make clean`.
- **[`server/`](./server/):** Fase 1 concluída. Servidor HTTP Go (`cmd/stacker/main.go`, `internal/httpserver/server.go`, `internal/web/embed.go`) com `GET /api/health`, proteção de prefixos `/api/*` (`404 JSON`) e `/ws` (`501 JSON`), entrega de estáticos via `//go:embed all:dist` e SPA fallback coberto por testes (`server_test.go`).
- **[`client/`](./client/):** Fase 1 concluída. Vite 8 com proxy `/api` e `/ws` para `:8080`, React 19, TypeScript 6, Tailwind CSS v4, Biome 2.4.5, TanStack Router configurado com `/`, `/play?mode=sprint|zen`, `/room/$roomId` e `/settings`, persistência tipada em `localStorage` (`client/src/lib/settings.ts`) e contratos base em `client/src/engine/types.ts`.
  - **O que falta para a Fase 2 em `client/`:**
    1. Dependências `pixi.js` (renderização WebGL) e `vitest` (testes unitários determinísticos da engine);
    2. Implementação completa da **Core Engine** em `client/src/engine/` (grid `10x40`, PRNG `Mulberry32`, gerador `7-Bag`, geometria das 7 peças, sistema de rotação CW/CCW/180° com tabelas de *wall kicks*, detecção de *T-Spin* / *Mini*, cálculo de *Ghost Piece*, *Hold Piece*, *Lock Delay* de `500ms` com limite de `15` resets, física de gravidade + `DAS`/`ARR`/`SDF` em *fixed timestep* de `60 Hz` e barramento de eventos tipado);
    3. Camada de renderização WebGL dedicada em `client/src/game/` (**PixiJS v8**), desenhando tabuleiro, peças, *ghost piece*, previews de *Hold* e *Next Queue (5)* e feedbacks visuais de *line clear* no `<canvas>`, com cleanup estrito `app.destroy(true, { children: true })`;
    4. Integração na rota `/play` (`Sprint 40L` e `Zen/Endless`) com captura de teclado de baixa latência, contagem regressiva inicial, telemetria em tempo real (tempo, linhas, peças, PPS), recorde pessoal (*Personal Best*) de Sprint no `localStorage` e tela/estado de fim de partida (*Sprint Complete* / *Top Out*) com reinício instantâneo (`KeyR`).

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

## 3. Fase 2 — Core Engine Determinística, PixiJS & Modo Solo (Planejamento Detalhado)

> **Princípio Arquitetural Obrigatório (`SPEC.md` Seções 2, 3 e 6):**
> 1. `client/src/engine/*` deve ser **100% TypeScript puro**, zero imports de React, DOM (`window`/`document`) ou PixiJS, permitindo execução idêntica em testes Node/Vitest, partidas Solo e futura simulação/replay 1v1.
> 2. O tabuleiro `10x20` visível, peças ativas, peças travadas, *ghost piece*, animações de *line clear* e blocos das filas *Hold* / *Next (5)* devem ser renderizados **exclusivamente no `<canvas>` WebGL do PixiJS**, nunca via grades DOM/React.

### Tarefa 2.1 — Dependências e Suíte de Testes da Engine (`client/package.json` & `Makefile`)
- [ ] Instalar `pixi.js` (v8) como dependência de runtime e `vitest` como `devDependency` em `client/`.
- [ ] Adicionar script `"test": "vitest run"` e `"test:watch": "vitest"` em `client/package.json`.
- [ ] Atualizar o alvo `make test` no `Makefile` para executar tanto `go test ./...` (`server/`) quanto `pnpm --dir client test` (`client/`).

### Tarefa 2.2 — PRNG Determinístico & Gerador 7-Bag (`client/src/engine/rng.ts`)
- [ ] Implementar PRNG determinístico `Mulberry32` operando sobre `seed: uint32` (`number >>> 0`), expondo métodos puros/serializáveis de geração de float `[0, 1)` e inteiros limitados, além de permitir clonar estado para *replays*/testes.
- [ ] Implementar classe/módulo `BagGenerator` (*7-Bag*):
  - Embaralha lotes das 7 peças (`I, O, T, S, Z, J, L`) via *Fisher-Yates* alimentado exclusivamente pelo `Mulberry32`;
  - Mantém buffer contínuo capaz de fornecer `next()` (consumo ao spawnar peça) e `peek(5)` (*Next Queue* de 5 peças sem mutar o estado futuro).
- [ ] Testes unitários (`rng.test.ts`): garantir que duas instâncias com a mesma `seed` produzem exatamente a mesma sequência em centenas de peças, e que cada janela alinhada de 7 peças contém permutações sem repetição.

### Tarefa 2.3 — Geometria das Peças, Rotação (CW / CCW / 180°) e Wall Kicks (`client/src/engine/pieces.ts` & `rotation.ts`)
- [ ] Definir matrizes/coordenadas locais das 7 peças (`I, O, T, S, Z, J, L`) nos 4 estados de rotação (`0 = spawn`, `1 = R/CW`, `2 = 180°`, `3 = L/CCW`), coordenadas iniciais de *spawn* no topo da área visível/buffer (linhas 19–21) e paleta cromática canônica de alto contraste.
- [ ] Implementar tabelas padrão de *Wall Kicks* (SRS + tabela de kicks de 180°):
  - Tabela dedicada para `J, L, S, T, Z`;
  - Tabela dedicada para `I`;
  - Comportamento neutro para `O`;
  - Suporte completo a `rotateCW` (`+1 mod 4`), `rotateCCW` (`+3 mod 4`) e `rotate180` (`+2 mod 4`), retornando a nova posição `(x, y)`, novo `RotationState` e índice do kick utilizado.
- [ ] Implementar detector de **Spin (`T-Spin` e `T-Spin Mini`)** baseado na regra dos 4 cantos diagonais ao redor do pivô da peça `T` quando o último movimento bem-sucedido antes do lock foi uma rotação (já preparando a pontuação de ataque da Fase 3 e telemetria de ação no Solo).
- [ ] Testes unitários (`rotation.test.ts`): validar kicks junto às paredes esquerda/direita, piso, kicks de `I` e `T-Spin` slots clássicos.

### Tarefa 2.4 — Matriz `10x40`, Colisão, Ghost Piece e Limpeza de Linhas (`client/src/engine/board.ts`)
- [ ] Representar o tabuleiro de **10 colunas × 40 linhas** (`0..19` buffer superior invisível + `20..39` área visível, ou coordenada `y` bem documentada do fundo ao topo) usando estrutura compacta e rápida (`Uint8Array` linear `400` células ou matriz tipada imutável por snapshot).
- [ ] Implementar operações puras do `Board`:
  - `canPlace(piece, x, y, rotation)`: verificação de limites laterais, piso e células ocupadas;
  - `computeGhostY(piece, x, y, rotation)`: projeção instantânea até o ponto mais baixo válido para renderização da *Ghost Piece* e destino do *Hard Drop*;
  - `lockPiece(piece, x, y, rotation)`: gravação dos 4 minós na matriz e verificação de *Lock Out* / *Block Out* (*Top Out*);
  - `clearFullLines()`: remoção de linhas completas, compactação gravitacional das linhas superiores e retorno da contagem/índices das linhas limpas.
- [ ] Preparar método `insertGarbageLines(lines, holeColumn)` na matriz para manter compatibilidade direta com a Fase 3 (1v1) e permitir testes isolados desde já.
- [ ] Testes unitários (`board.test.ts`): colisão em bordas, cálculo de *ghost Y*, limpeza simples/quad (4 linhas simultâneas) e condição de *Top Out* no spawn.

### Tarefa 2.5 — Física 60 Hz, Handling (`DAS`/`ARR`/`SDF`), Lock Delay, Hold e Eventos (`client/src/engine/game-engine.ts` & `attack.ts`)
- [ ] Expandir `client/src/engine/types.ts` com o snapshot de leitura para o renderer (`EngineSnapshot`: células do board, peça ativa, `ghostY`, `holdPiece`, `holdLocked`, `nextQueue[5]`, `pendingGarbage`, métricas de partida, status `countdown | playing | finished`).
- [ ] Implementar controlador de **Input & Handling** interno à engine operando por acumulador de tempo por tick (`16.666ms` a `60 Hz`):
  - **Prioridade direcional (SOCD limpo):** a última tecla horizontal pressionada (`moveLeft` vs `moveRight`) vence enquanto mantida; ao soltá-la, retoma a direção oposta se ainda estiver pressionada;
  - **DAS (`dasMs`, padrão `133ms`):** movimento imediato de 1 célula no *key press*, aguarda `dasMs` antes de iniciar auto-repeat;
  - **ARR (`arrMs`, padrão `10ms`):** desloca 1 célula a cada `arrMs`; quando `arrMs === 0`, desliza instantaneamente até colidir com a parede/pilha no mesmo tick;
  - **SDF (`sdf`, padrão `20x`):** acelera o acumulador de gravidade pelo fator `sdf`; quando `sdf === 0` ou `sdf > 40` (`∞`), desce a peça instantaneamente até `ghostY` sem travá-la imediatamente (respeitando o *Lock Delay*).
- [ ] Implementar **Gravidade, Lock Delay e Hold**:
  - **Lock Delay (`500ms`):** inicia contagem quando a peça está apoiada no chão/pilha; qualquer movimento horizontal ou rotação válida reseta o timer de `500ms`, limitado estritamente a **15 resets por peça** (`MAX_LOCK_RESETS = 15`), além de resetar a contagem de resets apenas se a peça alcançar uma nova linha `y` mais baixa (*lowest row reached*);
  - **Hard Drop:** move imediatamente para `ghostY`, trava a peça no mesmo tick e spawna a próxima;
  - **Hold Piece:** guarda a peça ativa (trocando pela guardada ou puxando do `7-Bag` no primeiro uso) e bloqueia novo `hold` até que uma peça trave (`1 vez por queda`).
- [ ] Implementar **Cálculo de Ataque/Combo/B2B (`attack.ts`)** conforme `SPEC.md` Seção 3 (Single=0, Double=1, Triple=2, Quad=4; T-Spin Mini=0, Single=2, Double=4, Triple=6; Back-to-Back `+1`; tabela progressiva de Combo), emitindo `lineClear` e `garbageSent` no barramento de eventos tipado (`EventEmitter` próprio e leve).
- [ ] Implementar modos Solo na engine:
  - **Countdown inicial** curto e determinístico (`3, 2, 1, GO` — ex: `180` ticks / `3000ms`, ou início controlável) permitindo carregar *pre-hold* / *DAS charge* durante a contagem;
  - **Sprint 40L:** cronômetro preciso baseado em ticks simulados, finalizando imediatamente ao atingir `linesCleared >= 40` com evento `gameOver({ reason: "sprintComplete", elapsedMs, linesCleared })`;
  - **Zen / Endless:** jogo contínuo sem limite de linhas (em caso de *top out* no modo Zen, opção configurável ou reinício rápido sem perder fluidez).
- [ ] Testes unitários (`game-engine.test.ts` e `attack.test.ts`): determinismo completo por stream de inputs, `ARR = 0ms` colando na parede, limite de 15 resets de *lock delay*, bloqueio de duplo *Hold*, término exato do Sprint ao limpar a 40ª linha e cálculo de B2B/Spins/Combos.

### Tarefa 2.6 — Loop de Simulação Fixed Timestep + Captura de Teclado (`client/src/game/game-loop.ts` & `input-controller.ts`)
- [ ] Criar `FixedTimestepLoop` em `client/src/game/game-loop.ts`:
  - Acumula `deltaTime` vindo do `requestAnimationFrame` com teto anti-*spiral of death* (ex: clamp de `maxDelta = 100ms` quando a aba volta de background);
  - Executa `engine.tick()` em passos fixos de `1000 / 60` (`16.6667ms`);
  - Invoca `renderer.render(engine.getSnapshot())` uma vez por frame de vídeo.
- [ ] Criar `KeyboardInputController` em `client/src/game/input-controller.ts`:
  - Mapeia `KeyboardEvent.code` usando o `KeyBindings` salvo no `localStorage`;
  - Ignora repetição nativa do sistema operacional (`if (event.repeat) return`) para que `DAS` e `ARR` sejam 100% governados pelo motor determinístico de 60 Hz;
  - Previne scroll acidental da página em `Space` e setas (`ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`) enquanto a arena estiver ativa;
  - Limpa estados de teclas pressionadas em `window.blur` / `visibilitychange` para evitar "tecla presa".

### Tarefa 2.7 — Renderizador WebGL PixiJS & Ciclo de Vida (`client/src/game/pixi-stage.ts`)
- [ ] Implementar `StackerPixiStage` usando **PixiJS v8** (`Application`, `Container`, `Graphics`, `Text`):
  - **Tudo dentro do `<canvas>` WebGL:**
    - Coluna esquerda do canvas: caixa **HOLD** renderizando os minós da peça guardada (com atenuação visual quando `holdLocked === true`);
    - Centro do canvas: matriz visível `10×20` com grade sutil de precisão, zona leve de spawn acima da linha 20 para pré-visualizar peças altas, *Ghost Piece* translúcida/contornada, peça ativa (com leve feedback visual de *lock delay* prestes a expirar) e pilha de blocos travados;
    - Coluna direita do canvas: **NEXT QUEUE** renderizando as próximas `5` peças em escala proporcional;
    - Efeito visual leve e rápido no canvas para *line clear* e indicador textual discreto de ação (`QUAD`, `T-SPIN DOUBLE`, `B2B`, `COMBO xN`) sem poluir a leitura da matriz.
  - **Performance (60+ FPS estáveis):** reutilizar objetos `Graphics`/buffers de cena por frame em vez de alocar/destruir nós da árvore Pixi a cada `requestAnimationFrame`, e suportar `devicePixelRatio` (`resolution`) com nitidez pixel-crisp.
  - **Ciclo de Vida Seguro (`SPEC.md` Seção 6):**
    - Lidar corretamente com inicialização assíncrona do Pixi v8 (`await app.init(...)`) cancelando com segurança caso o componente React desmonte antes do `init` resolver (ex: sob `React.StrictMode`);
    - Garantir chamada explícita a `app.destroy(true, { children: true })` no `cleanup` ao sair de `/play`, evitando vazamento de contexto WebGL.
  - **Arquitetura pronta para a Fase 3:** parametrizar o componente de desenho de um tabuleiro (`BoardView`) dentro do PixiJS para que, na Fase 3 (`/room/$roomId`), dois `BoardView` possam ser instanciados lado a lado no palco WebGL (Jogador Local + Oponente).

### Tarefa 2.8 — Arena Solo Jogável em `/play` + Polimento `impeccable` (`client/src/routes/play.tsx` & `client/src/lib/records.ts`)
- [ ] Substituir os placeholders estáticos de *Hold*, *Stage* e *Next* em `client/src/routes/play.tsx`:
  - Como *Hold*, *Tabuleiro 10×20* e *Next (5)* são renderizados dentro do `<canvas>` PixiJS (cumprindo estritamente o `SPEC.md`), o layout React ao redor assume o modo **`Operate`** da skill `impeccable`: HUD lateral/superior enxuto, focado apenas em telemetria numérica (`tabular-nums`), controles de modo (`Sprint 40L` / `Zen`), botão/atalho de *Restart* (`R`) e resumo discreto de atalhos ativos.
- [ ] Implementar `client/src/lib/records.ts` para persistir em `localStorage` o melhor tempo local (*Personal Best*) do **Sprint 40L**.
- [ ] Exibir telemetria reativa (atualizada em frequência controlada para não re-renderizar o React desnecessariamente a cada frame se os valores não mudaram, ou via ref/throttling limpo):
  - Cronômetro `MM:SS.mmm` (`tabular-nums`);
  - Progresso de linhas (`0 / 40` no Sprint; contador livre no Zen);
  - Peças travadas e **PPS** (*Pieces Per Second*);
  - Melhor tempo pessoal (*PB*) no Sprint 40L.
- [ ] Exibir overlay/painel claro de resultado ao concluir as 40 linhas (*Sprint Complete* com tempo final, PPS, indicação de novo *PB* e botão/atalho `R` para jogar novamente) ou ao sofrer *Top Out*.
- [ ] Aplicar diretrizes `craft-floor` e rodar `make detect` (`impeccable detect`), `make check` (`biome` + `tsc`), `make test` (`go test` + `vitest`) e `make build`.

---

## 4. Diretrizes de Frontend com a Skill `impeccable` (Aplicação na Fase 2)

Mantemos as regras da Seção de Design estabelecidas na Fase 1, com foco especial na superfície `/play` (modo **Operate**):

1. **Hierarquia centrada no `<canvas>`:** Na rota `/play`, o palco PixiJS é o instrumento principal. Nenhum card decorativo, gradiente chamativo ou badge pulsante deve competir com a visão periférica do jogador olhando para a peça ativa e a *Next Queue*.
2. **Estabilidade óptica em números em movimento:** Cronômetro em milissegundos, contador de linhas e PPS utilizam fonte monoespaçada + `font-variant-numeric: tabular-nums` para zero *layout shift* horizontal a 60 Hz.
3. **Piso `craft-floor` & Detector Anti-Slop:**
   - Zero *eyebrows/kickers* acima de cabeçalhos;
   - Sem cards aninhados ou bordas laterais únicas (`border-l-*`);
   - Contraste WCAG AA (`≥ 4.5:1`) para rótulos de telemetria e atalhos de teclado;
   - Validação obrigatória via `make detect` antes de concluir a fase.

---

## 5. Ordem de Execução Sugerida (Fase 2)

```text
2.1 Setup (pixi.js + vitest + Makefile)
 │
 ▼
2.2 PRNG Mulberry32 + 7-Bag ──► Testes unitários
 │
 ▼
2.3 Peças + SRS Wall Kicks (CW/CCW/180°) + T-Spin ──► Testes unitários
 │
 ▼
2.4 Board 10x40 + Ghost Y + Line Clear ──► Testes unitários
 │
 ▼
2.5 GameEngine 60 Hz (DAS/ARR/SDF, Lock Delay 500ms/15x, Hold, Attack/Events, Sprint/Zen) ──► Testes unitários
 │
 ▼
2.6 FixedTimestepLoop + KeyboardInputController
 │
 ▼
2.7 PixiJS Stage & BoardView (Hold + Grid 10x20 + Ghost + Next 5 + Cleanup WebGL)
 │
 ▼
2.8 Integração em /play + Recorde Local Sprint 40L + Verificação completa (check, test, detect, build)
```

---

## 6. Critérios de Aceite da Fase 2

1. **Desacoplamento total:** Nenhum arquivo dentro de `client/src/engine/` importa `react`, `pixi.js` ou acessa `window`/`document`.
2. **Determinismo comprovado:** Testes no `vitest` confirmam que a mesma `seed` + mesma sequência de comandos por tick resulta exatamente na mesma matriz, pontuação e tempo final.
3. **Física fiel ao `SPEC.md`:**
   - Tabuleiro `10×40` (`20` visíveis + `20` buffer);
   - Rotação CW, CCW e 180° com *wall kicks*;
   - *Next Queue* de 5 peças, *Hold* limitado a 1 uso por queda e *Ghost Piece* precisa;
   - *Fixed timestep* de `60 Hz`, *Lock Delay* de `500ms` com teto de `15` resets, e `DAS`/`ARR`/`SDF` lidos das configurações salvas em `localStorage` (incluindo `ARR = 0ms` instantâneo e `SDF = ∞`).
4. **Renderização 100% Canvas + Lifecycle limpo:** Tabuleiro, peças, *ghost*, *Hold* e *Next* desenhados em WebGL via PixiJS, e navegar entre `/play` ↔ `/` ↔ `/settings` repetidas vezes destrói o contexto WebGL sem erros ou *memory leaks*.
5. **Sprint 40L & Zen jogáveis do início ao fim:** Contagem regressiva, cronômetro preciso, fim de jogo ao completar 40 linhas (ou *top out*), reinício imediato via tecla `R` e aprovação em `make check`, `make test`, `make detect` e `make build`.
