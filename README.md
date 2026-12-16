# 🍕 Manna Crust — Full-Stack Artisan Pizza Delivery Platform

<p align="center">
  <img src="https://img.shields.io/badge/Frontend-React%2018%20%7C%20Vite%208%20%7C%20Tailwind%20CSS-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 18 and Vite 8" />
  <img src="https://img.shields.io/badge/Backend-Node.js%2020%2B%20%7C%20Express%204-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js and Express 4" />
  <img src="https://img.shields.io/badge/Database-MongoDB%20%7C%20Mongoose%208-47A248?style=for-the-badge&logo=mongodb&logoColor=white" alt="MongoDB and Mongoose 8" />
  <img src="https://img.shields.io/badge/Tests-139%2F139%20Passing-2EA44F?style=for-the-badge&logo=jest&logoColor=white" alt="139 of 139 Tests Passing" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Edge%20Frontend-Cloudflare%20Workers%20Assets-F38020?style=flat-square&logo=cloudflare&logoColor=white" alt="Cloudflare Workers Static Assets" />
  <img src="https://img.shields.io/badge/Containers-Docker%20%26%20Compose-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker and Compose" />
  <img src="https://img.shields.io/badge/Payments-Chapa%20API%20(ETB)-7952B3?style=flat-square&logo=contactlesspayment&logoColor=white" alt="Chapa ETB Payments" />
  <img src="https://img.shields.io/badge/Auth-JWT%20httpOnly%20%7C%20Google%20OAuth%202.0-4285F4?style=flat-square&logo=google&logoColor=white" alt="JWT and Google OAuth 2.0" />
  <img src="https://img.shields.io/badge/CI-GitHub%20Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white" alt="GitHub Actions CI" />
</p>

**Manna Crust** is a decoupled full-stack pizza customization, ordering, and kitchen operations platform built with **React 18**, **Vite 8**, **Express 4**, and **MongoDB**. It features server-authoritative pricing in **Ethiopian Birr (ETB)**, **Chapa** payment verification with HMAC webhooks, **Google OAuth 2.0**, real-time order tracking, atomic inventory management, and automated low-stock alerting.

---

## Table of Contents

- [Architecture Overview](#-architecture-overview)
- [Core Capabilities & Production Hardening](#-core-capabilities--production-hardening)
- [Technology Stack](#-technology-stack)
- [Project Structure](#-project-structure)
- [API Reference Summary](#-api-reference-summary)
- [Environment Configuration](#-environment-configuration)
- [Local Development](#-local-development)
- [Production Deployment](#-production-deployment)
- [Testing, Linting & CI](#-testing-linting--ci)
- [License](#-license)

---

## 🏗 Architecture Overview

```mermaid
flowchart TB
    subgraph EdgeClient["Frontend SPA (client/ — Cloudflare Workers Static Assets / Vite)"]
        UI["Customer Portal & 4-Step Pizza Builder"]
        AdminUI["Admin Portal (/admin, Inventory & Orders)"]
        AxiosClient["Axios Client (withCredentials: true)"]
        Poller["Order Status Poller (5s Interval)"]
    end

    subgraph ApiServer["Express API Server (server/ — Node.js 20+)"]
        Security["Helmet CSP + CORS Allowlist + Rate Limiters + Request ID"]
        AuthCtrl["Auth Controller (JWT + Google OAuth 2.0)"]
        OptionsCtrl["Pizza Options Controller (Catalog & Stock Status)"]
        OrderCtrl["Order Controller (Authoritative ETB Pricing & Chapa Verify)"]
        AdminCtrl["Admin Controller (Inventory, Menu CRUD & Order Lifecycle)"]
        CronJob["node-cron Low-Stock Alert Job (Cooldown Protected)"]
    end

    subgraph DataLayer["MongoDB (Atlas / Replica Set rs0)"]
        Users[("Users")]
        Admins[("Admins")]
        PizzaOptions[("PizzaOptions")]
        Inventory[("InventoryItems")]
        Orders[("Orders")]
    end

    subgraph External["External Integrations"]
        Google["Google OAuth 2.0"]
        Chapa["Chapa Gateway (ETB)"]
        SMTP["SMTP Relay (Brevo / Nodemailer)"]
    end

    UI & AdminUI --> AxiosClient
    Poller --> AxiosClient
    AxiosClient -->|"HTTPS JSON + httpOnly Cookie"| Security
    Security --> AuthCtrl & OptionsCtrl & OrderCtrl & AdminCtrl

    AuthCtrl <--> Google
    AuthCtrl --> SMTP
    AuthCtrl <--> Users & Admins

    OptionsCtrl <--> PizzaOptions & Inventory

    OrderCtrl <--> Chapa
    OrderCtrl <--> Orders & Inventory

    AdminCtrl <--> Admins & Inventory & PizzaOptions & Orders
    CronJob -->|"Reads stock < threshold"| Inventory
    CronJob -->|"Sends alert emails"| SMTP
```

### Order, Payment & Atomic Fulfillment Flow

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    participant Client as React SPA (client/)
    participant API as Express API (server/)
    participant Chapa as Chapa API
    participant DB as MongoDB

    Customer->>Client: Sign in (Local JWT cookie or Google OAuth)
    Customer->>Client: Customize pizza (Base, Sauce, Cheese, Vegetables) & quantity
    Client->>API: POST /api/orders/create-order
    API->>DB: Authoritatively compute ETB total & verify ingredient stock
    API->>Chapa: POST /v1/transaction/initialize (ETB, tx_ref)
    Chapa-->>API: Hosted checkoutUrl
    API->>DB: Persist pending Order (paymentStatus: "pending")
    API-->>Client: Return checkoutUrl & txRef
    Client->>Chapa: Redirect customer to Chapa checkout
    Chapa-->>Client: Redirect back to /payment?tx_ref=...
    Client->>API: POST /api/orders/verify-payment { txRef }
    API->>Chapa: GET /v1/transaction/verify/:txRef
    Chapa-->>API: Transaction verified ("success")
    API->>DB: Atomically decrement inventory & mark order "paid" ("Order Received")
    API-->>Client: Confirmed order payload
    loop Every 5s until final state
        Client->>API: GET /api/orders/:orderId/status
        API-->>Client: Current orderStatus ("Order Received" -> "In Kitchen" -> "Sent to Delivery")
    end
```

---

## 🚀 Core Capabilities & Production Hardening

### Customer Experience
- **Authentication & Account Security:** Email/password registration with 6-digit Brevo SMTP verification codes, 6-digit verification code password resets (supporting both customers and administrators), and Google OAuth 2.0 / OpenID Connect login with deterministic verified-account linking.
- **Session Hardening:** Signed JWTs stored in `httpOnly` cookies with `tokenVersion` checks so logout immediately invalidates active tokens.
- **Interactive Pizza Builder:** 4-step guided builder across 5 crust bases, 5 sauces, 4 cheeses, and 7 optional vegetable toppings with live ETB subtotal calculation and multi-quantity checkout.
- **Resilient Chapa Checkout:** Server-authoritative ETB price calculation, Chapa hosted checkout integration, idempotent payment verification, and HMAC webhook signature verification (`req.rawBody`).
- **Real-Time Tracking:** Order history (`/orders`) and live tracking (`/orders/:id`) with 3-stage visual progress (`Order Received` → `In Kitchen` → `Sent to Delivery`).

### Operations & Admin Portal
- **Isolated Admin Portal:** Unlinked `/admin/login` portal backed by a dedicated `Admin` collection and strict `requireAdmin` middleware (`403` for customer sessions).
- **Inventory & Menu Management:** Real-time stock levels, configurable `lowStockThreshold` alerts, negative-value validation, and full CRUD for `PizzaOption` catalog items.
- **Order Lifecycle Guardrails:** Forward-only status progression blocking unpaid orders and invalid backwards transitions.
- **Automated Low-Stock Monitoring:** Singleton `node-cron` scheduler (`CRON_SCHEDULE`, default `*/30 * * * *`) with alert cooldown protection to prevent duplicate email spam.
- **Production Runtime Hardening:**
  - Startup fail-fast validation (`server/src/config/env.js`) enforcing strong `JWT_SECRET` (`>= 32` non-placeholder chars), `MONGO_URI`, and `CHAPA_SECRET_KEY` in production.
  - `helmet` Content Security Policy, proxy-aware `trust proxy` rate limiting (`authLimiter` & `apiLimiter`), correlation `X-Request-Id` headers, and structured JSON logs via `morgan` in production.
  - Readiness endpoint at `GET /health` reporting MongoDB connection state (`200` when connected, `503` when degraded) and graceful `SIGINT`/`SIGTERM` shutdown.

---

## 🛠 Technology Stack

| Layer | Technologies | Notes |
| :--- | :--- | :--- |
| **Frontend** | React 18, Vite 8, React Router v6, Tailwind CSS 3, Axios, Lucide React | SPA with `ErrorBoundary`, `BrowserRouter`, and Cloudflare Workers Static Assets support |
| **Backend** | Node.js 20+, Express 4, Mongoose 8, MongoDB | REST API with atomic inventory operations and transactional fallback support |
| **Security** | `jsonwebtoken`, `google-auth-library`, `bcryptjs`, `helmet`, `cors`, `express-rate-limit`, `express-validator` | `httpOnly` cookie sessions, CSP headers, input validation, and webhook HMAC verification |
| **Payments & Email** | Chapa API v1 (`ETB`), `nodemailer`, `node-cron` | Hosted checkout, webhook verification, SMTP verification/reset/alert emails |
| **Tooling & QA** | pnpm 10 (`client/`), npm (`server/`), Jest 30, Supertest 7, `mongodb-memory-server`, ESLint, Docker | Offline integration suite, CI workflow, and multi-stage container build |

---

## 📂 Project Structure

```text
.
├── .github/workflows/ci.yml        # GitHub Actions: server lint + tests, client build
├── Dockerfile                      # Multi-stage production image (builds client + runs server)
├── docker-compose.yml              # Full-stack app + MongoDB 7 replica set (rs0)
├── package.json                    # Root workspace scripts (dev, build, test, lint, seed)
├── scripts/
│   └── dev.js                      # Full-stack dev runner (Mongo check, port check, server + client)
├── client/                         # React 18 + Vite 8 frontend
│   ├── public/
│   │   ├── favicon.svg
│   │   └── images/options/         # Ingredient option SVG illustrations
│   ├── src/
│   │   ├── api/                    # axios.js, auth.api.js, pizza.api.js, orders.api.js, admin.api.js
│   │   ├── components/
│   │   │   ├── builder/            # BuilderStatus, OrderSummary, PizzaDetails, PizzaOptionCard
│   │   │   ├── common/             # ErrorBoundary, UI primitives (Logo, Button, Card, etc.)
│   │   │   ├── layout/             # AdminLayout, AuthShell, Footer, Navbar
│   │   │   └── orders/             # ActiveOrder, OrderCard, OrderScreenState, OrderStatusProgress
│   │   ├── context/                # AuthContext.jsx
│   │   ├── data/                   # mockData.js
│   │   ├── pages/                  # Home, Dashboard, PizzaBuilder, Checkout, Payment, MyOrders,
│   │   │                           # OrderTracking, Account, Login, Register, VerifyEmail,
│   │   │                           # ForgotPassword, ResetPassword, AccessState, NotFound,
│   │   │                           # AdminLogin, AdminOverview, AdminInventory, AdminOrders,
│   │   │                           # AdminMenu, AdminCustomers, AdminPayments, AdminSettings
│   │   ├── utils/                  # formatters.js
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── .env.example
│   ├── .mise.toml                  # Node 22 & pnpm 10.34.3 toolchain pins
│   ├── package.json
│   ├── pnpm-lock.yaml              # Frozen lockfile for Cloudflare/pnpm builds
│   ├── package-lock.json           # Lockfile used by CI / Docker npm ci
│   ├── vercel.json                 # SPA rewrite configuration for Vercel
│   ├── vite.config.ts
│   └── wrangler.jsonc              # Cloudflare Workers Static Assets configuration
└── server/                         # Express 4 + Mongoose 8 backend
    ├── src/
    │   ├── config/                 # constants.js, db.js, env.js
    │   ├── controllers/            # admin, auth, order, pizzaOptions
    │   ├── jobs/                   # lowStockCheck.js
    │   ├── middleware/             # auth, errorHandler, role, validate
    │   ├── models/                 # Admin, InventoryItem, Order, PizzaOption, User
    │   ├── routes/                 # admin, auth, order, pizzaOptions
    │   ├── scripts/                # seedAdmin.js, seedPizzaOptions.js, seedDemoOrder.js, startLocalMongo.js
    │   ├── services/               # email, googleAuth, inventory, payment
    │   ├── utils/                  # apiResponse, asyncHandler, generateToken, jwt
    │   └── app.js
    ├── tests/                      # 10 Jest suites (payment lifecycle, admin, auth, tracking, cron)
    ├── .env.example
    ├── package.json
    └── server.js
```

---

## 🔌 API Reference Summary

| Prefix | Endpoints | Access |
| :--- | :--- | :--- |
| **`/health`** | `GET /health` | Public readiness probe (DB connectivity & uptime) |
| **`/api/auth`** | `POST /register`, `POST /verify-code`, `POST /resend-code`, `GET/POST /verify-email`, `POST /login`, `POST /admin-login`, `POST /logout`, `POST /admin-logout`, `POST /forgot-password`, `POST /reset-password`, `GET /me`, `GET /google`, `GET /google/callback`, `POST /google` | Public / `requireAuth` |
| **`/api/pizza-options`** | `GET /`, `GET /:category` | Public |
| **`/api/orders`** | `POST /` (`/create-order`, `/create-chapa-order`), `POST /retry-payment`, `POST /verify-payment`, `GET /verify/:txRef`, `POST /chapa/webhook` (`/webhook`), `GET /my-orders`, `GET /:orderId/status` | `requireAuth` (Webhook via HMAC) |
| **`/api/admin`** | `GET /dashboard`, `GET /inventory`, `PATCH /inventory/:itemId`, `GET /orders`, `PATCH /orders/:orderId/status`, `GET /options`, `POST /options`, `PATCH /options/:optionId`, `DELETE /options/:optionId`, `GET /customers`, `GET /customers/:customerId`, `GET /payments`, `GET/PATCH /profile`, `PATCH /password` | `requireAuth` + `requireAdmin` |

---

## ⚙ Environment Configuration

### Backend ([`server/.env.example`](server/.env.example))
Copy `server/.env.example` to `server/.env` and configure values for your environment:

```dotenv
NODE_ENV=development
PORT=5001
MONGO_URI=mongodb://127.0.0.1:27017/manna-crust
CLIENT_ORIGIN=http://localhost:5173

# Auth / JWT (production requires >= 32 non-placeholder characters)
JWT_SECRET=replace_with_a_strong_random_secret_at_least_32_chars

# Google OAuth 2.0 (Customer & Linked Admin)
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_CALLBACK_URL=http://localhost:5001/api/auth/google/callback

# Payment (Chapa)
CHAPA_SECRET_KEY=...
CHAPA_WEBHOOK_SECRET=...
# Set COOKIE_SAMESITE=none in production when frontend and backend are on different domains
# COOKIE_SAMESITE=strict
# CHAPA_CALLBACK_URL=https://api.example.com/api/orders/chapa/webhook
# CHAPA_RETURN_URL=https://app.example.com/payment

# Email (Brevo SMTP) & Low-Stock Cron
EMAIL_HOST=smtp-relay.brevo.com
EMAIL_PORT=587
EMAIL_USER=...
EMAIL_PASS=...
EMAIL_FROM=orders@yourverifieddomain.com
ADMIN_EMAIL=aliechame07@gmail.com
ADMIN_ALERT_EMAIL=aliechame07@gmail.com
CRON_SCHEDULE=*/30 * * * *
LOW_STOCK_THRESHOLD=20
```

### Frontend ([`client/.env.example`](client/.env.example))
Copy `client/.env.example` to `client/.env`:

```dotenv
VITE_API_BASE_URL=/api
VITE_GOOGLE_CLIENT_ID=your_google_client_id_placeholder.apps.googleusercontent.com
VITE_PAYMENT_MODE=test
```

> [!IMPORTANT]
> When deploying the frontend separately (e.g., on Cloudflare Workers) from the Express backend, set `VITE_API_BASE_URL` at **build time** to your live backend `/api` URL (e.g. `https://api.example.com/api`), and set `CLIENT_ORIGIN` (single origin without trailing slash) and `COOKIE_SAMESITE=none` on the Express server.

---

## 💻 Local Development

### Prerequisites
- **Node.js:** `>= 20.19.0` or `>= 22.12.0` (Node 22/24 recommended)
- **Package Managers:** `npm` (for root/`server/`) and `pnpm@10.34.3` (for `client/`)
- **MongoDB:** Local MongoDB instance (or Atlas URI in `server/.env`)

### Quick Start (Full-Stack)
```bash
# Install dependencies for both server and client
npm run install:all

# Seed admin account & pizza ingredient catalog
npm run seed

# Start MongoDB (if local), Express API (port 5001), and Vite client (port 5173)
npm run dev
```

- **Frontend:** `http://localhost:5173`
- **Backend API:** `http://localhost:5001` (`GET /health`)

### Running Services Separately
```bash
# Backend
cd server && npm install && npm run dev

# Frontend
cd client && pnpm install --frozen-lockfile && pnpm run dev
```

---

## ☁ Production Deployment

### Option A: Split Deployment (Cloudflare Workers Static Assets + Node.js Host)

1. **Frontend on Cloudflare Workers** (configured via [`client/wrangler.jsonc`](client/wrangler.jsonc)):
   - **Root directory:** `/client`
   - **Build command:** `npm run build` (or `pnpm run build`)
   - **Deploy command:** `npx wrangler deploy`
   - **Build environment variables:**
     - `VITE_API_BASE_URL=https://<your-backend-domain>/api`
     - `VITE_GOOGLE_CLIENT_ID=<your-google-client-id>` (if using Google Sign-In)
     - `VITE_PAYMENT_MODE=live` or `test`
     - *(Optional toolchain pins)* `NODE_VERSION=22` (or `24.22.1`), `PNPM_VERSION=10.34.3`
   - SPA routes are served via `"not_found_handling": "single-page-application"` against `./dist`.

2. **Backend on a Node.js Host (Render, Railway, Fly.io, VPS, etc.):**
   - Run `npm ci --prefix server --omit=dev` and `node server/server.js` (or `npm start --prefix server`).
   - Configure production `MONGO_URI`, `JWT_SECRET` (`>= 32` chars), `CHAPA_SECRET_KEY`, `CHAPA_WEBHOOK_SECRET`, `CLIENT_ORIGIN` (your Worker URL), `SERVER_ORIGIN`, `COOKIE_SAMESITE=none`, `GOOGLE_CALLBACK_URL`, and SMTP variables.

### Option B: Docker & Docker Compose (Unified Container + MongoDB Replica Set)

The [`Dockerfile`](Dockerfile) builds `client/` and serves `client/dist` directly from Express on port `5001` with a built-in `/health` check, and [`docker-compose.yml`](docker-compose.yml) provisions a `mongo:7` replica set (`rs0`) alongside the app:

```bash
# Ensure server/.env is populated with production secrets
docker compose up -d --build
```

---

## 🧪 Testing, Linting & CI

The backend test suite runs offline using **Jest**, **Supertest**, and **MongoDB Memory Server**:

```bash
# Run all 8 backend test suites (139 tests)
npm test --prefix server

# Run ESLint (Airbnb Base, max-warnings 0)
npm run lint --prefix server

# Build frontend production bundle
pnpm --dir client install --frozen-lockfile
pnpm --dir client run build
```

Automated checks run on every push and pull request to `main` / `master` via [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

### Development Admin Seed Defaults
For local testing, `npm run seed` (`server/src/scripts/seedAdmin.js`) seeds an admin account at `/admin/login`:
- **Email:** `aliechame07@gmail.com` (override via `ADMIN_EMAIL`)
- **Password:** `Admin@123456` (override via `ADMIN_PASSWORD`)

> [!CAUTION]
> Always override `ADMIN_EMAIL` and `ADMIN_PASSWORD` (or create a dedicated production administrator) before running seed scripts against a live database.

---

## 📄 License

ISC License — Created by **Alemu Chamada**.
