# SPEC.md — Stacker (MVP)

## 1. Visão Geral
**Stacker** é um jogo competitivo de empilhamento de blocos (*block-stacker*) para navegador, focado em baixa latência, controles responsivos e partidas 1v1 em tempo real.

### Escopo do MVP
1. **Single-player (Solo):** Modo *Sprint* (limpar 40 linhas no menor tempo possível) e modo *Zen/Endless* para testar a física e os controles.
2. **Multiplayer 1v1 (Salas Privadas):** Criação de sala com link compartilhável (`/room/$roomId`), lobby simples com botão *Ready*, partida 1v1 em tempo real com envio/cancelamento de *garbage* e tela de resultado com opção de revanche (*Rematch*).
3. **Sem persistência obrigatória no MVP:** Todo o estado de salas e partidas vive em memória no servidor Go. Contas, banco de dados e matchmaking global ficam fora deste escopo.

---

## 2. Arquitetura e Stack

### Estrutura do Monorepo
```text
stacker/
├── client/          # Frontend (Vite + React + TypeScript + TanStack Router + PixiJS)
├── server/          # Backend (Go + WebSockets + embed.FS)
├── Makefile         # Automação de dev e build unificado
└── SPEC.md

```

### Frontend (`client/`)

* **Gerenciador de pacotes:** `pnpm`
* **Roteamento e UI:** React + TanStack Router (menus, lobby, HUD, configurações).
* **Renderização do Jogo:** **PixiJS** (WebGL). O tabuleiro, peças, *ghost piece* e animações devem ser renderizados exclusivamente no `<canvas>` do PixiJS, nunca via DOM/React.
* **Engine de Jogo:** Módulos TypeScript puros (`client/src/engine/`), 100% desacoplados do React e do PixiJS. A engine emite eventos (ex: `lineClear`, `gameOver`, `garbageSent`) que a UI e a camada de rede consomem.

### Backend (`server/`)

* **Linguagem:** Go.
* **WebSockets:** `github.com/coder/websocket` (ou `gorilla/websocket`).
* **Servindo o Frontend:** Em produção, o binário Go embute `client/dist` via `//go:embed` e serve os arquivos estáticos com **SPA Fallback** (rotas desconhecidas que não começam com `/api` ou `/ws` retornam `index.html`).
* **Desenvolvimento:** O Vite roda com HMR e faz proxy de `/ws` e `/api` para o servidor Go local (ex: `:8080`).

---

## 3. Regras e Mecânicas do Jogo (Core Engine)

### Tabuleiro e Peças

* **Dimensões:** Grade de **10 colunas x 40 linhas** (20 linhas visíveis + 20 linhas de buffer acima do topo).
* **Peças:** 7 formatos padrão de tetraminós (`I, O, T, S, Z, J, L`), sem uso de nomenclatura registrada.
* **Gerador (7-Bag Determinístico):** Embaralhamento em lotes de 7 peças usando um PRNG determinístico com *seed* (ex: `Mulberry32`). Em partidas 1v1, o servidor gera e envia a mesma `seed` para ambos os jogadores.
* **Recursos essenciais:**
* **Next Queue:** Exibe as próximas 5 peças.
* **Hold Piece:** Permite guardar 1 peça (uso limitado a 1 vez por queda).
* **Ghost Piece:** Projeção visual de onde a peça cairá com *Hard Drop*.
* **Rotação com Wall Kicks:** Sistema de rotação padrão (rotação horária, anti-horária e 180°) com tabela de *wall kicks*.



### Loop, Física e Handling

* **Fixed Timestep:** A lógica da engine roda em ticks fixos de **60 Hz** (16.666ms por tick), desacoplada do `requestAnimationFrame` (que apenas renderiza o estado atual).
* **Lock Delay:** 500ms após a peça tocar o chão antes de travar, com reset do timer ao mover/rotacionar (limite de 15 resets por peça para evitar *stalling* infinito).
* **Handling configurável (salvo em `localStorage`):**
* **DAS** (*Delayed Auto Shift*): atraso inicial ao segurar esquerda/direita (padrão: `133ms`).
* **ARR** (*Auto Repeat Rate*): velocidade de repetição após o DAS (padrão: `10ms`; `0ms` = movimento instantâneo até a parede).
* **SDF** (*Soft Drop Factor*): multiplicador de queda suave (padrão: `20x` ou infinito).



### Sistema de Ataque 1v1 (Garbage)

* **Geração de linhas de lixo (*garbage*):**
* Single: 0 | Double: 1 | Triple: 2 | Quad: 4.
* Spin (T-Spin): Mini = 0, Single = 2, Double = 4, Triple = 6.
* Back-to-Back (Quad ou Spin consecutivo): +1.
* Combo: bônus progressivo a partir do 2º combo consecutivo.


* **Cancelamento:** Linhas de *garbage* recebidas entram em uma fila de espera (indicada por uma barra lateral no tabuleiro) antes de subir. Se o jogador limpar linhas enquanto houver *garbage* na fila, o ataque cancela o lixo pendente antes de enviar o excedente ao oponente.
* **Subida do Garbage:** O lixo pendente só sobe quando o jogador trava uma peça sem limpar nenhuma linha. Cada bloco de lixo gerado em um mesmo ataque compartilha a mesma coluna de buraco (determinada pela *seed*).

---

## 4. Rotas do Frontend (TanStack Router)

* `/` — Menu principal (Jogar Solo: Sprint 40L / Zen, Criar Sala 1v1, Configurações).
* `/play` — Modo solo (`?mode=sprint|zen`).
* `/room/$roomId` — Lobby e partida 1v1. Se a sala não existir, oferece opção de criar ou voltar ao menu.
* `/settings` — Remapeamento de teclas e sliders de DAS / ARR / SDF.

---

## 5. Arquitetura Multiplayer (WebSocket)

### Gerenciamento de Salas (Go)

* Cada sala (`Room`) roda seu próprio loop de eventos em uma goroutine dedicada, recebendo mensagens via *channels* para evitar *race conditions*.
* Capacidade do MVP: até 2 jogadores ativos por sala (espectadores são opcionais/pós-MVP).
* Limpeza automática: salas vazias são destruídas após um timeout curto (ex: 30s).

### Protocolo de Rede (MVP)

* **Formato:** Mensagens JSON compactas no MVP (com estrutura tipada pronta para migrar para MessagePack/Protobuf no futuro).
* **Sincronização do tabuleiro do oponente:** Para o MVP, o cliente envia snapshots compactos do tabuleiro (ex: string/array de bytes comprimido ou RLE) apenas quando uma peça trava ou há mudança relevante, além de eventos imediatos de `attack` e `top_out`. *(Simulação puramente por stream de inputs + validação server-side fica para a Fase 2 pós-MVP).*

### Eventos Principais

* **Cliente → Servidor:**
* `join_room` (`roomId`, `nickname`)
* `player_ready` (`ready: bool`)
* `board_state` (estado compactado da matriz, peça ativa, pontuação, fila de garbage)
* `send_garbage` (`lines: int`)
* `player_top_out`


* **Servidor → Cliente:**
* `room_state` (jogadores, status de ready, estado da sala: `waiting | countdown | playing | finished`)
* `match_start` (`seed: uint32`, `startAt: timestamp`)
* `opponent_state` (repassa o `board_state` do adversário)
* `receive_garbage` (`lines: int`, `holeColumn: int`)
* `match_end` (`winnerId`, `stats`)



---

## 6. Ciclo de Vida do PixiJS

* Inicializar o `PIXI.Application` apenas nas rotas de jogo (`/play` e `/room/$roomId`) ou manter um canvas único gerenciado por um controller dedicado.
* Garantir `app.destroy(true, { children: true })` no cleanup ao desmontar o componente para evitar vazamento de contexto WebGL.

---

## 7. Makefile

O `Makefile` na raiz deve prover alvos simples:

* `make dev` — Roda o servidor Go e o Vite (`pnpm dev`) em paralelo.
* `make build` — Executa `pnpm build` em `client/`, copia/embute `dist/` no `server/` e compila o binário final do Go.
* `make run` — Executa o binário compilado.

---

## 8. Fases de Implementação Sugeridas

1. **Fase 1 (Infra & Scaffolding):** Configurar `Makefile`, servidor Go básico com healthcheck + `embed.FS` (SPA fallback), proxy no `vite.config.ts` e rotas base no TanStack Router.
2. **Fase 2 (Core Engine + Solo):** Implementar engine determinística em TS (grid, 7-bag, wall kicks, fixed timestep, DAS/ARR/SDF, lock delay) e renderização em PixiJS. Entregar modo Sprint 40L jogável.
3. **Fase 3 (Multiplayer 1v1):** Implementar hub de salas e WebSocket em Go, tela `/room/$roomId`, sincronização de estado do oponente (dois tabuleiros lado a lado no PixiJS) e sistema de envio/cancelamento de *garbage*.
4. **Fase 4 (Polimento do MVP):** Tela de configurações de controles/handling, feedback visual/sonoro básico (Web Audio API), tratamento de desconexão e build de binário único.
