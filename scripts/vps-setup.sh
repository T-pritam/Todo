#!/bin/bash
# Run this once on a fresh VPS (Ubuntu 22.04 / Debian 12)
set -e

echo "Installing Docker..."
curl -fsSL https://get.docker.com | sh
usermod -aG docker $USER

echo "Installing Docker Compose plugin..."
apt-get install -y docker-compose-plugin

echo "Creating app directory..."
mkdir -p /opt/jarvis/nginx/conf.d
cd /opt/jarvis

echo "Done. Next steps:"
echo "1. Copy docker-compose.prod.yml, nginx/, and .env to /opt/jarvis/"
echo "2. Point DNS A records to this server's IP: $(curl -s ifconfig.me)"
echo "3. Wait for DNS propagation, then run: make ssl-init"
echo "4. Run: docker compose -f docker-compose.prod.yml up -d"
echo "5. Run migrations: docker compose -f docker-compose.prod.yml exec app node_modules/.bin/prisma migrate deploy"
echo "6. Run seed: docker compose -f docker-compose.prod.yml exec app node_modules/.bin/prisma db seed"
