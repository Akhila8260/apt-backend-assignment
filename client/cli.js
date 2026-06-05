#!/usr/bin/env node
// client/cli.js — Terminal client: watches the SSE stream and prints events
// Usage: node cli.js [http://localhost:3000]

const http  = require('http');
const https = require('https');

const BASE_URL = process.argv[2] || 'http://localhost:3000';
const url      = new URL('/events', BASE_URL);
const lib      = url.protocol === 'https:' ? https : http;

const RESET  = '\x1b[0m';
const BOLD   = '\x1b[1m';
const GREEN  = '\x1b[32m';
const BLUE   = '\x1b[34m';
const RED    = '\x1b[31m';
const YELLOW = '\x1b[33m';
const DIM    = '\x1b[2m';
const CYAN   = '\x1b[36m';

function colorFor(type) {
  if (type.includes('created'))  return GREEN;
  if (type.includes('updated'))  return BLUE;
  if (type.includes('deleted'))  return RED;
  if (type.includes('connected'))return YELLOW;
  return CYAN;
}

console.log(`${BOLD}${CYAN}╔══════════════════════════════════════╗${RESET}`);
console.log(`${BOLD}${CYAN}║   Orders Live Monitor (CLI Client)   ║${RESET}`);
console.log(`${BOLD}${CYAN}╚══════════════════════════════════════╝${RESET}`);
console.log(`${DIM}Connecting to ${BASE_URL}…${RESET}\n`);

function connect() {
  const req = lib.get(url.toString(), {
    headers: { Accept: 'text/event-stream' },
  }, (res) => {
    if (res.statusCode !== 200) {
      console.error(`${RED}Connection failed: HTTP ${res.statusCode}${RESET}`);
      reconnect();
      return;
    }
    console.log(`${GREEN}✓ Connected — listening for events${RESET}\n`);

    let buffer = '';
    let eventType = 'message';

    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep incomplete line

      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventType = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const raw = line.slice(5).trim();
          if (!raw) continue;
          try {
            const payload = JSON.parse(raw);
            printEvent(eventType, payload);
          } catch {
            // heartbeat or non-JSON — skip
          }
          eventType = 'message';
        }
        // blank line resets the event block
        if (line === '') eventType = 'message';
      }
    });

    res.on('end', () => {
      console.log(`\n${YELLOW}⚠ Connection closed — reconnecting in 3s…${RESET}`);
      reconnect();
    });
  });

  req.on('error', (err) => {
    console.error(`\n${RED}Connection error: ${err.message}${RESET}`);
    reconnect();
  });
}

function reconnect() {
  setTimeout(connect, 3000);
}

function printEvent(type, payload) {
  const color = colorFor(type);
  const ts    = new Date().toLocaleTimeString();

  if (type === 'connected') {
    console.log(`${color}[${ts}] CONNECTED${RESET} ${DIM}client_id=${payload.clientId}${RESET}`);
    return;
  }

  const op    = type.split(':')[1]?.toUpperCase() || type.toUpperCase();
  const order = payload.order;

  console.log(`${color}[${ts}] ${BOLD}${op}${RESET}`);
  if (order) {
    console.log(`  ${DIM}id:          ${RESET}#${order.id}`);
    console.log(`  ${DIM}customer:    ${RESET}${order.customer_name}`);
    console.log(`  ${DIM}product:     ${RESET}${order.product_name}`);
    console.log(`  ${DIM}status:      ${RESET}${statusColor(order.status)}${order.status}${RESET}`);
    console.log(`  ${DIM}updated_at:  ${RESET}${order.updated_at}`);
  }
  console.log();
}

function statusColor(s) {
  if (s === 'delivered') return GREEN;
  if (s === 'shipped')   return BLUE;
  return YELLOW;
}

connect();
