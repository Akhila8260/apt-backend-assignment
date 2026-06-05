// sseManager.js — Manages Server-Sent Event client connections
'use strict';

/**
 * SseManager keeps a registry of active SSE clients and broadcasts
 * events to all of them. Each client is identified by a unique ID.
 */
class SseManager {
  constructor() {
    /** @type {Map<string, import('express').Response>} */
    this.clients = new Map();
  }

  /**
   * Register a new SSE client response object.
   * @param {string} id - Unique client identifier
   * @param {import('express').Response} res - Express response in SSE mode
   */
  addClient(id, res) {
    this.clients.set(id, res);
    console.log(`[SSE] Client connected: ${id} (total: ${this.clients.size})`);
  }

  /**
   * Remove a client when they disconnect.
   * @param {string} id
   */
  removeClient(id) {
    this.clients.delete(id);
    console.log(`[SSE] Client disconnected: ${id} (total: ${this.clients.size})`);
  }

  /**
   * Send an event to all connected clients.
   * @param {string} eventName - SSE event type
   * @param {object} data      - JSON-serialisable payload
   */
  broadcast(eventName, data) {
    const message = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    let sent = 0;
    for (const [id, res] of this.clients) {
      try {
        res.write(message);
        sent++;
      } catch (err) {
        console.error(`[SSE] Failed to write to client ${id}:`, err.message);
        this.removeClient(id);
      }
    }
    if (sent > 0) {
      console.log(`[SSE] Broadcast "${eventName}" to ${sent} client(s)`);
    }
  }

  /** Number of currently connected clients */
  get count() {
    return this.clients.size;
  }
}

module.exports = new SseManager(); // singleton
