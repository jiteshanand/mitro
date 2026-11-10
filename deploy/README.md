# Deploying Mitro to a free GCP `e2-micro` VM

This runs everything on one always-free Compute Engine VM: Postgres + Redis
via the repo's `docker-compose.yml`, the API as a systemd service, and the
built web app served as static files by Nginx. Two subdomains, matching the
same `CORS_ORIGIN` / `PUBLIC_WEB_URL` / `API_PUBLIC_URL` pattern already used
for the Cloudflare tunnels in dev — no code changes needed, just real values.

## 1. Things only you can do (GCP console + your domain registrar)

1. **Create a GCP project** (console.cloud.google.com) and enable billing —
   required even for Always Free resources, but nothing is charged as long as
   you stay within the free limits below.
2. **Create the VM**: Compute Engine → VM instances → Create instance.
   - Machine type: `e2-micro` (the free one)
   - Region: `us-west1`, `us-central1`, or `us-east1` — Always Free only
     applies in these three
   - Boot disk: Ubuntu 22.04 LTS, up to 30GB standard persistent disk (also
     free-tier eligible)
   - Firewall: check "Allow HTTP traffic" and "Allow HTTPS traffic"
3. **Reserve a static external IP**: VPC network → IP addresses → reserve a
   static address, attach it to the VM. (A static IP attached to a running
   instance is free; an unattached one is not — don't reserve one and leave
   it idle.)
4. **Point DNS at that IP**: in your domain registrar, add two `A` records:
   - `app.yourdomain.com` → the VM's static IP
   - `api.yourdomain.com` → the same IP
   (No domain yet? A `.com` is ~$10/year from any registrar — worth it over a
   raw IP address, both for trust and because Let's Encrypt needs a real
   hostname.)
5. **SSH in** once: click "SSH" in the GCP console on the VM row, or use
   `gcloud compute ssh`. Either way, get a working terminal on the box before
   moving to step 2 — from here on I can drive the rest for you if you paste
   me the VM's IP and keep a terminal session open, or you can run these
   commands yourself and paste me any errors.

## 2. Server bootstrap (run once, on the VM)

```bash
sudo apt update && sudo apt upgrade -y

# Swap — e2-micro only has 1GB RAM; Postgres+Redis+Node+Nginx together need
# a safety margin or the OOM killer starts picking victims under load.
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# Docker (for Postgres + Redis)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # log out/in once for this to take effect

# Node 20
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo bash -
sudo apt install -y nodejs nginx certbot python3-certbot-nginx git

# A dedicated non-root user to run the app (matches deploy/mitro-api.service)
sudo adduser --disabled-password --gecos "" mitro
sudo usermod -aG docker mitro
```

## 3. Deploy the app

```bash
sudo mkdir -p /var/www/mitro && sudo chown mitro:mitro /var/www/mitro
sudo -u mitro git clone <your-repo-url> /var/www/mitro
cd /var/www/mitro

# Postgres + Redis, bound to localhost only (already set in docker-compose.yml)
docker compose up -d

# Real secrets — copy the templates and fill them in
cp deploy/api.env.example apps/api/.env   # edit: real JWT secrets, real domains
cp deploy/web.env.example apps/web/.env   # edit: real API domain

npm install
npm run build                              # builds packages/shared, apps/api, apps/web
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma

sudo cp deploy/mitro-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mitro-api
sudo systemctl status mitro-api            # confirm it's running

sudo cp deploy/nginx-api.conf /etc/nginx/sites-available/mitro-api
sudo cp deploy/nginx-web.conf /etc/nginx/sites-available/mitro-web
# edit both: replace yourdomain.com with your real domain
sudo ln -s /etc/nginx/sites-available/mitro-api /etc/nginx/sites-enabled/
sudo ln -s /etc/nginx/sites-available/mitro-web /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

sudo certbot --nginx -d api.yourdomain.com -d app.yourdomain.com
```

Certbot rewrites both Nginx server blocks to redirect 80→443 and terminate
TLS — after this, `https://app.yourdomain.com` and `https://api.yourdomain.com`
are your real, permanent URLs (no more Cloudflare tunnel restarts).

## 4. Creating the first admin account

The app has no "first run" admin bootstrap — promote a user directly:

```bash
docker exec -it predictor-postgres-1 psql -U predictor -d predictor \
  -c "UPDATE \"User\" SET role='ADMIN' WHERE email='you@example.com';"
```

## Ongoing maintenance this setup takes on (vs. a managed host)

- `sudo apt upgrade` periodically for OS security patches.
- Certbot auto-renews via a systemd timer it installs itself — verify once
  with `sudo certbot renew --dry-run`, but no action needed after that.
- To deploy a new version: `git pull`, `npm run build`, `sudo systemctl
  restart mitro-api` (the web app is static files — re-running the build
  updates `apps/web/dist` in place, Nginx picks it up immediately, no restart
  needed).
- Watch memory under real load (`free -h`) — if the swap is getting hit hard
  rather than just sitting as a safety margin, that's the signal to upgrade
  to `e2-small` (~$13/mo), not a sign anything is broken.
