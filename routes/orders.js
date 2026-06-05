// routes/orders.js — CRUD REST endpoints for the orders table
'use strict';

const express = require('express');
const router  = express.Router();
const { pool } = require('../db');

// ── GET /api/orders ─────────────────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM orders ORDER BY updated_at DESC'
    );
    res.json({ success: true, orders: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── POST /api/orders ─────────────────────────────────────────────────────────
router.post('/', async (req, res) => {
  const { customer_name, product_name, status = 'pending' } = req.body;
  if (!customer_name || !product_name) {
    return res.status(400).json({ success: false, error: 'customer_name and product_name are required' });
  }
  try {
    const result = await pool.query(
      `INSERT INTO orders (customer_name, product_name, status, updated_at)
       VALUES ($1, $2, $3, NOW()) RETURNING *`,
      [customer_name, product_name, status]
    );
    res.status(201).json({ success: true, order: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── PATCH /api/orders/:id ────────────────────────────────────────────────────
router.patch('/:id', async (req, res) => {
  const { id } = req.params;
  const { customer_name, product_name, status } = req.body;

  const fields = [];
  const values = [];
  let idx = 1;

  if (customer_name) { fields.push(`customer_name = $${idx++}`); values.push(customer_name); }
  if (product_name)  { fields.push(`product_name  = $${idx++}`); values.push(product_name);  }
  if (status)        { fields.push(`status        = $${idx++}`); values.push(status);         }

  if (fields.length === 0) {
    return res.status(400).json({ success: false, error: 'Nothing to update' });
  }

  fields.push(`updated_at = NOW()`);
  values.push(id);

  try {
    const result = await pool.query(
      `UPDATE orders SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
      values
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }
    res.json({ success: true, order: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── DELETE /api/orders/:id ───────────────────────────────────────────────────
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query('DELETE FROM orders WHERE id = $1 RETURNING *', [id]);
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }
    res.json({ success: true, deleted: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
