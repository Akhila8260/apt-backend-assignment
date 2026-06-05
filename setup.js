// setup.js — Creates the orders table and PostgreSQL NOTIFY trigger
require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

async function setup() {
  const client = await pool.connect();
  try {
    console.log('🔧 Setting up database...');

    // Create orders table
    await client.query(`
      CREATE TABLE IF NOT EXISTS orders (
        id           SERIAL PRIMARY KEY,
        customer_name VARCHAR(100) NOT NULL,
        product_name  VARCHAR(100) NOT NULL,
        status        VARCHAR(20)  NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'shipped', 'delivered')),
        updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    console.log('✅ Table "orders" ready');

    // Create the trigger function that fires NOTIFY
    await client.query(`
      CREATE OR REPLACE FUNCTION notify_orders_change()
      RETURNS TRIGGER AS $$
      DECLARE
        payload JSON;
      BEGIN
        -- Build a JSON payload depending on operation type
        IF (TG_OP = 'DELETE') THEN
          payload = json_build_object(
            'operation', TG_OP,
            'record',    row_to_json(OLD)
          );
        ELSE
          payload = json_build_object(
            'operation', TG_OP,
            'record',    row_to_json(NEW)
          );
        END IF;

        -- Channel name: orders_updates
        PERFORM pg_notify('orders_updates', payload::text);
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);
    console.log('✅ Trigger function "notify_orders_change" ready');

    // Attach trigger to the orders table (fires on INSERT, UPDATE, DELETE)
    await client.query(`
      DROP TRIGGER IF EXISTS orders_change_trigger ON orders;
      CREATE TRIGGER orders_change_trigger
        AFTER INSERT OR UPDATE OR DELETE ON orders
        FOR EACH ROW EXECUTE FUNCTION notify_orders_change();
    `);
    console.log('✅ Trigger "orders_change_trigger" attached');

    console.log('\n🎉 Setup complete! Run "npm run seed" to add sample data.');
  } catch (err) {
    console.error('❌ Setup failed:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

setup();
