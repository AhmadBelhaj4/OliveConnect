# OliveConnect — Full A-to-Z Team Master Guide (Architecture, Code Diffs, Security, Performance & Azure Deployment)

> **Purpose of this document:** A complete, beginner-friendly reference for **every member of the team** so anyone can read it from start to finish and understand **what was built, what exact code changed (Old vs. New), why each change was made, how every security & performance mechanism works, and how the live Azure server operates**.
>
> **Live Production URL:** `https://oliveconnect-sfax.denmarkeast.cloudapp.azure.com`
> **GitHub Repository:** `https://github.com/AhmadBelhaj4/OliveConnect` (branch `main`, commits `b6152e7` & `b0517d5`)

---

## Table of Contents
1. [A — The Big Picture: How Everything Fits Together](#1-a--the-big-picture-how-everything-fits-together)
   - [1.1 System Components](#11-system-components)
   - [1.2 Forward Proxy vs. Reverse Proxy (Exam / Oral Defense Explanation)](#12-forward-proxy-vs-reverse-proxy-exam--oral-defense-explanation)
   - [1.3 Request Lifecycle (What Happens When a User Opens the App)](#13-request-lifecycle-what-happens-when-a-user-opens-the-app)
2. [B — Exact Code Changes (File by File: Old Code vs. New Code + Why)](#2-b--exact-code-changes-file-by-file-old-code-vs-new-code--why)
   - [2.1 File 1: `.env.example`](#21-file-1-envexample)
   - [2.2 File 2: `infra/compose.prod.yaml`](#22-file-2-infracomposeprodyaml)
   - [2.3 File 3 (New): `infra/nginx/snippets/security-headers.conf`](#23-file-3-new-infranginxsnippetssecurity-headersconf)
   - [2.4 File 4 (New): `infra/nginx/snippets/proxy-common.conf`](#24-file-4-new-infranginxsnippetsproxy-commonconf)
   - [2.5 File 5: `infra/nginx/default.conf`](#25-file-5-infranginxdefaultconf)
3. [C — Security Measures Applied (7 Layers of Protection)](#3-c--security-measures-applied-7-layers-of-protection)
4. [D — Performance Measures Applied (5 Optimizations)](#4-d--performance-measures-applied-5-optimizations)
5. [E — What Was Configured on Azure & Ubuntu VM (Step by Step)](#5-e--what-was-configured-on-azure--ubuntu-vm-step-by-step)
   - [5.1 Azure Cloud Configuration (Portal)](#51-azure-cloud-configuration-portal)
   - [5.2 Ubuntu Server Preparation](#52-ubuntu-server-preparation)
   - [5.3 Production Secrets (`.env` on the VM)](#53-production-secrets-env-on-the-vm)
   - [5.4 Docker Build, Database Seed, HTTPS Certificate & Launch Order](#54-docker-build-database-seed-https-certificate--launch-order)
   - [5.5 Automated Daily MongoDB Backups](#55-automated-daily-mongodb-backups)
6. [F — Live Verification Results (Real Tests Executed Against Azure)](#6-f--live-verification-results-real-tests-executed-against-azure)
7. [G — Team Operations & Maintenance Cheat Sheet](#7-g--team-operations--maintenance-cheat-sheet)
8. [H — Oral Defense / Professor Q&A Preparation](#8-h--oral-defense--professor-qa-preparation)

---

## 1. A — The Big Picture: How Everything Fits Together

### 1.1 System Components

OliveConnect runs on a single **Azure Virtual Machine (`vm-oliveconnect`)** running **Ubuntu 24.04 LTS**, orchestrated by **Docker Compose** (`infra/compose.prod.yaml`). Instead of installing Java, Node.js, MongoDB, Redis, and Nginx directly onto Ubuntu (which causes version conflicts), each service runs inside an isolated container:

| Container Name | Technology | Role | Reachable from Internet? |
|---|---|---|---|
| `oliveconnect-web` | **Nginx 1.27** + React static build | Public gateway / Reverse Proxy, serves HTML/JS/CSS, handles HTTPS | **YES** (ports `80` & `443` only) |
| `oliveconnect-backend` | **Spring Boot 3.4.2** (Java 21) | REST API (`/api/v1/...`), JWT auth, business logic | **NO** (internal Docker port `8080` only) |
| `oliveconnect-mongodb` | **MongoDB 8.0** | Primary database (GeoJSON 2dsphere orchards, tours, users, alerts) | **NO** (internal Docker port `27017` only) |
| `oliveconnect-redis` | **Redis 7.4** | Fast in-memory cache + login rate-limit counters | **NO** (internal Docker port `6379` only) |

```
Internet (Phone / Laptop)
        │
        │  HTTPS (Port 443, encrypted TLS 1.2/1.3)
        ▼
┌────────────────────────────── Azure Firewall (NSG) ──────────────────────────────┐
│  ONLY Ports 22 (SSH), 80 (HTTP -> 301 redirect), 443 (HTTPS) allowed             │
│  Ports 8080, 27017, 6379 are BLOCKED                                             │
└───────────────────────────────────────┬──────────────────────────────────────────┘
                                        ▼
┌─────────────────────────── Docker Private Network ───────────────────────────────┐
│                                                                                  │
│  [ oliveconnect-web (Nginx) ]                                                    │
│     ├── Static files (/ , /assets/*) ──▶ Served directly from /usr/share/nginx/html
│     └── API requests (/api/*)        ──▶ Proxied over HTTP to backend:8080       │
│                                              │                                   │
│                                              ├──▶ mongodb:27017                  │
│                                              └──▶ redis:6379                     │
└──────────────────────────────────────────────────────────────────────────────────┘
```

### 1.2 Forward Proxy vs. Reverse Proxy (Exam / Oral Defense Explanation)

- **Forward Proxy:** Sits on the **client's side** (e.g., inside a school/company network or VPN). It forwards requests from internal users out to the internet and **hides the client's identity** from external websites.
- **Reverse Proxy (what Nginx does here):** Sits on the **server's side**, right in front of our backend services. Clients on the internet only ever talk to Nginx (`https://oliveconnect-sfax.denmarkeast.cloudapp.azure.com`). They never see or reach Spring Boot (`8080`), MongoDB (`27017`), or Redis (`6379`).
- **Why we put Nginx in front instead of exposing Spring Boot directly:**
  1. **Single public entry point:** Only one port (`443`) needs HTTPS certificates.
  2. **Offloads heavy work:** Nginx serves static React files (JS, CSS, images) directly in C much faster than Tomcat/Java, and handles gzip compression + caching.
  3. **Security barrier:** Nginx stops brute-force floods (`limit_req`), blocks `.env` / `/swagger-ui` / `/actuator`, hides server versions, and adds security headers before a bad request even touches Java.

### 1.3 Request Lifecycle (What Happens When a User Opens the App)

1. User types `http://oliveconnect-sfax.denmarkeast.cloudapp.azure.com` → Nginx on port `80` replies `301 Moved Permanently` to `https://...`.
2. Browser connects on port `443` using **TLS 1.2/1.3** (Let's Encrypt certificate) + **HTTP/2**.
3. Browser requests `/` → Nginx serves `/usr/share/nginx/html/index.html` with `Cache-Control: no-cache` (so users always get the latest deployment).
4. `index.html` tells the browser to fetch `/assets/index-BpKAawSv.js` and CSS → Nginx compresses them with **Gzip** (`~1.4 MB` shrinks to `~403 KB`) and sends `Cache-Control: public, immutable` (`1 year`) so repeat visits are instant.
5. User clicks **Connexion** → React sends `POST /api/v1/auth/login` → Nginx checks `login_zone` rate limit (`10 req/min`), overwrites `X-Forwarded-For` with the real IP, and forwards to `http://backend:8080/api/v1/auth/login` over an existing **keepalive** socket.

---

## 2. B — Exact Code Changes (File by File: Old Code vs. New Code + Why)

Every production configuration change made between commit `0e20f01` and `b0517d5` is shown below word-for-word.

---

### 2.1 File 1: `.env.example`

**Path:** `OliveConnect/.env.example`

#### Old Code
```dotenv
MONGO_ROOT_USERNAME=oliveconnect
MONGO_ROOT_PASSWORD=change-me-strong-password
JWT_SECRET=PtvfsATs53kuMxWNH4kZ3jPyojHoNSs1rumISO5QWYoGamfC/JRMpnvf+Naq1ofp
CORS_ALLOWED_ORIGINS=http://localhost,http://localhost:5173
```

#### New Code
```dotenv
MONGO_ROOT_USERNAME=oliveconnect
MONGO_ROOT_PASSWORD=change-me-strong-alphanumeric-password
JWT_SECRET=change-me-with-at-least-32-random-characters
CORS_ALLOWED_ORIGINS=https://oliveconnect-sfax.denmarkeast.cloudapp.azure.com
```

#### Why & How This Was Changed
1. **Removed real-looking `JWT_SECRET` from Git:** `.env.example` is committed to a public GitHub repo. Anyone who knows `JWT_SECRET` can forge valid `ADMIN` JWT tokens. Replacing it with a placeholder ensures the template stays safe, while the live `.env` on the Azure VM (ignored by `.gitignore`) gets a unique 48-byte random secret generated with `openssl rand -base64 48`.
2. **Alphanumeric password guidance:** `compose.prod.yaml` injects `${MONGO_ROOT_PASSWORD}` directly into `mongodb://${MONGO_ROOT_USERNAME}:${MONGO_ROOT_PASSWORD}@mongodb:27017/...`. Characters like `@`, `:`, `/`, `#`, `?` break URI parsing unless URL-encoded, so reminding the team to use alphanumeric characters prevents MongoDB connection crashes.
3. **Production CORS origin:** Spring Security's `SecurityConfig.java` reads `CORS_ALLOWED_ORIGINS`. Setting it to `https://oliveconnect-sfax.denmarkeast.cloudapp.azure.com` ensures browsers allow requests from our HTTPS domain and block unauthorized third-party sites.

---

### 2.2 File 2: `infra/compose.prod.yaml`

**Path:** `OliveConnect/infra/compose.prod.yaml` (lines 55–72)

#### Old Code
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
```

#### New Code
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

#### Why & How This Was Changed
1. **Added `"443:443"`:** Previously, `web` only listened on port `80` (unencrypted HTTP). Exposing `443:443` enables HTTPS traffic.
2. **Mounted `default.conf` and `snippets/` with `:ro` (read-only):**
   - Because `default.conf` and `snippets/` are bind-mounted from the host VM, we can tweak Nginx rules on the VM and reload Nginx in 1 second (`docker exec oliveconnect-web nginx -s reload`) **without rebuilding the entire React/Node Docker image**.
   - `:ro` ensures that even if the Nginx container were ever compromised, it cannot overwrite its own config files or certificates.
3. **Mounted `/etc/letsencrypt:/etc/letsencrypt:ro`:**
   - Inside `/etc/letsencrypt/live/<domain>/`, Certbot stores symlinks (`fullchain.pem -> ../../archive/<domain>/fullchain1.pem`). Mounting the whole `/etc/letsencrypt` parent folder (instead of just `/live/`) guarantees symlinks resolve inside the container AND automatic renewals work seamlessly.
4. **Databases & Backend stay hidden:** `mongodb`, `redis`, and `backend` deliberately have **no `ports:` section** — they are reachable *only* by container name over Docker's private bridge network (`oliveconnect-prod_default`).

---

### 2.3 File 3 (New): `infra/nginx/snippets/security-headers.conf`

**Path:** `OliveConnect/infra/nginx/snippets/security-headers.conf`

#### New Code
```nginx
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "SAMEORIGIN" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header Permissions-Policy "geolocation=(self), camera=(), microphone=()" always;
```

#### Why This File Exists (Crucial Nginx Gotcha!)
In Nginx, **`add_header` inheritance is all-or-nothing**:
If you put `add_header X-Frame-Options ...` in the outer `server { ... }` block, and then inside `location /assets/` you add `add_header Cache-Control "public, immutable";`, **Nginx silently drops ALL headers from the outer `server` block** for `/assets/`!
Putting all 5 security headers into a reusable snippet and including `include /etc/nginx/snippets/security-headers.conf;` inside every `location` that defines its own `add_header` guarantees **100% of responses** carry all security headers, even `403`/`404` responses (thanks to the `always` keyword).

What each header does:
- `X-Content-Type-Options "nosniff"`: Stops browsers from guessing ("MIME-sniffing") a file's type (prevents executing a malicious text/image upload as JavaScript).
- `X-Frame-Options "SAMEORIGIN"`: Prevents external websites from embedding OliveConnect inside an invisible `<iframe>` (**anti-clickjacking**).
- `Referrer-Policy "strict-origin-when-cross-origin"`: Never leaks full internal URLs/tokens in the `Referer` header when clicking external links.
- `Strict-Transport-Security "max-age=31536000; includeSubDomains"` (**HSTS**): Forces browsers to **only** connect over HTTPS for 1 full year (31,536,000 seconds), blocking SSL-stripping / downgrade attacks.
- `Permissions-Policy "geolocation=(self), camera=(), microphone=()"`: Explicitly allows GPS geolocation *only* on our own site (needed for the **"Ma position"** button when farmers create orchards) while blocking camera and microphone access completely.

---

### 2.4 File 4 (New): `infra/nginx/snippets/proxy-common.conf`

**Path:** `OliveConnect/infra/nginx/snippets/proxy-common.conf`

#### New Code
```nginx
proxy_http_version 1.1;
proxy_set_header Connection "";
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Forwarded-Proto $scheme;
```

#### Why & How This Works
1. **`proxy_http_version 1.1;` + `proxy_set_header Connection "";`**
   - By default, Nginx talks to upstreams using HTTP/1.0 with `Connection: close` (destroying the TCP connection after every single API call). Setting HTTP/1.1 and clearing `Connection` allows Nginx's `upstream backend_app { keepalive 16; }` pool to **reuse existing TCP sockets** to Spring Boot.
2. **`proxy_set_header Host $host;`**
   - Passes the real public domain (`oliveconnect-sfax.denmarkeast.cloudapp.azure.com`) to Tomcat/Spring Boot. *(Without this, proxying to `upstream backend_app` sends `Host: backend_app`, and Tomcat rejects hostnames containing `_` with HTTP `400 Bad Request` — which we caught live on `/actuator/health` and fixed in commit `b0517d5`!)*
3. **`proxy_set_header X-Forwarded-For $remote_addr;` (Security Fix!)**
   - Old `default.conf` had `$proxy_add_x_forwarded_for`, which **appends** to whatever `X-Forwarded-For` header the client sent.
   - Because `backend/.../AuthController.java` reads `httpReq.getHeader("X-Forwarded-For")` for `LoginRateLimiter`, an attacker could send a fake header (`X-Forwarded-For: 1.2.3.4`) on every attempt and completely bypass the login lock!
   - Replacing it with `$remote_addr` **overwrites** any client-supplied header with the true network IP seen by Nginx.
4. **`proxy_set_header X-Forwarded-Proto $scheme;`**
   - Tells Spring Boot the user actually connected over `https`, even though Nginx→Spring inside Docker uses `http`.

---

### 2.5 File 5: `infra/nginx/default.conf`

**Path:** `OliveConnect/infra/nginx/default.conf`

#### Old Code (41 lines — Basic HTTP only, no security or performance rules)
```nginx
server {
    listen 80;
    server_name _;

    # Taille max alignée avec Spring multipart (5 Mo, A15)
    client_max_body_size 6M;

    # En-têtes de sécurité de base
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    # Build statique React (SPA : try_files renvoie index.html pour React Router)
    root /usr/share/nginx/html;
    index index.html;

    location /api/ {
        proxy_pass http://backend:8080/api/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /actuator/health {
        proxy_pass http://backend:8080/actuator/health;
    }

    location /swagger-ui/ {
        proxy_pass http://backend:8080/swagger-ui/;
    }

    location /v3/api-docs {
        proxy_pass http://backend:8080/v3/api-docs;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

#### New Code (114 lines — Hardened HTTPS + Rate Limiting + Caching + Compression)
```nginx
# ==============================================================================
# OliveConnect Nginx Reverse Proxy Configuration
# ==============================================================================

server_tokens off;
limit_req_status 429;
limit_req_zone $binary_remote_addr zone=login_zone:10m rate=10r/m;
limit_req_zone $binary_remote_addr zone=api_zone:10m   rate=20r/s;

proxy_cache_path /var/cache/nginx/map levels=1:2 keys_zone=map_cache:10m
                 max_size=50m inactive=5m use_temp_path=off;

gzip on;
gzip_comp_level 5;
gzip_min_length 256;
gzip_vary on;
gzip_proxied any;
gzip_types text/plain text/css application/json application/javascript
           text/xml image/svg+xml;

upstream backend_app {
    server backend:8080;
    keepalive 16;
}

# ----- HTTP -> HTTPS redirect -----
server {
    listen 80;
    server_name oliveconnect-sfax.denmarkeast.cloudapp.azure.com;
    return 301 https://$host$request_uri;
}

# ----- HTTPS -----
server {
    listen 443 ssl;
    http2 on;
    server_name oliveconnect-sfax.denmarkeast.cloudapp.azure.com;

    ssl_certificate     /etc/letsencrypt/live/oliveconnect-sfax.denmarkeast.cloudapp.azure.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/oliveconnect-sfax.denmarkeast.cloudapp.azure.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 1d;
    ssl_session_tickets off;

    client_max_body_size 6M;
    client_header_timeout 10s;
    client_body_timeout 10s;

    include /etc/nginx/snippets/security-headers.conf;

    root /usr/share/nginx/html;
    index index.html;

    # Block hidden files & sensitive extensions
    location ~ /\. { deny all; }
    location ~* \.(env|git|log|sql|bak|ya?ml|map)$ { deny all; }

    # Hide Swagger docs & internal Actuator metrics publicly
    location ~ ^/(swagger-ui|v3/api-docs) { return 404; }
    location = /actuator/health {
        include /etc/nginx/snippets/proxy-common.conf;
        proxy_pass http://backend_app;
        access_log off;
    }
    location /actuator/ { return 404; }

    # Login endpoint: strict rate limit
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
        proxy_cache_bypass $http_authorization;
        proxy_no_cache     $http_authorization;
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

    # Static assets hashed by Vite: 1-year immutable cache
    location /assets/ {
        expires 1y;
        include /etc/nginx/snippets/security-headers.conf;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    # index.html must never be cached
    location = /index.html {
        include /etc/nginx/snippets/security-headers.conf;
        add_header Cache-Control "no-cache";
    }

    # SPA fallback for React Router
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

#### Key Differences Explained
- **Old `default.conf` exposed `/swagger-ui/` and `/v3/api-docs` publicly**, making it trivial for an attacker to discover every endpoint and DTO! The new config returns `404` for both, and blocks `/actuator/*` except `/actuator/health`.
- **Map Micro-Cache (`proxy_ignore_headers Cache-Control Expires;`):** Spring Security adds `Cache-Control: no-cache, no-store, max-age=0` to every API JSON response by default. Without `proxy_ignore_headers`, Nginx obeyed Spring and refused to cache (`/api/v1/orchards/map` always returned `MISS`). Ignoring those two upstream headers *only* on `/api/v1/orchards/map` AND bypassing/skipping cache whenever an `Authorization` header is present (`proxy_cache_bypass $http_authorization; proxy_no_cache $http_authorization;`) lets anonymous map traffic hit cache in < 2 ms without ever mixing logged-in users' data!

---

## 3. C — Security Measures Applied (7 Layers of Protection)

The professor's PDF requires **at least 3 security measures**. We implemented and verified **7**:

| # | Security Measure | Exact Directive / Config | Threat Prevented |
|---|---|---|---|
| **1** | **HTTPS Encryption + TLS 1.2/1.3 Only + HTTP→HTTPS 301** | `listen 443 ssl;`, `ssl_protocols TLSv1.2 TLSv1.3;`, `return 301 https://$host$request_uri;` | Protects JWT tokens, passwords, and farmer data from eavesdropping (MITM / Wi-Fi sniffing) and blocks obsolete vulnerable protocols (SSLv3, TLS 1.0/1.1). |
| **2** | **HTTP Rate Limiting + Anti-IP-Spoofing** | `limit_req_zone ... zone=login_zone:10m rate=10r/m;` (`burst=5`), `zone=api_zone:10m rate=20r/s;` (`burst=40`), `limit_req_status 429;`, `proxy_set_header X-Forwarded-For $remote_addr;` | Blocks brute-force password guessing on `/api/v1/auth/login` and HTTP DoS floods on `/api/`, returning `429 Too Many Requests` instead of letting requests crash Java/MongoDB. |
| **3** | **Server Signature Masking** | `server_tokens off;` | Removes the Nginx version (`1.27.x`) from `Server:` HTTP headers and error pages so automated scanners cannot easily match known CVEs to a specific version. |
| **4** | **HTTP Security Headers (5 Headers)** | `snippets/security-headers.conf` (`Strict-Transport-Security`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) | Protects against clickjacking, MIME confusion attacks, SSL stripping/downgrades, referrer data leaks, and unauthorized browser hardware access. |
| **5** | **Hidden & Sensitive File Blocking** | `location ~ /\. { deny all; }` and `location ~* \.(env\|git\|log\|sql\|bak\|ya?ml\|map)$ { deny all; }` | Immediately rejects (`403 Forbidden`) requests probing for leaked `.env` secrets, `.git` history, database dumps, or JS source maps. |
| **6** | **Attack-Surface Reduction (Swagger & Actuator Hidden)** | `location ~ ^/(swagger-ui\|v3/api-docs) { return 404; }`, `location /actuator/ { return 404; }` (only `/actuator/health` kept) | Hides full API documentation and JVM internals/metrics from public reconnaissance. |
| **7** | **Network & Payload Hardening (NSG + Docker Isolation + Timeouts)** | Azure NSG allows only `22/80/443`; `mongodb`/`redis`/`backend` publish 0 ports; `client_max_body_size 6M;`, `client_header_timeout 10s;`, `client_body_timeout 10s;` | Guarantees databases and Spring Boot cannot be reached directly from the internet, prevents oversized file upload crashes, and mitigates Slowloris connection-exhaustion attacks. |

---

## 4. D — Performance Measures Applied (5 Optimizations)

The professor's PDF requires **at least 3 performance measures**. We implemented and verified **5**:

| # | Performance Measure | Exact Directive | How It Improves Performance |
|---|---|---|---|
| **1** | **HTTP Gzip Compression** | `gzip on; gzip_comp_level 5; gzip_min_length 256; gzip_vary on; gzip_proxied any;` + MIME types (`json`, `js`, `css`, `svg`, etc.) | Compresses text payloads on the fly before sending over mobile/4G networks. Our React bundle (`index-BpKAawSv.js`) shrinks from **`1,397 KB` uncompressed down to `403 KB` (~71% bandwidth saved)**, and GeoJSON orchard responses compress dramatically too. |
| **2** | **1-Year Immutable Browser Cache on Hashed Assets (`no-cache` on `index.html`)** | `location /assets/ { expires 1y; add_header Cache-Control "public, immutable"; }` + `location = /index.html { add_header Cache-Control "no-cache"; }` | Vite injects content hashes into asset filenames (`index-BpKAawSv.js`). Returning visitors load JS/CSS/images straight from local browser disk/memory with **0 network downloads**, while `no-cache` on `index.html` guarantees users still get new updates immediately whenever we deploy! |
| **3** | **HTTP/2 Protocol** | `http2 on;` | Replaces HTTP/1.1's sequential head-of-line bottleneck with multiplexed binary streams over a single TLS connection — CSS, JS chunks, images, and API calls download in parallel without opening extra TCP connections. |
| **4** | **Upstream Keepalive Connection Pooling** | `upstream backend_app { server backend:8080; keepalive 16; }` + `proxy_http_version 1.1; proxy_set_header Connection "";` | Keeps up to 16 warm TCP sockets open between Nginx and Spring Boot (Tomcat) instead of performing a new TCP handshake + teardown on every single API request, cutting internal latency and CPU overhead. |
| **5** | **Public Map API Micro-Cache (`proxy_cache`)** | `proxy_cache_path /var/cache/nginx/map ...` + `proxy_cache map_cache; proxy_cache_valid 200 30s;` (bypassed when `Authorization` header is present) | Caches anonymous `GET /api/v1/orchards/map` GeoJSON responses in Nginx RAM/disk for 30 seconds. Under heavy visitor load on the public map, repeat requests return `X-Cache-Status: HIT` in **< 2 ms** without touching Spring Boot or MongoDB! |

---

## 5. E — What Was Configured on Azure & Ubuntu VM (Step by Step)

### 5.1 Azure Cloud Configuration (Portal)
1. **Virtual Machine (`vm-oliveconnect`):**
   - Resource Group: `rg-oliveconnect`, Region: **Denmark East**
   - OS: **Ubuntu Server 24.04 LTS - x64 Gen2**
   - Size: **2 vCPUs, 7.7 GiB RAM** (plenty for parallel Maven & Vite builds)
   - Authentication: SSH public/private key (`oliveconnect_key.pem`, user `azureuser`)
2. **Networking & DNS:**
   - Static Public IP: **`9.205.17.80`**
   - Azure DNS Label: **`oliveconnect-sfax.denmarkeast.cloudapp.azure.com`**
   - Inbound NSG Firewall Rules: **ONLY ports `22` (SSH), `80` (HTTP), and `443` (HTTPS)** allowed. Ports `8080`, `8085`, `27017`, `6379` remain blocked.

### 5.2 Ubuntu Server Preparation
1. Updated Ubuntu packages (`apt-get update && apt-get upgrade`).
2. Created a **2 GB Swap file** (`/swapfile`, persisted in `/etc/fstab`) as safety headroom for memory spikes during Docker builds.
3. Installed **Docker Engine `29.10.1`**, **Docker Compose `v5.8.1`**, **Certbot `2.9.0`**, and **Git**, and added `azureuser` to the `docker` group.
4. Cloned `https://github.com/AhmadBelhaj4/OliveConnect.git` into **`/opt/oliveconnect`**.

### 5.3 Production Secrets (`.env` on the VM)
Created `/opt/oliveconnect/.env` (never tracked by Git) containing:
- `MONGO_ROOT_USERNAME=oliveconnect`
- `MONGO_ROOT_PASSWORD=<32-char random hex via openssl rand -hex 16>`
- `JWT_SECRET=<64-char base64 secret via openssl rand -base64 48>`
- `CORS_ALLOWED_ORIGINS=https://oliveconnect-sfax.denmarkeast.cloudapp.azure.com`

### 5.4 Docker Build, Database Seed, HTTPS Certificate & Launch Order
1. Started `mongodb` and `redis` and waited for healthchecks (`(healthy)`).
2. Built `backend` (multi-stage Maven + Eclipse Temurin JRE 21 Alpine) and `web` (multi-stage Node 22 Vite build + Nginx 1.27 Alpine).
3. Ran the one-off database seeder (`--seed --farmers=20`) which populated:
   **`Seed terminé : 25 comptes, 40 vergers, 20 demandes.`**
4. Started `oliveconnect-backend` persistently until `(healthy)`.
5. Issued the Let's Encrypt TLS certificate while port `80` was free using `certbot certonly --standalone` with `--pre-hook "docker stop oliveconnect-web || true"` and `--post-hook "docker start oliveconnect-web || true"`.
6. Started `oliveconnect-web` on ports `80` & `443` and verified `sudo certbot renew --dry-run --no-random-sleep-on-renew` succeeded.

### 5.5 Automated Daily MongoDB Backups
- Made `/opt/oliveconnect/infra/scripts/backup-mongo.sh` executable (`chmod +x`).
- Verified manual execution produced `/opt/oliveconnect/backups/oliveconnect-20261202T180303Z.archive.gz` (compressed `mongodump` archive with 7-day retention).
- Scheduled automatic execution every night at `02:00` in `crontab`:
  `0 2 * * * /opt/oliveconnect/infra/scripts/backup-mongo.sh >> /var/log/oliveconnect-backup.log 2>&1`

---

## 6. F — Live Verification Results (Real Tests Executed Against Azure)

All checks below were executed directly from Windows PowerShell against `https://oliveconnect-sfax.denmarkeast.cloudapp.azure.com` after the final deployment:

| Check | Command Used | Observed Result |
|---|---|---|
| **HTTP → HTTPS Redirect** | `curl.exe -sI http://oliveconnect-sfax.denmarkeast.cloudapp.azure.com` | `HTTP/1.1 301 Moved Permanently` → `Location: https://oliveconnect-sfax.denmarkeast.cloudapp.azure.com/` |
| **Hidden Server Signature** | `curl.exe -sI https://oliveconnect-sfax.denmarkeast.cloudapp.azure.com` | `Server: nginx` (no version number) |
| **Security Headers** | Same command | `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy` all present |
| **Blocked Paths** | `curl.exe` to `/.env`, `/swagger-ui/index.html`, `/actuator/metrics` | `/.env` → **`403`**, `/swagger-ui/index.html` → **`404`**, `/actuator/metrics` → **`404`** |
| **Health Endpoint** | `curl.exe` to `/actuator/health` | **`200`** |
| **Public Map Micro-Cache** | Two consecutive `curl.exe -sI .../api/v1/orchards/map?bbox=10.5,34.5,11,35` | 1st call: `X-Cache-Status: MISS` → 2nd call: **`X-Cache-Status: HIT`** |
| **Gzip + Asset Caching** | `curl.exe -sI -H "Accept-Encoding: gzip" .../assets/index-BpKAawSv.js` | **`Content-Encoding: gzip`**, `Cache-Control: public, immutable`, `Expires: Thu, 02 Dec 2027` |
| **Login + Rate Limit** | Valid login, then 10 rapid wrong-password logins | Valid login → **`200`**; burst → **`401 401 401 401 401 429 429 429 429 429`** |
| **Certbot Auto-Renewal** | `sudo certbot renew --dry-run --no-random-sleep-on-renew` | `Congratulations, all simulated renewals succeeded` (pre-hook/post-hook verified) |

---

## 7. G — Team Operations & Maintenance Cheat Sheet

### Connect to the Azure VM (from PowerShell)
```powershell
ssh -i "C:\Users\USER\Downloads\oliveconnect_key.pem" azureuser@oliveconnect-sfax.denmarkeast.cloudapp.azure.com
```

### Check Container Status & Logs (on the VM)
```bash
cd /opt/oliveconnect
docker compose -f infra/compose.prod.yaml --env-file .env ps
docker logs -f oliveconnect-web --tail 50
docker logs -f oliveconnect-backend --tail 50
```

### Deploy Code Updates After Pushing to GitHub
```bash
cd /opt/oliveconnect
git pull origin main
docker compose -f infra/compose.prod.yaml --env-file .env up -d --build
```
*(If you **only** edited Nginx config files, reload Nginx in 1 second with no rebuild:)*
```bash
docker exec oliveconnect-web nginx -t && docker exec oliveconnect-web nginx -s reload
```

### Run an On-Demand Database Backup
```bash
/opt/oliveconnect/infra/scripts/backup-mongo.sh
ls -lh /opt/oliveconnect/backups/
```

---

## 8. H — Oral Defense / Professor Q&A Preparation

1. **"Why use Nginx in front of Spring Boot when Tomcat already serves HTTP?"**
   - Spring Boot/Tomcat isn't tuned for TLS termination, static file caching, micro-caching GeoJSON, or edge rate-limiting. Nginx handles static files, gzip, HTTP/2, TLS 1.2/1.3, header hardening, and rate limiting at the perimeter before bad traffic ever reaches the JVM.
2. **"Why didn't you open port 8080 or 27017 in Azure?"**
   - Opening `27017` exposes MongoDB directly to brute-force/ransomware bots; opening `8080` lets attackers bypass Nginx's HTTPS, rate limiter, and Swagger/Actuator blocks (`defense in depth`). Only Nginx needs public ports (`80`/`443`), and internal communication stays inside Docker's private bridge network.
3. **"How did you prevent `X-Forwarded-For` spoofing?"**
   - In `proxy-common.conf`, we used `proxy_set_header X-Forwarded-For $remote_addr;` instead of `$proxy_add_x_forwarded_for`. Overwriting the header guarantees an attacker cannot inject a fake IP to fool Spring Boot's `LoginRateLimiter`.
4. **"Why did you put `security-headers.conf` inside `/assets/` and `/api/v1/orchards/map` too?"**
   - Because in Nginx, defining `add_header` inside a `location` block overrides and wipes out `add_header` directives from the parent `server` block. Re-including the snippet preserves HSTS, `X-Frame-Options`, `nosniff`, etc. on every route.
5. **"Why is `index.html` set to `no-cache` while `/assets/*.js` is cached for 1 year?"**
   - Vite generates unique content hashes in asset filenames (`index-BpKAawSv.js`). Whenever we redeploy, the hash changes, so old JS files can safely stay cached for 1 year (`immutable`). Keeping `index.html` on `no-cache` ensures browsers check for the updated HTML pointing to the new hashed JS filename.
6. **"Why did `/api/v1/orchards/map` bypass cache when `Authorization` is sent?"**
   - Public visitors all see the same public orchards, so a 30-second micro-cache saves MongoDB geo-queries. Logged-in users send a JWT in `Authorization`, so `proxy_cache_bypass` and `proxy_no_cache` ensure authenticated requests never serve or overwrite the shared anonymous cache.
7. **"What is a known limitation of this setup?"**
   - IP-based `limit_req` (`$binary_remote_addr`) counts requests per public IP, meaning multiple students or farmers behind one shared mobile carrier NAT or university Wi-Fi share the same quota (`10 req/min` on login, `20 req/s` on API).
