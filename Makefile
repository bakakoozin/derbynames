COMPOSE ?= docker compose -f compose.yaml

.PHONY: dev dev-migrate dev-logs stop dev-down

dev:
	$(COMPOSE) up --build --detach --wait --wait-timeout 240

dev-migrate:
	$(COMPOSE) exec -T app pnpm db:push

dev-logs:
	$(COMPOSE) logs --follow

stop:
	$(COMPOSE) stop

dev-down:
	$(COMPOSE) down
