SHELL := /usr/bin/env bash

BINARY_DIR := bin
BINARY := $(BINARY_DIR)/stacker
SERVER_DIR := server
CLIENT_DIR := client
EMBED_DIST := $(SERVER_DIR)/internal/web/dist
PORT ?= 8080
IMPECCABLE_BIN := $(wildcard $(HOME)/.gemini/config/skills/impeccable/scripts/impeccable)

.PHONY: help dev build run test check detect clean

help: ## Exibe os alvos disponíveis
	@awk 'BEGIN {FS = ":.*##"} /^[a-zA-Z0-9_-]+:.*?##/ { printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

dev: ## Roda o servidor Go (:8080) e o Vite (:3000) em paralelo
	@trap 'kill 0' INT TERM EXIT; \
	(cd $(SERVER_DIR) && PORT=$(PORT) go run ./cmd/stacker) & \
	(pnpm --dir $(CLIENT_DIR) dev) & \
	wait

build: ## Compila o frontend (pnpm build), embute dist/ no Go e gera bin/stacker
	pnpm --dir $(CLIENT_DIR) build
	mkdir -p $(EMBED_DIST)
	find $(EMBED_DIST) -mindepth 1 ! -name '.keep' -exec rm -rf {} +
	cp -R $(CLIENT_DIR)/dist/. $(EMBED_DIST)/
	mkdir -p $(BINARY_DIR)
	cd $(SERVER_DIR) && go build -trimpath -o ../$(BINARY) ./cmd/stacker

run: ## Executa o binário compilado (compila caso ainda não exista)
	@if [ ! -x "$(BINARY)" ]; then $(MAKE) build; fi
	PORT=$(PORT) ./$(BINARY)

test: ## Executa os testes automatizados do servidor Go (-race) e da engine TypeScript (Vitest)
	cd $(SERVER_DIR) && go test -race -v ./...
	pnpm --dir $(CLIENT_DIR) test

check: ## Executa lint/formatação (Biome) e checagem de tipos (TypeScript) no frontend
	pnpm --dir $(CLIENT_DIR) check
	pnpm --dir $(CLIENT_DIR) exec tsc --noEmit

detect: ## Executa o detector determinístico anti-slop da skill impeccable em client/src
	@if [ -n "$(IMPECCABLE_BIN)" ]; then \
		"$(IMPECCABLE_BIN)" detect $(CLIENT_DIR)/src; \
	else \
		npx impeccable detect $(CLIENT_DIR)/src; \
	fi

clean: ## Remove artefatos compilados e bundles temporários
	rm -rf $(BINARY_DIR) $(CLIENT_DIR)/dist
	find $(EMBED_DIST) -mindepth 1 ! -name '.keep' -exec rm -rf {} +
