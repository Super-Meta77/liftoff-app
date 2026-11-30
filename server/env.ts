// Load a local .env file if present (Node 22's built-in loader). Hosts set real env vars instead.
import fs from 'node:fs';

if (fs.existsSync('.env')) {
  try {
    process.loadEnvFile('.env');
  } catch {
    /* ignore malformed .env */
  }
}
