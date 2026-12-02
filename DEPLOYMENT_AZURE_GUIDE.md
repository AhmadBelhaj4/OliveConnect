# OliveConnect — Complete Step-by-Step Deployment Guide (Local Setup, Azure VM, Nginx & Hosting)

> **Target audience:** Beginner-friendly, zero guesswork. Every click, file edit, and command is written in the exact order you should run it.
> **Satisfies:** Professor's *Administration et sécurité des serveurs Web* PDF requirements (Reverse Proxy Nginx + Docker internal isolation + ≥ 3 Security Measures + ≥ 3 Performance Measures + GitHub URL + Report validation screenshots).

---

## Table of Contents
1. [Architecture Overview (The Big Picture)](#1-architecture-overview-the-big-picture)
2. [Part 1 — Local Configuration (On Your PC)](#2-part-1--local-configuration-on-your-pc)
   - [2.1 Check Secrets & Git Safety](#21-check-secrets--git-safety)
   - [2.2 Create Nginx Security & Proxy Snippets](#22-create-nginx-security--proxy-snippets)
   - [2.3 Replace `infra/nginx/default.conf` (HTTPS + Security + Performance)](#23-replace-infranginxdefaultconf-https--security--performance)
   - [2.4 Update `infra/compose.prod.yaml`](#24-update-infracomposeprodyaml)
   - [2.5 Verify Build & Assets Locally, Then Push to GitHub](#25-verify-build--assets-locally-then-push-to-github)
3. [Part 2 — Azure Configuration (Azure Portal)](#3-part-2--azure-configuration-azure-portal)
   - [3.1 Activate Azure & Create Resource Group](#31-activate-azure--create-resource-group)
   - [3.2 Create the Ubuntu Virtual Machine](#32-create-the-ubuntu-virtual-machine)
   - [3.3 Configure Static Public IP & Free Azure Domain Name (DNS)](#33-configure-static-public-ip--free-azure-domain-name-dns)
   - [3.4 Verify Firewall / Network Security Group (NSG) Rules](#34-verify-firewall--network-security-group-nsg-rules)
4. [Part 3 — Hosting & Deployment on the Azure VM](#4-part-3--hosting--deployment-on-the-azure-vm)
   - [4.1 Connect via SSH from Windows PowerShell](#41-connect-via-ssh-from-windows-powershell)
   - [4.2 Prepare Ubuntu (Updates, 2 GB Swap, Docker, Certbot)](#42-prepare-ubuntu-updates-2-gb-swap-docker-certbot)
   - [4.3 Clone the Repository into `/opt/oliveconnect`](#43-clone-the-repository-into-optoliveconnect)
   - [4.4 Create Production Secrets (`.env`)](#44-create-production-secrets-env)
   - [4.5 Launch Backend & Databases, Seed Demo Data, Get HTTPS Certificate, Start Nginx](#45-launch-backend--databases-seed-demo-data-get-https-certificate-start-nginx)
   - [4.6 Configure Daily Automated MongoDB Backups](#46-configure-daily-automated-mongodb-backups)
   - [4.7 How to Update the Live Site Later](#47-how-to-update-the-live-site-later)
5. [Part 4 — Validation Tests & Screenshots for the Report](#5-part-4--validation-tests--screenshots-for-the-report)
6. [Part 5 — Professor's Report Outline & Justification Guide](#6-part-5--professors-report-outline--justification-guide)
7. [Part 6 — Plan B: Local Deployment Fallback (Self-Signed HTTPS)](#7-part-6--plan-b-local-deployment-fallback-self-signed-https)
8. [Part 7 — Troubleshooting Common Problems](#8-part-7--troubleshooting-common-problems)

---

## 1. Architecture Overview (The Big Picture)

```
Phone / Browser
      │
      │  HTTPS (port 443) / HTTP redirect (port 80)
      ▼
┌────────────────────────────── Azure VM (Ubuntu 24.04) ──────────────────────────────┐
│                                                                                     │
│  [Azure NSG Firewall] — ONLY ports 22 (SSH), 80 (HTTP), 443 (HTTPS) are open        │
│                                                                                     │
│  ┌────────────────────────── Docker Compose Internal Network ────────────────────┐  │
│  │                                                                               │  │
│  │  ┌───────────────────────────────────────┐                                    │  │
│  │  │  nginx (oliveconnect-web)             │  ◀── Only container with host ports │  │
│  │  │  • Terminates HTTPS / TLS 1.2 & 1.3   │      ("80:80", "443:443")          │  │
│  │  │  • Serves React static build (/dist)  │                                    │  │
│  │  │  • Proxies /api/ ──▶ backend:8080     │                                    │  │
│  │  └───────────────┬───────────────────────┘                                    │  │
│  │                  │ HTTP (internal Docker DNS only)                            │  │
│  │                  ▼                                                            │  │
│  │  ┌───────────────────────────────────────┐                                    │  │
│  │  │  Spring Boot (oliveconnect-backend)   │  (NO ports exposed to internet)    │  │
│  │  └───────┬───────────────────────┬───────┘                                    │  │
│  │          │                       │                                            │  │
│  │          ▼                       ▼                                            │  │
│  │  ┌──────────────┐        ┌───────────────┐                                    │  │
│  │  │   MongoDB    │        │     Redis     │  (NO ports exposed to internet)    │  │
│  │  │  :27017      │        │     :6379     │                                    │  │
│  │  └──────────────┘        └───────────────┘                                    │  │
│  └───────────────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

### Key Explanation for Your Report (Forward vs. Reverse Proxy)
- **Forward Proxy:** Sits in front of *clients* (users) and hides the client's identity from external servers (e.g., corporate web filters, VPN proxies).
- **Reverse Proxy (what we use):** Sits in front of *backend servers* and hides the internal servers from external clients.
- **How Nginx acts as our reverse proxy:** Every request arrives at Nginx on port 443. Nginx serves the compiled React frontend directly from disk and forwards API calls (`/api/...`) over Docker's private internal network to Spring Boot (`backend:8080`). Neither Spring Boot, MongoDB, nor Redis is reachable directly from the internet.
- **Why this matters:** Single public entry point, centralized TLS encryption, centralized rate limiting, caching, compression, and security headers.

---

## 2. Part 1 — Local Configuration (On Your PC)

Do all steps in Part 1 inside your local `OliveConnect` repository folder before creating or touching the Azure VM.

### 2.1 Check Secrets & Git Safety

Right now in the repository:
1. Open `OliveConnect/.env.example`. Currently line 3 has a hardcoded JWT secret (`PtvfsATs53kuMxWNH4kZ3jPyojHoNSs1rumISO5QWYoGamfC/JRMpnvf+Naq1ofp`).
2. Replace `OliveConnect/.env.example` contents with a safe template so no real secret sits in `.env.example` on GitHub:
   ```dotenv
   MONGO_ROOT_USERNAME=oliveconnect
   MONGO_ROOT_PASSWORD=change-me-strong-alphanumeric-password
   JWT_SECRET=change-me-with-at-least-32-random-characters
   CORS_ALLOWED_ORIGINS=https://YOUR_DOMAIN
   ```
   > **Tip on MongoDB password:** Use only letters and digits (`A-Z`, `a-z`, `0-9`). Special characters like `@`, `:`, `/`, `#`, `?` inside `MONGO_ROOT_PASSWORD` can break the `mongodb://user:pass@mongodb:27017/...` URI in `compose.prod.yaml`.
3. **What about `backend/src/main/resources/application.yml`?**
   - Currently line 25 has `secret: ${JWT_SECRET:PtvfsATs...}`.
   - If your GitHub repo is **public** (which the professor requires to inspect config files), the safest practice is removing that default (`secret: ${JWT_SECRET}`) right before the final push, OR overriding `JWT_SECRET` in `.env` on the VM **and** setting `$env:JWT_SECRET="my-local-dev-secret-at-least-32-chars"` whenever running locally.
   - Do **not** commit a `.env` file! Verify `.gitignore` already contains `.env` (it does, lines 2–4).

### 2.2 Create Nginx Security & Proxy Snippets

Inside `OliveConnect/infra/nginx/`, create a new subfolder named `snippets` with two files:

#### File 1: `OliveConnect/infra/nginx/snippets/security-headers.conf`
> **Why a separate snippet?** In Nginx, whenever a `location { ... }` block defines its own `add_header` directive (for example `Cache-Control` on `/assets/` or `X-Cache-Status` on `/api/v1/orchards/map`), Nginx **stops inheriting** all `add_header` lines from the outer `server {}` block. Putting the security headers in a snippet lets every location cleanly re-include them.

```nginx
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "SAMEORIGIN" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header Permissions-Policy "geolocation=(self), camera=(), microphone=()" always;
```

#### File 2: `OliveConnect/infra/nginx/snippets/proxy-common.conf`
> **Why overwrite `X-Forwarded-For`?** Your backend's `AuthController.java` (`LoginRateLimiter`) reads `X-Forwarded-For` to identify the client IP. If you use `$proxy_add_x_forwarded_for`, an attacker can send a fake header to spoof their IP and bypass brute-force protection. Setting `X-Forwarded-For $remote_addr;` overwrites any spoofed header with the real client IP seen by Nginx.

```nginx
proxy_http_version 1.1;
proxy_set_header Connection "";                       # required for upstream keepalive
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $remote_addr;        # prevents X-Forwarded-For spoofing
proxy_set_header X-Forwarded-Proto $scheme;
```

### 2.3 Replace `infra/nginx/default.conf` (HTTPS + Security + Performance)

Replace the contents of `OliveConnect/infra/nginx/default.conf` with the configuration below.

> **Important:** You will replace `YOUR_DOMAIN` (3 places) with your actual Azure DNS name **once you create the Public IP in Part 2** (e.g., `oliveconnect-sfax.francecentral.cloudapp.azure.com`). You can leave `YOUR_DOMAIN` as a placeholder now or edit it right after Part 2.3 and push before pulling on the VM.

```nginx
# ==============================================================================
# OliveConnect Nginx Reverse Proxy Configuration
# Security measures (6): HTTPS redirect + TLS 1.2/1.3, Rate limiting (login/API),
#   server_tokens off, Security headers, Hidden/sensitive file blocking, Swagger/Actuator block
# Performance measures (5): Gzip compression, Immutable static asset caching,
#   HTTP/2, Upstream keepalive connection pooling, Map API micro-cache
# ==============================================================================

server_tokens off;                                                    # SECURITY 1: hide Nginx version
limit_req_status 429;
limit_req_zone $binary_remote_addr zone=login_zone:10m rate=10r/m;    # SECURITY 2a: anti brute-force login
limit_req_zone $binary_remote_addr zone=api_zone:10m   rate=20r/s;    # SECURITY 2b: anti API flooding

proxy_cache_path /var/cache/nginx/map levels=1:2 keys_zone=map_cache:10m
                 max_size=50m inactive=5m use_temp_path=off;          # PERF 1: micro-cache storage

gzip on;                                                              # PERF 2: Gzip compression
gzip_comp_level 5;
gzip_min_length 256;
gzip_vary on;
gzip_proxied any;
gzip_types text/plain text/css application/json application/javascript
           text/xml image/svg+xml;

upstream backend_app {
    server backend:8080;
    keepalive 16;                                                     # PERF 3: reuse TCP sockets to Spring Boot
}

# ----- Server 1: HTTP -> HTTPS Permanent Redirect -----
server {
    listen 80;
    server_name YOUR_DOMAIN;
    return 301 https://$host$request_uri;                             # SECURITY 3: force HTTPS
}

# ----- Server 2: HTTPS Application Gateway -----
server {
    listen 443 ssl;
    http2 on;                                                         # PERF 4: HTTP/2 multiplexing
    server_name YOUR_DOMAIN;

    # TLS Certificates (Let's Encrypt via Certbot)
    ssl_certificate     /etc/letsencrypt/live/YOUR_DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/YOUR_DOMAIN/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;                                    # Disable obsolete SSL/TLS 1.0/1.1
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 1d;
    ssl_session_tickets off;

    # Payload & Slowloris protections
    client_max_body_size 6M;                                          # Matches Spring multipart (5 MB)
    client_header_timeout 10s;
    client_body_timeout 10s;

    include /etc/nginx/snippets/security-headers.conf;                # SECURITY 4: Security response headers

    root /usr/share/nginx/html;
    index index.html;

    # SECURITY 5: Block hidden files & sensitive extensions
    location ~ /\. { deny all; }
    location ~* \.(env|git|log|sql|bak|ya?ml|map)$ { deny all; }

    # SECURITY 6: Hide Swagger docs & internal Actuator metrics from public internet
    location ~ ^/(swagger-ui|v3/api-docs) { return 404; }
    location = /actuator/health {
        include /etc/nginx/snippets/proxy-common.conf;
        proxy_pass http://backend_app;
        access_log off;
    }
    location /actuator/ { return 404; }

    # Login endpoint: strict rate limit (10 req/min + burst 5)
    location = /api/v1/auth/login {
        limit_req zone=login_zone burst=5 nodelay;
        include /etc/nginx/snippets/proxy-common.conf;
        proxy_pass http://backend_app;
    }

    # Public Orchards Map: 30s micro-cache for anonymous visitors only
    location = /api/v1/orchards/map {
        limit_req zone=api_zone burst=40 nodelay;
        proxy_cache map_cache;
        proxy_cache_valid 200 30s;
        proxy_cache_key "$scheme$request_uri";
        proxy_ignore_headers Cache-Control Expires;
        proxy_cache_bypass $http_authorization;                       # Authenticated requests bypass cache
        proxy_no_cache     $http_authorization;                       # Never cache private user responses
        include /etc/nginx/snippets/security-headers.conf;
        add_header X-Cache-Status $upstream_cache_status;
        include /etc/nginx/snippets/proxy-common.conf;
        proxy_pass http://backend_app;
    }

    # All other backend API endpoints
    location /api/ {
        limit_req zone=api_zone burst=40 nodelay;
        include /etc/nginx/snippets/proxy-common.conf;
        proxy_pass http://backend_app;
    }

    # PERF 5: Long-term immutable cache for Vite hashed JS/CSS/images
    location /assets/ {
        expires 1y;
        include /etc/nginx/snippets/security-headers.conf;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    # Never cache index.html so browsers always pick up new deployments immediately
    location = /index.html {
        include /etc/nginx/snippets/security-headers.conf;
        add_header Cache-Control "no-cache";
    }

    # SPA fallback for React Router routes (/login, /map, /farmer/..., etc.)
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

### 2.4 Update `infra/compose.prod.yaml`

In `OliveConnect/infra/compose.prod.yaml`, keep `mongodb`, `redis`, and `backend` untouched (they already have NO public `ports:`, keeping them strictly inside the internal Docker network). Only update the `web` service to expose port `443` and mount Nginx config, snippets, and Let's Encrypt certificates as read-only (`:ro`) volumes:

```yaml
  web:
    build:
      context: ..
      dockerfile: frontend/Dockerfile
    container_name: oliveconnect-web
    restart: unless-stopped
    depends_on:
      - backend
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx/default.conf:/etc/nginx/conf.d/default.conf:ro
      - ./nginx/snippets:/etc/nginx/snippets:ro
      - /etc/letsencrypt:/etc/letsencrypt:ro
```

### 2.5 Verify Build & Assets Locally, Then Push to GitHub

Run these checks in PowerShell from `OliveConnect`:

```powershell
# 1. Confirm Vite & TypeScript build cleanly (Docker will fail if this fails)
cd frontend
npm run build
cd ..

# 2. Confirm frontend image assets exist (olive-bg.jpg and olive-logo.png)
Get-ChildItem frontend\src\assets

# 3. Confirm backend compiles & tests pass (requires JDK 21)
$env:JAVA_HOME = "C:\Program Files\Java\jdk-21"
cd backend
.\mvnw.cmd -B test -Dtest=HarvestStatusPolicyTest
cd ..
```

Commit & push once you have filled in `YOUR_DOMAIN` (see Section 3.3 right below):
```powershell
git add -A
git commit -m "chore: configure production Nginx HTTPS, security, and performance"
git push origin main
```

---

## 3. Part 2 — Azure Configuration (Azure Portal)

### 3.1 Activate Azure & Create Resource Group

1. Go to [https://portal.azure.com](https://portal.azure.com) and sign in.
   - If using **Azure for Students**, activate your \$100 free student credit at [https://azure.microsoft.com/free/students/](https://azure.microsoft.com/free/students/) using your university email (no credit card required).
2. In the top search bar, search **Resource groups** → click **+ Create**.
   - **Subscription:** Azure for Students (or your subscription)
   - **Resource group:** `rg-oliveconnect`
   - **Region:** Pick the closest region to Tunisia/Europe, e.g. **France Central**, **Spain Central**, or **Italy North** (important: note this exact region for your domain name!).
   - Click **Review + create** → **Create**.

### 3.2 Create the Ubuntu Virtual Machine

1. Search **Virtual machines** → click **+ Create** → **Azure virtual machine**.
2. Fill the **Basics** tab carefully:

| Field | Value to select | Why |
|---|---|---|
| **Resource group** | `rg-oliveconnect` | Keeps all project resources together |
| **Virtual machine name** | `vm-oliveconnect` | Clear identifier |
| **Region** | Same as Resource group (e.g. `France Central`) | Low latency to Tunisia |
| **Availability options** | `No infrastructure redundancy required` | Saves cost |
| **Security type** | `Standard` | Default |
| **Image** | `Ubuntu Server 24.04 LTS - x64 Gen2` (or 22.04 LTS) | Best Docker & Certbot compatibility |
| **Size** | **`Standard_B2s` (2 vCPUs, 4 GiB RAM)** | ⚠️ Do NOT use `B1s` (1 GB RAM) — Maven + Node builds will crash with Out-Of-Memory |
| **Authentication type** | `SSH public key` | Much safer than passwords |
| **Username** | `azureuser` | Standard Linux admin user |
| **SSH public key source** | `Generate new key pair` | Key pair name: `oliveconnect_key` |
| **Public inbound ports** | `Allow selected ports` | Check: **`HTTP (80)`**, **`HTTPS (443)`**, **`SSH (22)`** |

3. Go to the **Disks** tab:
   - Leave OS disk as **Standard SSD** (or Premium SSD), **30 GiB** minimum (Docker builds cache Maven/Node layers and need ~15–20 GiB).
4. Go to the **Networking** tab:
   - Under **Public IP**, click **Create new**, name it `ip-oliveconnect`, and select Assignment: **Static** (if available; standard SKU public IPs are static by default).
5. Click **Review + create** → **Create**.
6. ⚠️ **CRITICAL POPUP:** When Azure asks **"Generate new key pair"**, click **Download private key and create resource**.
   - Save `oliveconnect_key.pem` somewhere safe on your PC (e.g. `C:\Users\USER\oliveconnect_key.pem`). **You can NEVER download this `.pem` file again.**

### 3.3 Configure Static Public IP & Free Azure Domain Name (DNS)

Let's Encrypt **cannot** issue a real HTTPS certificate for a bare IP address (like `20.19.x.x`). Azure gives you a **free `.cloudapp.azure.com` domain name**:

1. Wait ~1 minute for VM deployment to finish, then click **Go to resource** (opens `vm-oliveconnect`).
2. Under **Networking** → **Network settings** (or on the **Overview** page), click your **Public IP address** link (e.g., `20.xxx.xxx.xxx` / `ip-oliveconnect`).
3. In the Public IP resource menu on the left, click **Settings → Configuration** (or **DNS name** under Overview).
4. Check that **Assignment** is **Static**.
5. In **DNS name label (optional)**, enter a unique lowercase name, for example:
   `oliveconnect-sfax`
6. Click **Save**.
7. Your permanent free public domain name appears right below, e.g.:
   `oliveconnect-sfax.francecentral.cloudapp.azure.com`

> **Action required now:** Go back to your PC, replace `YOUR_DOMAIN` in `OliveConnect/infra/nginx/default.conf` (3 occurrences) and `OliveConnect/.env.example` with your exact Azure DNS name (e.g. `oliveconnect-sfax.francecentral.cloudapp.azure.com`), then `git add -A && git commit -m "chore: set Azure domain name" && git push origin main`.

### 3.4 Verify Firewall / Network Security Group (NSG) Rules

1. Open `vm-oliveconnect` → left sidebar → **Networking** → **Network settings**.
2. Look at the **Inbound port rules** table. Only these 3 application ports should be `Allow`:
   - Port **`22`** (SSH) — *(Bonus hardening: edit this rule, change Source from `Any` to `My IP address` so only your PC can SSH in; remember to update it if your home/campus IP changes!)*
   - Port **`80`** (HTTP) — Needed for Certbot verification and automatic HTTP → HTTPS redirect
   - Port **`443`** (HTTPS) — Needed for encrypted web/app traffic
3. ⚠️ **NEVER open ports `8080`, `8085`, `27017` (MongoDB), or `6379` (Redis)** in Azure NSG. Keeping them closed guarantees your database and Spring Boot API cannot be attacked directly from the internet.

---

## 4. Part 3 — Hosting & Deployment on the Azure VM

### 4.1 Connect via SSH from Windows PowerShell

Open **PowerShell** on your Windows PC in the folder where you saved `oliveconnect_key.pem`:

```powershell
# Step 1: Lock down .pem permissions (Windows SSH refuses keys that are readable by other users)
icacls .\oliveconnect_key.pem /inheritance:r /grant:r "$($env:USERNAME):R"

# Step 2: Connect to your Azure VM (replace YOUR_DOMAIN with your Azure DNS name)
ssh -i .\oliveconnect_key.pem azureuser@YOUR_DOMAIN
```
Type `yes` when asked `Are you sure you want to continue connecting (yes/no)?`. You are now inside your Ubuntu VM terminal!

### 4.2 Prepare Ubuntu (Updates, 2 GB Swap, Docker, Certbot)

Run these commands **inside the VM SSH terminal**:

```bash
# 1. Update system packages
sudo apt update && sudo apt -y upgrade

# 2. Add a 2 GB Swap file (prevents Maven/Vite Docker builds from running out of RAM)
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h   # Verify you see ~4G Mem and 2.0G Swap

# 3. Install Docker Engine + Docker Compose v2 plugin
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER

# 4. Log out so Docker group permissions take effect
exit
```

Now reconnect from your PC PowerShell:
```powershell
ssh -i .\oliveconnect_key.pem azureuser@YOUR_DOMAIN
```

Verify Docker and install `certbot` + `git`:
```bash
docker compose version     # Should print Docker Compose version v2.x.x
sudo apt install -y certbot git
```

### 4.3 Clone the Repository into `/opt/oliveconnect`

> **Important:** Use `/opt/oliveconnect` as the folder path because `infra/scripts/backup-mongo.sh` is hardcoded to read `/opt/oliveconnect/.env` and write backups to `/opt/oliveconnect/backups`.

```bash
sudo mkdir -p /opt/oliveconnect
sudo chown $USER:$USER /opt/oliveconnect
git clone https://github.com/AhmadBelhaj4/OliveConnect.git /opt/oliveconnect
cd /opt/oliveconnect
```
*(If your repo is private, Git will ask for username + GitHub Personal Access Token instead of password. Making the repo public is recommended anyway because the professor's PDF requires a GitHub URL where the server config can be inspected.)*

### 4.4 Create Production Secrets (`.env`)

On the VM inside `/opt/oliveconnect`:

```bash
# Generate a strong JWT secret (copy the printed output)
openssl rand -base64 48
```

Now create `.env` from the template and edit it:
```bash
cp .env.example .env
nano .env
```

Fill `.env` carefully (replace placeholders; **no spaces around `=`**; alphanumeric password only for MongoDB):
```dotenv
MONGO_ROOT_USERNAME=oliveconnect
MONGO_ROOT_PASSWORD=OliveProd2026SecurePass99
JWT_SECRET=<PASTE_THE_OPENSSL_OUTPUT_HERE>
CORS_ALLOWED_ORIGINS=https://YOUR_DOMAIN
```
Save and exit `nano`: press **`Ctrl + O`**, then **`Enter`**, then **`Ctrl + X`**.

### 4.5 Launch Backend & Databases, Seed Demo Data, Get HTTPS Certificate, Start Nginx

⚠️ **Follow this exact order!** Nginx's `default.conf` fails to boot if `/etc/letsencrypt/live/YOUR_DOMAIN/fullchain.pem` does not exist yet, while Certbot needs port `80` free to prove you own the domain.

```bash
cd /opt/oliveconnect

# STEP 1: Build and start MongoDB + Redis first (takes ~1 minute)
docker compose -f infra/compose.prod.yaml --env-file .env up -d mongodb redis

# Wait until both show "(healthy)" (takes ~15-25s)
docker compose -f infra/compose.prod.yaml ps

# STEP 2: Build the Spring Boot backend Docker image (first Maven build takes 4-7 minutes)
docker compose -f infra/compose.prod.yaml --env-file .env build backend

# STEP 3 (Optional but recommended): Load Tunisian demo data (only if DB is empty)
# Wait until you see "Seed terminé : ... comptes, ... vergers, ... demandes." then press Ctrl+C!
docker compose -f infra/compose.prod.yaml --env-file .env run --rm backend --seed --farmers=20

# STEP 4: Start the persistent backend container and verify it becomes healthy
docker compose -f infra/compose.prod.yaml --env-file .env up -d backend
docker compose -f infra/compose.prod.yaml ps
# Wait until oliveconnect-backend shows "healthy" (~30-45 seconds)

# STEP 5: Issue the Let's Encrypt HTTPS certificate (port 80 is free right now!)
sudo certbot certonly --standalone \
  -d YOUR_DOMAIN \
  -m your.email@example.com \
  --agree-tos --no-eff-email \
  --pre-hook "docker stop oliveconnect-web || true" \
  --post-hook "docker start oliveconnect-web || true"

# Test that automatic renewal hooks work cleanly:
sudo certbot renew --dry-run

# STEP 6: Build and start the Nginx + React frontend container ("web")
docker compose -f infra/compose.prod.yaml --env-file .env up -d --build web

# Check all 4 containers are Up / healthy:
docker compose -f infra/compose.prod.yaml ps
```

Open **`https://YOUR_DOMAIN`** on your laptop browser and on your phone's mobile data!
- You should see the green **padlock** (valid Let's Encrypt TLS certificate).
- Log in with a seeded account from `README.md` (e.g., `farmer@example.test` / `Secret#123`, `admin@example.test` / `Secret#123`, `collection@example.test` / `Secret#123`, etc.).
- *(Security tip before grading/real users: update or remove seeded demo passwords via the Admin UI or DB since `README.md` is public.)*

### 4.6 Configure Daily Automated MongoDB Backups

```bash
cd /opt/oliveconnect
chmod +x infra/scripts/backup-mongo.sh

# Test one manual backup right now:
./infra/scripts/backup-mongo.sh
ls -lh /opt/oliveconnect/backups/

# Schedule automated daily backup at 02:00 UTC:
crontab -e
```
If asked to choose an editor, select `1` (`nano`), add this line at the very bottom, save (`Ctrl+O`, `Enter`, `Ctrl+X`):
```cron
0 2 * * * /opt/oliveconnect/infra/scripts/backup-mongo.sh >> /var/log/oliveconnect-backup.log 2>&1
```

### 4.7 How to Update the Live Site Later

Whenever you push new code from your PC to GitHub (`git push origin main`):
```bash
ssh -i .\oliveconnect_key.pem azureuser@YOUR_DOMAIN
cd /opt/oliveconnect
git pull origin main
docker compose -f infra/compose.prod.yaml --env-file .env up -d --build
```
If you **only** edited `infra/nginx/default.conf` or `snippets/*.conf`, you don't even need to rebuild:
```bash
docker exec oliveconnect-web nginx -t && docker exec oliveconnect-web nginx -s reload
```

---

## 5. Part 4 — Validation Tests & Screenshots for the Report

Run these commands **from your own Windows PC** (PowerShell) against `https://YOUR_DOMAIN` and take clear screenshots for your report!

| Category | Measure Tested | Command (Windows PowerShell / Git Bash) | Expected Result (What to Screenshot) |
|---|---|---|---|
| **Security 1** | **HTTP → HTTPS Redirect** | `curl.exe -I http://YOUR_DOMAIN` | `HTTP/1.1 301 Moved Permanently` and `Location: https://YOUR_DOMAIN/` |
| **Security 2** | **TLS 1.2/1.3 Certificate** | Browser padlock click + SSL Labs: `https://www.ssllabs.com/ssltest/` | Valid Let's Encrypt certificate + **Grade A** |
| **Security 3** | **Hidden Server Version (`server_tokens off`)** | `curl.exe -I https://YOUR_DOMAIN` | `Server: nginx` (NO version number like `1.27.x`) |
| **Security 4** | **Hardened Security Headers** | `curl.exe -I https://YOUR_DOMAIN` + `https://securityheaders.com` | `Strict-Transport-Security`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` |
| **Security 5** | **Rate Limiting (Anti Brute-Force)** | `1..20 \| % { curl.exe -s -o NUL -w "%{http_code}\n" -X POST https://YOUR_DOMAIN/api/v1/auth/login -H "Content-Type: application/json" -d '{\"email\":\"a@b.tn\",\"password\":\"wrongpass1\"}' }` | Initial `401` responses followed by **`429` Too Many Requests** |
| **Security 6** | **Blocked Sensitive Paths & Internal Services** | `curl.exe -I https://YOUR_DOMAIN/.env`<br>`curl.exe -I https://YOUR_DOMAIN/swagger-ui/index.html`<br>`curl.exe -I https://YOUR_DOMAIN/actuator/metrics` | `403 Forbidden` (`.env`) and `404 Not Found` (Swagger & Actuator) |
| **Security 7** | **Firewall / Closed Ports** | `nmap -Pn YOUR_DOMAIN` (or Azure NSG screenshot) | ONLY ports `22`, `80`, `443` open (`27017`, `6379`, `8080` closed/filtered) |
| **Perf 1** | **HTTP/2 Enabled** | `curl.exe -I --http2 https://YOUR_DOMAIN` | `HTTP/2 200` |
| **Perf 2** | **Gzip Compression** | `curl.exe -H "Accept-Encoding: gzip" -I https://YOUR_DOMAIN/assets/<your-js-file>.js` | `Content-Encoding: gzip` *(find exact `.js` filename in Chrome DevTools → Network)* |
| **Perf 3** | **Static Asset Caching vs. `index.html`** | Same command on `/assets/<file>.js` vs `curl.exe -I https://YOUR_DOMAIN/index.html` | `/assets/...`: `Cache-Control: public, immutable` + 1y `Expires`<br>`/index.html`: `Cache-Control: no-cache` |
| **Perf 4** | **Public Map Micro-Cache (`proxy_cache`)** | Run twice in a row:<br>`curl.exe -sI "https://YOUR_DOMAIN/api/v1/orchards/map?bbox=10.5,34.5,11,35"` | 1st run: `X-Cache-Status: MISS`<br>2nd run (within 30s): `X-Cache-Status: HIT` |
| **Perf 5** | **Upstream Keepalive Pooling** | Screenshot `upstream backend_app { keepalive 16; }` in `infra/nginx/default.conf` | Explains reused TCP sockets between Nginx and Spring Boot |
| **Perf 6** | **Real Browser Transfer Savings** | Chrome DevTools (`F12`) → **Network** tab (check *Disable cache* OFF, then reload) | Shows compressed *Transferred* size vs full *Resource* size + cached `(memory cache)` / `(disk cache)` |

---

## 6. Part 5 — Professor's Report Outline & Justification Guide

Structure your Google Classroom report to hit every single rubric point in the PDF:

1. **Cover Page**
   - Project title, team members' full names, class/module (*Administration et sécurité des serveurs Web*).
   - **Mandatory:** Direct clickable GitHub repository URL (`https://github.com/AhmadBelhaj4/OliveConnect`) pointing to `infra/nginx/default.conf` and `infra/compose.prod.yaml`.
2. **System Architecture**
   - Include the diagram from Section 1.
   - Explain the **reverse proxy** role of Nginx (TLS termination, static file serving, API routing to `/api/`) and why Docker network isolation (no published ports on `backend`, `mongodb`, `redis`) eliminates direct attack paths.
3. **Cloud Infrastructure & Deployment (Azure VM)**
   - Document Azure VM specs (`Ubuntu 24.04 LTS`, `Standard_B2s`), Azure Static IP + DNS name, NSG firewall rules (`22`, `80`, `443` only), 2 GB swap setup, Docker Compose orchestration, and Certbot HTTPS automation.
4. **Security Measures Implemented & Justified (6 configured ≥ 3 required)**
   - For each measure, state: **(a) Threat prevented**, **(b) Exact Nginx directive**, **(c) Screenshot proof**:
     1. *HTTPS everywhere + TLS 1.2/1.3 only + HTTP→HTTPS 301 + HSTS* (prevents sniffing/MITM & downgrade attacks).
     2. *Rate limiting (`limit_req_zone` on `/api/v1/auth/login` 10r/m & `/api/` 20r/s) + `X-Forwarded-For` overwrite* (prevents brute-force login & DoS flooding + IP spoofing).
     3. *Server signature masking (`server_tokens off`)* (prevents targeted Nginx CVE fingerprinting).
     4. *Security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`)* (prevents clickjacking, MIME-sniffing, and unauthorized sensor access).
     5. *Sensitive paths & internal endpoints blocked (`~ /\.`, `.env/.sql/.yml`, `/swagger-ui`, `/actuator/` except `/health`)* (reduces reconnaissance surface).
     6. *Network isolation (Azure NSG + Docker internal network)* (database and app ports unreachable externally).
5. **Performance Measures Implemented & Justified (5 configured ≥ 3 required)**
   - For each measure, state: **(a) Mechanism**, **(b) Exact Nginx directive**, **(c) Measured improvement / screenshot**:
     1. *Gzip compression (`gzip on`, level 5)* (shrinks React JS bundle from ~1.4 MB down to ~400 KB over the wire).
     2. *Long-term browser caching (`expires 1y`, `immutable`) on hashed `/assets/` + `no-cache` on `index.html`* (zero redundant asset downloads on repeat visits while guaranteeing instant updates).
     3. *HTTP/2 (`http2 on`)* (multiplexes parallel CSS/JS/API requests over one TCP/TLS handshake).
     4. *Upstream Keepalive (`keepalive 16` + `Connection ""`)* (eliminates TCP handshake overhead between Nginx and Spring Boot).
     5. *Public Map API micro-cache (`proxy_cache map_cache`, 30s, bypassed for authenticated tokens)* (protects MongoDB geo-queries under heavy public traffic without leaking private data).
6. **Validation & Test Proofs** — All screenshots from Section 5 cleanly captioned.
7. **Operations, Backups & Known Limits**
   - Automated daily `mongodump` backup cron script (`infra/scripts/backup-mongo.sh`, 7-day retention).
   - Known limitation to mention (shows engineering maturity): per-IP rate limiting means users behind a shared university Wi-Fi or mobile carrier NAT share the same IP quota.

---

## 7. Part 6 — Plan B: Local Deployment Fallback (Self-Signed HTTPS)

Remember: the professor's PDF explicitly allows **Déploiement local**. If Azure credits or network issues ever block you before the defense, you can run the **exact same production architecture (`compose.prod.yaml` + Nginx reverse proxy)** on your Windows laptop using Docker Desktop and a self-signed certificate:

```powershell
# 1. Replace YOUR_DOMAIN in infra/nginx/default.conf with: localhost
# 2. Generate a local self-signed SSL certificate inside OliveConnect/infra/certs/
mkdir infra\certs
openssl req -x509 -nodes -newkey rsa:2048 -days 365 `
  -keyout infra\certs\privkey.pem `
  -out infra\certs\fullchain.pem `
  -subj "/CN=localhost"
```

Then in `infra/nginx/default.conf`, temporarily point the SSL certificate lines to `/etc/nginx/certs/`:
```nginx
ssl_certificate     /etc/nginx/certs/fullchain.pem;
ssl_certificate_key /etc/nginx/certs/privkey.pem;
```
And in `infra/compose.prod.yaml`, mount `./certs:/etc/nginx/certs:ro` instead of `/etc/letsencrypt`.
Create `.env` locally with `CORS_ALLOWED_ORIGINS=https://localhost`, then run:
```powershell
docker compose -f infra/compose.prod.yaml --env-file .env up -d --build
docker compose -f infra/compose.prod.yaml --env-file .env run --rm --no-deps backend --seed --farmers=20
```
Open `https://localhost`, click *Advanced → Proceed to localhost* (expected for a self-signed cert), and all `curl.exe -k` validation commands work identically!

---

## 8. Part 7 — Troubleshooting Common Problems

| Problem / Symptom | Cause | Exact Fix |
|---|---|---|
| `docker compose build` gets `Killed` or freezes VM | Out of memory during Maven/Node compile | Ensure VM is `Standard_B2s` (4 GB RAM) AND 2 GB `/swapfile` from Section 4.2 is active (`free -h`). |
| `certbot` fails (`Connection refused` / `Timeout`) | Port 80 blocked in Azure NSG, wrong DNS label, or `oliveconnect-web` container already running on port 80 | Check Azure NSG allows port 80; verify `ping YOUR_DOMAIN` resolves to your VM IP; run `docker stop oliveconnect-web` before certbot. |
| `oliveconnect-web` container keeps restarting (`Restarting`) | `default.conf` domain doesn't match `/etc/letsencrypt/live/<folder>` or snippet file path typo | Inspect exact Nginx error with: `docker logs oliveconnect-web`. Verify folder with `sudo ls /etc/letsencrypt/live/`. |
| Site loads on `https://YOUR_DOMAIN` but login fails with network/CORS/500 error | Wrong `CORS_ALLOWED_ORIGINS`, special chars in `MONGO_ROOT_PASSWORD`, or empty `JWT_SECRET` | Run `docker logs oliveconnect-backend`. Check `.env` has `CORS_ALLOWED_ORIGINS=https://YOUR_DOMAIN` (no trailing slash!) and alphanumeric Mongo password. |
| Edited `default.conf` on VM but changes don't apply | Nginx wasn't reloaded | Run `docker exec oliveconnect-web nginx -t && docker exec oliveconnect-web nginx -s reload`. |
| Refreshing `/map` or `/farmer/orchards` gives `404 Not Found` | Missing SPA fallback rule | Verify `location / { try_files $uri $uri/ /index.html; }` is present at the bottom of `default.conf`. |
| Getting `HTTP 429` during normal testing | Rate limit triggered (`10r/m` on login or `20r/s` on API) | Wait 60 seconds (or temporarily increase `rate=` / `burst=` in `default.conf` and reload Nginx). |
