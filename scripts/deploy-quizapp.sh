#!/bin/bash
# Fetches secrets from Secrets Manager, writes .env, and starts the app via Docker Compose.
# Run by the quizapp systemd service on boot, or manually via SSM to redeploy.
set -euo pipefail

TOKEN=$(curl -s -X PUT "http://169.254.169.254/latest/api/token" \
  -H "X-aws-ec2-metadata-token-ttl-seconds: 21600")
AWS_REGION=$(curl -s -H "X-aws-ec2-metadata-token: $TOKEN" \
  "http://169.254.169.254/latest/meta-data/placement/region")

APP_DIR=/opt/quizapp
SECRET_ID=QuizappApiSecrets

SECRET_JSON="$(aws secretsmanager get-secret-value \
  --region "$AWS_REGION" \
  --secret-id "$SECRET_ID" \
  --query SecretString \
  --output text)"

JWT_SECRET="$(printf '%s' "$SECRET_JSON" | jq -r .JWT_SECRET)"
DB_URL="$(printf '%s' "$SECRET_JSON" | jq -r .DB_URL)"

# Write env file with variable expansion, but protect against subshell injection
# by writing each value individually rather than using an unquoted heredoc.
printf 'ALLOWED_ORIGIN=https://quiznow.jtaylorsoftware.com\nJWT_SECRET=%s\nDB_URL=%s\n' \
  "$JWT_SECRET" "$DB_URL" >"$APP_DIR/.env"
chmod 600 "$APP_DIR/.env"

cd "$APP_DIR"
docker compose pull
docker compose up -d --remove-orphans
