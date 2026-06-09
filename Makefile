DOCKER_HUB_USER ?= yourdockerhubusername
IMAGE_NAME      ?= jarvis
IMAGE_TAG       ?= latest
FULL_IMAGE      := $(DOCKER_HUB_USER)/$(IMAGE_NAME):$(IMAGE_TAG)

VPS_USER      ?= root
VPS_HOST      ?= your.vps.ip
APP_DOMAIN    ?= yourdomain.com
CERTBOT_EMAIL ?= you@email.com

.PHONY: dev down migrate seed build push deploy ssl-init logs

# ---- Local development ----
dev:
	docker compose up --build

down:
	docker compose down

migrate:
	docker compose exec app node node_modules/prisma/build/index.js migrate deploy

seed:
	docker compose exec app sh -c 'PATH=/app/node_modules/.bin:$$PATH node node_modules/prisma/build/index.js db seed'

logs:
	docker compose logs -f app

# ---- Build for production and push to Docker Hub ----
build:
	docker build --platform linux/amd64 -t $(FULL_IMAGE) .

push: build
	docker push $(FULL_IMAGE)

# ---- Deploy on VPS (SSH in, pull, restart) ----
deploy:
	ssh $(VPS_USER)@$(VPS_HOST) "\
		cd /opt/jarvis && \
		sed -i 's/YOUR_DOMAIN/$(APP_DOMAIN)/g' nginx/conf.d/app.conf && \
		docker compose -f docker-compose.prod.yml pull app && \
		docker compose -f docker-compose.prod.yml up -d --no-deps app && \
		docker compose -f docker-compose.prod.yml restart nginx"

# ---- Get SSL certificate (run once on VPS after DNS is pointed) ----
ssl-init:
	ssh $(VPS_USER)@$(VPS_HOST) "\
		cd /opt/jarvis && \
		docker compose -f docker-compose.prod.yml run --rm certbot certonly \
		--webroot --webroot-path=/var/www/certbot \
		--email $(CERTBOT_EMAIL) --agree-tos --no-eff-email \
		-d $(APP_DOMAIN) -d www.$(APP_DOMAIN)"
