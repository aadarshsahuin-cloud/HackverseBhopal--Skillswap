const fs = require('node:fs');
const path = require('node:path');

/**
 * Lightweight .env loader that populates process.env without external dependencies.
 * Existing process.env values take precedence over .env file entries.
 */
function loadEnv(envFilePath = path.resolve(__dirname, '../../.env')) {
  if (!fs.existsSync(envFilePath)) return;
  const content = fs.readFileSync(envFilePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnv();

module.exports = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  dbPath: path.resolve(__dirname, '../..', process.env.DB_PATH || './data/skillswap.db'),
  sessionSecret: process.env.SKILLSWAP_SESSION_SECRET || 'dev_fallback_secret_change_me',
  externalApiKey: process.env.SKILLSWAP_API_KEY || '',
  externalApiUrl: process.env.EXTERNAL_API_URL || '',
  lowCreditThreshold: Number(process.env.LOW_CREDIT_THRESHOLD) || 15
};
