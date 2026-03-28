#!/bin/bash
# User data bootstrap script.
# Installs Docker + Compose, downloads app scripts from S3, then starts the app.
# Set SCRIPTS_BUCKET to the S3 bucket containing the other scripts/.
set -euxo pipefail

SCRIPTS_BUCKET="YOUR_SCRIPTS_BUCKET"
SCRIPTS_PREFIX="scripts"   # S3 key prefix, no trailing slash

TOKEN=$(curl -s -X PUT "http://169.254.169.254/latest/api/token" \
  -H "X-aws-ec2-metadata-token-ttl-seconds: 21600")
AWS_REGION=$(curl -s -H "X-aws-ec2-metadata-token: $TOKEN" \
  "http://169.254.169.254/latest/meta-data/placement/region")

# ── Install runtime dependencies ────────────────────────────────────────────
dnf update -y
dnf install -y docker jq
systemctl enable --now docker

# ── Install Docker Compose plugin ───────────────────────────────────────────
mkdir -p /usr/local/lib/docker/cli-plugins
curl -SL \
  "https://github.com/docker/compose/releases/download/v2.29.7/docker-compose-linux-x86_64" \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
chmod +x /usr/local/lib/docker/cli-plugins/docker-compose

# ── Download app files from S3 ──────────────────────────────────────────────
mkdir -p /opt/quizapp

aws s3 cp "s3://${SCRIPTS_BUCKET}/${SCRIPTS_PREFIX}/deploy-quizapp.sh" \
  /usr/local/bin/deploy-quizapp.sh
chmod 700 /usr/local/bin/deploy-quizapp.sh

aws s3 cp "s3://${SCRIPTS_BUCKET}/${SCRIPTS_PREFIX}/compose.yaml" \
  /opt/quizapp/compose.yaml

aws s3 cp "s3://${SCRIPTS_BUCKET}/${SCRIPTS_PREFIX}/quizapp.service" \
  /etc/systemd/system/quizapp.service

# ── Start the service ────────────────────────────────────────────────────────
systemctl daemon-reload
systemctl enable --now quizapp.service
