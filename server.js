// server.js — Express app with SSE endpoint + REST API
'use strict';

require('dotenv').config();
const express    = require('express');
const cors       = require('cors');
const { v4: uuidv4 } = require('crypto');
const { startListening } = require('./db');
const sseManager = require('./sseManager');
const ordersRouter = require('./routes/orders');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Middleware ───────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());

// Serve the client HTML directly (convenience)
app.use(express.static('public'));

// ── REST API ─────────────────────────────────────────────────────────────────
app.use('/api/orders', ordersRouter);

// ── SSE Endpoint — GET /events ───────────────────────────────────────────────
//
// Clients connect here once and receive a stream of events forever.
// No polling required — the server pushes whenever the DB changes.
//
app.get('/events', (req, res) => {
  // SSE headers
  res.setHeader('Content-Type',  'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection',    'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Disable Nginx buffering if behind proxy
  res.flushHeaders();

  // Register this client
  const clientId = `client-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  sseManager.addClient(clientId, res);

  // Send a "connected" confirmation immediately
  res.write(`event: connected\ndata: ${JSON.stringify({ clientId, message: 'Connected to order updates' })}\n\n`);

  // Heartbeat every 30 s to keep the connection alive through proxies/load balancers
  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 30_000);

  // Cleanup on disconnect
  req.on('close', () => {
    clearInterval(heartbeat);
    sseManager.removeClient(clientId);
  });
});

// ── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', connectedClients: sseManager.count });
});

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`\n🚀 Server running at http://localhost:${PORT}`);
  console.log(`📡 SSE stream:     http://localhost:${PORT}/events`);
  console.log(`📦 Orders API:     http://localhost:${PORT}/api/orders\n`);

  // Start the PostgreSQL LISTEN/NOTIFY listener
  await startListening();
});
