// seed.js — Inserts sample orders to demo the real-time system
require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

const sampleOrders = [
  { customer_name: 'Alice Johnson',  product_name: 'Mechanical Keyboard', status: 'pending'   },
  { customer_name: 'Bob Smith',      product_name: 'Wireless Mouse',       status: 'shipped'   },
  { customer_name: 'Carol White',    product_name: 'USB-C Hub',            status: 'delivered' },
  { customer_name: 'David Lee',      product_name: 'Monitor Stand',        status: 'pending'   },
  { customer_name: 'Eva Martinez',   product_name: 'Webcam HD',            status: 'shipped'   },
];

async function seed() {
  const client = await pool.connect();
  try {
    console.log('🌱 Seeding orders...');
    for (const order of sampleOrders) {
      await client.query(
        `INSERT INTO orders (customer_name, product_name, status)
         VALUES ($1, $2, $3)`,
        [order.customer_name, order.product_name, order.status]
      );
      console.log(`  + ${order.customer_name} — ${order.product_name} (${order.status})`);
    }
    console.log('\n✅ Seeded', sampleOrders.length, 'orders.');
  } finally {
    client.release();
    await pool.end();
  }
}

seed();
