# 📈 YieldMax Weekly Distribution Tracker

A small Node.js + Express web app that:

- Shows **YieldMax weekly distributions** for **Group 1, Group 2, and Group 3**
- Fetches **live ETF prices from Finnhub** (using your API tokens)
- Calculates how much distribution you’d receive if you invested  
  **$25K, $50K, $75K, or $100K**
- Lets you maintain all distributions via simple **JSON files**
- Runs **locally**, via **Docker**, or via **docker-compose / Docker Desktop**

> ⚠️ This is a **personal estimation tool**, not investment advice.  
> YieldMax distributions are variable and not guaranteed.

---

## 🚀 Features

- **Three tabs** on the UI:
  - Group 1
  - Group 2
  - Group 3
- For each group:
  - Reads official distribution data from:
    - `data/group1.json`
    - `data/group2.json`
    - `data/group3.json`
  - For each ticker:
    - Uses **Finnhub** to get the current price
    - Uses **JSON-configured distribution per share**
    - Computes estimated distribution for:
      - `$25,000`
      - `$50,000`
      - `$75,000`
      - `$100,000`
- **Responsive UI** with Tailwind:
  - Table layout on desktop
  - Card-style rows on mobile
- **API-conscious design**:
  - Supports **two Finnhub tokens**
  - Rotates tokens between requests
  - Uses an in-memory **price cache** with a computed TTL  
    to stay under a configurable **per-minute call limit**

---

## 🧮 Calculation Logic

For each ticker and each investment size:
```
Worth(investment) = (investment_amount / current_price) * distribution_per_share   
```

## Example:
```
price = 25.00
distribution_per_share = 1.00
investment = 25,000

shares      = 25,000 / 25.00 = 1,000
distribution = 1,000 * 1.00  = 1,000
```

The app does this for $25K, $50K, $75K, and $100K for every ETF in the selected group.

## 📁 Project Structure
```
yieldmax-group-tracker/
  server.js          # Node/Express backend (Finnhub + JSON groups)
  package.json
  Dockerfile
  docker-compose.yml
  .env               # (not committed) Finnhub tokens, PORT, etc.

  data/              # Per-group distribution configs
    group1.json
    group2.json
    group3.json

  public/
    index.html       # Frontend (Tailwind + vanilla JS tabs)
```

## 🔧 Prerequisites

To run locally:

- Node.js ≥ 18
- npm
- A Finnhub account + at least one API token
(app supports two tokens and rotates them)

To run in containers:
- Docker (CLI and/or Docker Desktop)
- Optional but recommended: docker-compose (modern Docker includes it as docker compose)   

## ⚙️ Configuration
### 1. `.env` (Finnhub + server settings)

Create a `.env` file in the project root:
```
FINNHUB_TOKEN_1=your_first_finnhub_token_here
FINNHUB_TOKEN_2=your_second_finnhub_token_here

# Be conservative vs Finnhub’s free limit (~60 calls/min per token)
FINNHUB_CALL_LIMIT_PER_MIN=50

PORT=3000
```
Notes:
You can leave out `FINNHUB_TOKEN_2` if you only want to use one token.

`FINNHUB_CALL_LIMIT_PER_MIN` is used to compute a price cache TTL
so your worst-case group size stays under the total calls per minute.

### 2. Group JSON files
Each group reads from its own JSON file:

`data/group1.json`
`data/group2.json`
`data/group3.json`

Each file has this shape:
```
{
  "declarationDate": "YYYY-MM-DD",
  "exDate": "YYYY-MM-DD",
  "paymentDate": "YYYY-MM-DD",
  "tickers": [
    { "symbol": "SOME_TICKER", "distribution": 0.1234 },
    { "symbol": "OTHER_TICKER", "distribution": 0.5678 }
  ]
}
```
Example for Group 2:
```
{
  "declarationDate": "2025-12-03",
  "exDate": "2025-12-04",
  "paymentDate": "2025-12-05",
  "tickers": [
    { "symbol": "TSLY", "distribution": 0.9350 },
    { "symbol": "NVDY", "distribution": 0.1649 },
    { "symbol": "CONY", "distribution": 1.1311 }
    // ... add the rest of Group 2 symbols
  ]
}
```
#### 🗓 Weekly routine (each Wednesday):

1. Open the relevant group*.json file(s).
2. Update:
 `declarationDate`
 `exDate`
 `paymentDate`
 `distribution` for each ticker
3. Restart the app (if needed). No code changes required.

#### ▶️ Running Locally (no Docker)
1. Install dependencies:
```
npm install
````
2. Make sure `.env` and `data/group*.json` are set up.
3. Start the app:
```
npm start
```
4. Visit the UI:
```
http://localhost:3000
```

#### 🐳 Running with Docker (CLI)
1. Build the image
```
docker build -t yieldmax-groups .
```
2. Run the container
Simplest CLI run:
```
docker run --env-file .env -p 3000:3000 yieldmax-groups
```
Then go to:
```
http://localhost:3000
```
#### 🐙 Running with docker-compose

The project includes a `docker-compose.yml` like:
```
version: "3.9"

services:
  yieldmax-app:
    build: .
    container_name: yieldmax-groups
    ports:
      - "3000:3000"
    env_file:
      - .env
    restart: unless-stopped
    volumes:
      - ./data:/app/data:ro
      - ./public:/app/public:ro
```
This:
- Builds the image from Dockerfile
- Exposes the app on http://localhost:3000
- Loads environment variables from .env
- Mounts data/ and public/ so you can edit JSON and HTML without rebuilding

Run (foreground)
```
docker compose up --build
```

Run (background)
```
docker compose up -d --build
```

Stop
```
docker compose down
```

