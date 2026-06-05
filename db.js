// db.js — PostgreSQL pool + a dedicated LISTEN connection
'use strict';

require('dotenv').config();
const { Pool, Client } = require('pg');
const sseManager = require('./sseManager');

const config = {
  host:     process.env.DB_HOST     || 'localhost',
  port:     parseInt(process.env.DB_PORT || '5432', 10),
  database: process.env.DB_NAME     || 'orders_db',
  user:     process.env.DB_USER     || 'postgres',
  password: process.env.DB_PASSWORD || '',
};

// ── Query pool (shared for HTTP requests) ──────────────────────────────────
const pool = new Pool({ ...config, max: 10 });

pool.on('error', (err) => {
  console.error('[DB] Unexpected pool error:', err.message);
});

// ── Dedicated LISTEN client ─────────────────────────────────────────────────
// PostgreSQL LISTEN/NOTIFY requires a persistent, dedicated connection.
// We must NOT use the pool for this because the pool can swap connections.
let listenClient = null;

/**
 * Start listening on the 'orders_updates' channel.
 * Reconnects automatically on connection loss.
 */
async function startListening() {
  listenClient = new Client(config);

  listenClient.on('error', (err) => {
    console.error('[DB LISTEN] Connection error:', err.message);
    // Reconnect after a short delay
    setTimeout(startListening, 5000);
  });

  listenClient.on('end', () => {
    console.warn('[DB LISTEN] Connection ended — reconnecting in 5s...');
    setTimeout(startListening, 5000);
  });

  listenClient.on('notification', (msg) => {
    if (msg.channel !== 'orders_updates') return;
    try {
      const payload = JSON.parse(msg.payload);
      const { operation, record } = payload;

      // Map DB operation to an SSE event name
      const eventMap = { INSERT: 'order:created', UPDATE: 'order:updated', DELETE: 'order:deleted' };
      const eventName = eventMap[operation] || 'order:changed';

      sseManager.broadcast(eventName, { operation, order: record });
    } catch (err) {
      console.error('[DB LISTEN] Failed to parse notification:', err.message);
    }
  });

  try {
    await listenClient.connect();
    await listenClient.query('LISTEN orders_updates');
    console.log('[DB LISTEN] Listening on channel "orders_updates"');
  } catch (err) {
    console.error('[DB LISTEN] Failed to connect:', err.message);
    setTimeout(startListening, 5000);
  }
}

module.exports = { pool, startListening };
