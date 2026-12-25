#!/bin/bash

# Colors for better visibility
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

container_name="blinko-website"
# Same image and overrides as docker-compose.prod.yml
image_name="${BLINKO_IMAGE:-daniel3252/blinko-plus}:${BLINKO_TAG:-latest}"
postgres_container="blinko-postgres"
backup_dir="blinko-backup-$(date +"%Y%m%d_%H%M%S")"
docker_volume=""

# Step 1: Backup data from the container
echo -e "${YELLOW}🔄 Backing up data from the container...${NC}"

# Create backup directory
mkdir -p "$backup_dir"

# Copy data from the container
if [ "$(docker ps -aq -f "name=^/$container_name\$")" ]; then
  docker cp "${container_name}:/app/.blinko" "$backup_dir"

  if [ $? -ne 0 ]; then
    echo -e "${RED}Failed to backup data from the container. Please check the container name and your Docker setup.${NC}"
    exit 1
  fi

  echo -e "${GREEN}✅ Data backed up to: $backup_dir${NC}"
else
  echo -e "${YELLOW}Container $container_name does not exist. Skipping backup.${NC}"
fi

# Back up the database as well: .blinko holds files only, notes live in PostgreSQL
if [ "$(docker ps -q -f "name=^/$postgres_container\$" -f status=running)" ]; then
  if ! docker exec "$postgres_container" pg_dump -U postgres postgres > "$backup_dir/database.sql"; then
    echo -e "${RED}Failed to back up the database. Nothing was changed.${NC}"
    exit 1
  fi
  echo -e "${GREEN}✅ Database backed up to: $backup_dir/database.sql${NC}"
elif [ "$(docker ps -aq -f "name=^/$postgres_container\$")" ]; then
  echo -e "${RED}Container $postgres_container exists but is not running, so the database cannot be backed up. Start it and try again. Nothing was changed.${NC}"
  exit 1
else
  echo -e "${YELLOW}There is no container named $postgres_container. Back up an external database yourself.${NC}"
fi

# Step 2: Pull the new image before touching the running container
echo -e "${YELLOW}1. ⬇ Pulling $image_name...${NC}"
if ! docker pull "$image_name"; then
  echo -e "${RED}Failed to pull $image_name. The current container keeps running.${NC}"
  exit 1
fi

# Check if the container has a volume mounted
volume_path=$(docker inspect -f '{{ range .Mounts }}{{ if eq .Destination "/app/.blinko" }}{{ .Source }}{{ end }}{{ end }}' "$container_name")
if [ -z "$volume_path" ]; then
  echo -e "${YELLOW}No existing volume found for container $container_name.${NC}"
else
  echo -e "${YELLOW}Using existing volume: $volume_path${NC}"
  docker_volume="-v $volume_path:/app/.blinko"
fi

# Step 3: Run the blinko-website container
echo -e "${YELLOW}2. ⏳ Starting the blinko-website container...${NC}"

# Replace the old container. Files uploaded since the first copy are saved once it has stopped.
if [ "$(docker ps -aq -f "name=^/$container_name\$")" ]; then
  echo -e "${YELLOW}Replacing container $container_name...${NC}"
  if ! docker stop "$container_name" || ! docker cp "${container_name}:/app/.blinko" "$backup_dir"; then
    echo -e "${RED}Failed to save the latest files. Starting the old container again.${NC}"
    docker start "$container_name"
    exit 1
  fi
  docker rm "$container_name"
fi


# Create the new container with the existing volume if found
if ! docker create \
  --name blinko-website \
  --network blinko-network \
  $docker_volume \
  -p 1111:1111 \
  -e NODE_ENV=production \
  -e NEXTAUTH_SECRET=my_ultra_secure_nextauth_secret \
  -e DATABASE_URL=postgresql://postgres:mysecretpassword@blinko-postgres:5432/postgres \
  --restart always \
  "$image_name"; then
  echo -e "${RED}Failed to create the container. A backup of the old one is in $backup_dir.${NC}"
  exit 1
fi

# Without a volume the files lived inside the removed container. Put them back.
if [ -z "$docker_volume" ] && [ -d "$backup_dir/.blinko" ]; then
  if ! docker cp "$backup_dir/.blinko/." "blinko-website:/app/.blinko"; then
    echo -e "${RED}Failed to copy your files into the new container. They are in $backup_dir.${NC}"
    exit 1
  fi
fi

if ! docker start blinko-website; then
  echo -e "${RED}Failed to start Docker container. Please check your Docker setup.${NC}"
  exit 1
fi

echo -e "${GREEN}✅ $container_name is up and running.${NC}"
