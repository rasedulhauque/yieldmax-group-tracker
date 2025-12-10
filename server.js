// server.js
require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// --- 1. FINNHUB TOKEN SETUP & RATE SAFETY ---------------------------------

const FINNHUB_TOKENS = [
  process.env.FINNHUB_TOKEN_1,
  process.env.FINNHUB_TOKEN_2,
  process.env.FINNHUB_TOKEN_3,
  process.env.FINNHUB_TOKEN_4,
].filter(Boolean);

if (FINNHUB_TOKENS.length === 0) {
  console.error('ERROR: No Finnhub tokens configured in .env');
  process.exit(1);
}

// Conservative per-token limit (Finnhub free ~60/min)
// You already warned about limits, so we stay well below.
const CALL_LIMIT_PER_TOKEN_PER_MIN = Number(
  process.env.FINNHUB_CALL_LIMIT_PER_MIN || '50'
);

let tokenIndex = 0;
function getNextToken() {
  const token = FINNHUB_TOKENS[tokenIndex];
  tokenIndex = (tokenIndex + 1) % FINNHUB_TOKENS.length;
  return token;
}

// --- 2. LOAD GROUP CONFIGS FROM JSON FILES --------------------------------

const GROUP_NAMES = ['group1', 'group2', 'group3'];
const groupConfigs = {};
let maxTickersAcrossGroups = 0;

for (const name of GROUP_NAMES) {
  try {
    const filePath = path.join(__dirname, 'data', `${name}.json`);
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed.tickers)) {
      throw new Error(`Missing or invalid 'tickers' array in ${name}.json`);
    }

    groupConfigs[name] = parsed;
    maxTickersAcrossGroups = Math.max(
      maxTickersAcrossGroups,
      parsed.tickers.length
    );

    console.log(
      `Loaded ${name}.json with ${parsed.tickers.length} ticker(s).`
    );
  } catch (err) {
    console.error(`Failed to load config for ${name}:`, err.message);
  }
}

if (Object.keys(groupConfigs).length === 0) {
  console.error(
    'No group configs loaded (group1.json/group2.json/group3.json). Exiting.'
  );
  process.exit(1);
}

// --- 3. CACHE TTL BASED ON WORST-CASE GROUP SIZE --------------------------

const MAX_TICKERS = maxTickersAcrossGroups || 1;
const TOTAL_LIMIT_PER_MIN =
  Math.max(1, FINNHUB_TOKENS.length) * CALL_LIMIT_PER_TOKEN_PER_MIN;

// We want: MAX_TICKERS * (60 / TTL_sec) <= TOTAL_LIMIT_PER_MIN
const rawTtlMs = Math.ceil((MAX_TICKERS * 60000) / TOTAL_LIMIT_PER_MIN);
// Add 20% safety margin
const PRICE_TTL_MS = Math.ceil(rawTtlMs * 1.2);

console.log(`Configured with ${FINNHUB_TOKENS.length} Finnhub token(s).`);
console.log(`Max tickers across groups: ${MAX_TICKERS}`);
console.log(
  `Price cache TTL ≈ ${Math.round(
    PRICE_TTL_MS / 1000
  )}s (target limit: ${TOTAL_LIMIT_PER_MIN} calls/min)`
);

// --- 4. SIMPLE IN-MEMORY PRICE CACHE --------------------------------------

/**
 * priceCache: symbol -> { price: number, asOf: number }
 */
const priceCache = new Map();

/**
 * Fetch latest quote for a symbol from Finnhub or return cached value
 */
async function fetchQuote(symbol) {
  const now = Date.now();
  const cached = priceCache.get(symbol);
  if (cached && now - cached.asOf < PRICE_TTL_MS) {
    return cached.price;
  }

  const token = getNextToken();
  const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(
    symbol
  )}&token=${encodeURIComponent(token)}`;

  const resp = await fetch(url);
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(
      `Finnhub error for ${symbol}: HTTP ${resp.status} ${text}`
    );
  }

  const data = await resp.json();
  const price = data && typeof data.c === 'number' ? data.c : null;

  if (!price || !Number.isFinite(price) || price <= 0) {
    throw new Error(
      `Invalid price from Finnhub for ${symbol}: ${JSON.stringify(data)}`
    );
  }

  priceCache.set(symbol, { price, asOf: now });
  return price;
}

/**
 * Compute distribution "worth" given investment amount, current price, and
 * distribution per share.
 * Formula: (investment / price) * distribution_per_share
 */
function computeWorth(investment, price, distributionPerShare) {
  return (investment / price) * distributionPerShare;
}

// --- 5. API ENDPOINT: /api/group?group=1|2|3 OR group=group2 --------------

app.get('/api/group', async (req, res) => {
  try {
    const rawGroup = (req.query.group || '2').toString().trim().toLowerCase();

    let groupKey = rawGroup;
    if (!groupKey.startsWith('group')) {
      groupKey = `group${groupKey}`;
    }

    const config = groupConfigs[groupKey];
    if (!config) {
      return res.status(400).json({
        error: `Unknown group '${rawGroup}'. Use 1, 2, 3, group1, group2, or group3.`
      });
    }

    const groupNumber = groupKey.replace('group', '') || '?';
    const investments = [25000, 50000, 75000, 100000];

    const promises = config.tickers.map(async (t) => {
      const symbol = t.symbol;
      const distNum = Number(t.distribution);
      if (!symbol || !Number.isFinite(distNum)) {
        console.warn(
          `Skipping ticker with invalid data: ${JSON.stringify(t)}`
        );
        return null;
      }

      try {
        const price = await fetchQuote(symbol);
        const worth25k = computeWorth(investments[0], price, distNum);
        const worth50k = computeWorth(investments[1], price, distNum);
        const worth75k = computeWorth(investments[2], price, distNum);
        const worth100k = computeWorth(investments[3], price, distNum);

        return {
          ticker: symbol,
          declarationDate: config.declarationDate,
          exDate: config.exDate,
          price,
          distributionPerShare: distNum,
          worth25k,
          worth50k,
          worth75k,
          worth100k
        };
      } catch (err) {
        console.error(`Error fetching ${symbol}:`, err.message);
        return null;
      }
    });

    const rowsRaw = await Promise.all(promises);
    const rows = rowsRaw.filter(Boolean);

    rows.sort((a, b) => b.worth75k - a.worth75k);

    res.json({
      asOf: new Date().toISOString(),
      meta: {
        groupKey,
        groupName: `Group ${groupNumber}`,
        groupNumber,
        declarationDate: config.declarationDate,
        exDate: config.exDate,
        paymentDate: config.paymentDate,
        priceTtlMs: PRICE_TTL_MS,
        numTickers: config.tickers.length
      },
      rows
    });
  } catch (err) {
    console.error('API error:', err);
    res.status(500).json({ error: 'Failed to load group data' });
  }
});

// --- 6. STATIC FRONTEND ---------------------------------------------------

app.use(express.static('public'));

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
