# Real-Time Orders — DB Change Notifications via SSE

A backend service that pushes PostgreSQL table changes to clients **instantly**, without polling. Uses PostgreSQL's native `LISTEN/NOTIFY` mechanism paired with **Server-Sent Events (SSE)** to propagate inserts, updates, and deletes to every connected client in real time.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        PostgreSQL                               │
│                                                                 │
│   orders table  ──►  TRIGGER  ──►  pg_notify('orders_updates') │
└─────────────────────────────┬───────────────────────────────────┘
                              │  NOTIFY (JSON payload)
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                     Node.js Backend                             │
│                                                                 │
│  Dedicated pg.Client  ──►  LISTEN  ──►  SseManager.broadcast() │
│                                                                 │
│  Express REST API  (/api/orders)  ──►  CRUD on DB              │
│  SSE Endpoint      (/events)      ──►  push to clients         │
└─────────────────────────┬───────────────────────────────────────┘
                          │  text/event-stream (HTTP long-lived)
           ┌──────────────┼──────────────┐
           ▼              ▼              ▼
      Browser         CLI Client    Any SSE client
    (dashboard)      (cli.js)      (curl, etc.)
```

### Why this approach?

| Option | How it works | Problem |
|---|---|---|
| **Polling** | Client asks "any changes?" every N seconds | Wasteful, high latency, hammers DB |
| **WebSockets** | Full-duplex persistent socket | Overkill for server→client only; complex infra |
| **SSE (chosen)** | HTTP/1.1 long-lived response, server pushes events | Simple, native browser support, auto-reconnects, works through proxies |
| **Kafka / message queue** | Pub-sub middleware | Great at scale, but heavy setup for this scope |

**PostgreSQL `LISTEN/NOTIFY`** is the right tool for DB-level change detection because:
- It's built into Postgres — no extra infrastructure (Debezium, Kafka, etc.)
- Triggers fire transactionally — you cannot miss a change
- Payload is JSON, so full row data travels with the notification
- A single dedicated connection can listen for all table changes

**SSE** is chosen over WebSockets because:
- The data flow is one-directional: DB → server → clients
- SSE is natively supported in all modern browsers with `EventSource`
- SSE reconnects automatically on failure
- It works over standard HTTP/1.1 — no protocol upgrade, no special proxy config

---

## Project Structure

```
realtime-orders/
├── backend/
│   ├── server.js          # Express app + SSE endpoint
│   ├── db.js              # pg Pool + dedicated LISTEN client
│   ├── sseManager.js      # Client registry + broadcast
│   ├── setup.js           # Creates table + trigger (run once)
│   ├── seed.js            # Inserts sample data
│   ├── routes/
│   │   └── orders.js      # GET / POST / PATCH / DELETE
│   ├── public/
│   │   └── index.html     # Browser dashboard (served statically)
│   ├── package.json
│   └── .env.example
└── client/
    └── cli.js             # Terminal SSE client
```

---

## Prerequisites

- **Node.js** v18+
- **PostgreSQL** v12+ (local or remote)
- A database already created (e.g. `orders_db`)

---

## Setup & Running

### 1. Clone and install dependencies

```bash
cd backend
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
# Edit .env with your PostgreSQL credentials
```

```env
DB_HOST=localhost
DB_PORT=5432
DB_NAME=orders_db
DB_USER=postgres
DB_PASSWORD=yourpassword
PORT=3000
```

### 3. Create the table and trigger (run once)

```bash
npm run setup
```

This creates:
- The `orders` table with the schema from the assignment
- A PL/pgSQL trigger function `notify_orders_change()`
- A trigger on `INSERT / UPDATE / DELETE` that calls `pg_notify('orders_updates', <json>)`

### 4. (Optional) Seed sample data

```bash
npm run seed
```

### 5. Start the server

```bash
npm start
# or for development with auto-reload:
npm run dev
```

You should see:

```
🚀 Server running at http://localhost:3000
📡 SSE stream:     http://localhost:3000/events
📦 Orders API:     http://localhost:3000/api/orders

[DB LISTEN] Listening on channel "orders_updates"
```

---

## Clients

### Browser Dashboard

Open **http://localhost:3000** in your browser.

Features:
- Live event feed (left panel) — every INSERT/UPDATE/DELETE appears instantly
- Orders table with animated row highlights (green = new, blue = updated, red = deleted)
- Stats bar showing counts by status
- Create / Edit / Delete orders via the UI
- Filter by status, search by name

### CLI Client

```bash
node client/cli.js
# or point at a different host:
node client/cli.js http://yourserver:3000
```

### curl (raw SSE stream)

```bash
curl -N http://localhost:3000/events
```

---

## REST API

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/orders` | List all orders |
| `POST` | `/api/orders` | Create a new order |
| `PATCH` | `/api/orders/:id` | Update fields on an order |
| `DELETE` | `/api/orders/:id` | Delete an order |
| `GET` | `/events` | SSE stream (text/event-stream) |
| `GET` | `/health` | Health check + connected client count |

### Example: trigger a change manually via curl

```bash
# Create an order
curl -s -X POST http://localhost:3000/api/orders \
  -H "Content-Type: application/json" \
  -d '{"customer_name":"John Doe","product_name":"Standing Desk","status":"pending"}'

# Update its status
curl -s -X PATCH http://localhost:3000/api/orders/1 \
  -H "Content-Type: application/json" \
  -d '{"status":"shipped"}'

# Delete it
curl -s -X DELETE http://localhost:3000/api/orders/1
```

All three operations fire a Postgres trigger → `pg_notify` → SSE broadcast → clients update instantly.

---

## SSE Event Types

| Event name | Trigger | Payload |
|---|---|---|
| `connected` | Client subscribes | `{ clientId, message }` |
| `order:created` | INSERT on orders | `{ operation, order: <row> }` |
| `order:updated` | UPDATE on orders | `{ operation, order: <row> }` |
| `order:deleted` | DELETE on orders | `{ operation, order: <row> }` |

---

## Scalability Considerations

### Current design (single server)
Works perfectly for a single Node.js instance. The dedicated `pg.Client` holds one persistent LISTEN connection and fans out to all SSE clients in memory via `SseManager`.

### Scaling horizontally (multiple servers)
When you add more Node.js instances behind a load balancer, each instance needs its own LISTEN connection. Clients connected to instance A won't receive events dispatched to instance B.

**Solution — Redis Pub/Sub as a fan-out layer:**

```
Postgres NOTIFY
      │
      ▼
  Instance A ──► Redis PUBLISH("orders_updates", payload)
                          │
              ┌───────────┴───────────┐
              ▼                       ▼
         Instance A              Instance B
     (broadcasts to its         (broadcasts to its
      SSE clients)               SSE clients)
```

Each Node.js instance subscribes to Redis on startup. When any instance receives a Postgres notification, it publishes to Redis; all instances receive it and broadcast to their connected SSE clients.

### Other production considerations
- **Sticky sessions / no sticky sessions**: SSE requires a persistent HTTP connection. Behind a load balancer, either enable sticky sessions, or use the Redis fan-out approach above (which removes the need for sticky sessions entirely).
- **Heartbeats**: The server sends a `: heartbeat` comment every 30 seconds to keep the connection alive through proxies and load balancers.
- **Reconnection**: `EventSource` reconnects automatically in the browser. The CLI client also retries on disconnect.
- **Postgres notification payload size**: `pg_notify` payloads are capped at 8000 bytes. For very large rows, send only the row ID in the notification and have the server fetch the full row from the DB before broadcasting.

---

## Tech Stack

| Layer | Choice | Reason |
|---|---|---|
| Runtime | Node.js | Non-blocking I/O; ideal for many concurrent SSE connections |
| Framework | Express | Minimal, flexible; easy SSE response streaming |
| Database | PostgreSQL | Native LISTEN/NOTIFY; battle-tested triggers |
| DB client | `pg` (node-postgres) | Direct LISTEN support via `pg.Client` |
| Real-time transport | Server-Sent Events | One-directional, HTTP-native, auto-reconnect |
| Browser client | Vanilla JS | Zero dependencies; `EventSource` API is native |
