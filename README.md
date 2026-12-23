
# 🚀 ATM Market Intelligence Cloud

### Trade Monk Nitin | Global Market Intelligence

An AI-powered, cloud-based financial market news intelligence and automated publishing system designed for Forex, Gold (XAUUSD), Silver, Commodities and Global Macroeconomic Events.

The system automatically collects market news, validates source information, generates AI-powered factual summaries, creates professionally formatted news bulletins with branded images, and distributes eligible updates across Telegram and X (Twitter).

Built using a serverless architecture, the system operates automatically on Supabase Cloud without requiring a continuously running personal computer or dedicated VPS.

---

## ✨ Key Features

- Automated financial news collection
- AI-powered evidence-backed news summaries
- Important news filtering and relevance scoring
- Automated Telegram and X publishing
- Professional branded news images
- Rich Telegram text formatting
- High-impact economic news countdown
- Automatic scheduling in Indian Standard Time
- Multi-level duplicate prevention
- Secure API credential management
- PostgreSQL-based data persistence
- Cloud-based execution
- Delivery monitoring and failure handling

---

## 🛠️ Technology Stack

| Technology | Purpose |
|---|---|
| TypeScript | Core application logic |
| Deno | Serverless execution runtime |
| Supabase Edge Functions | Cloud-based function execution |
| PostgreSQL | Database and news management |
| Supabase Vault | Encrypted secret storage |
| Supabase Storage | Branded news image hosting |
| pg_cron | Automated task scheduling |
| pg_net | Scheduled HTTP requests |
| OpenRouter API | AI-powered news summarization |
| Telegram Bot API | Automated Telegram publishing |
| Buffer API | Automated X/Twitter publishing |
| RSS & Atom Feeds | Financial news collection |
| Forex Factory Calendar | Economic event tracking |
| GitHub | Version control and documentation |

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    A[Financial News Sources] --> B[ATM-01 News Collector]
    B --> C[(PostgreSQL Database)]
    D[Official Economic Releases] --> E[ATM-02 AI Intelligence Engine]
    C --> E
    E <--> F[OpenRouter AI]
    E --> G[Evidence Validation]
    G --> H[Importance Filtering]
    H --> C
    C --> I[ATM-03 News Publisher]
    J[Supabase Image Storage] --> I
    I --> K[Telegram]
    I --> L[Buffer / X]
    M[Forex Factory Calendar] --> N[ATM-04 Economic Countdown]
    N --> K
    N --> L
    O[Supabase Cron Scheduler] --> B
    O --> E
    O --> I
    O --> N
```

---

## 📂 Project Structure

```text
ATM-Market-Intelligence-Cloud/
│
├── README.md
├── .gitignore
│
└── supabase/
    └── functions/
        ├── atm-collector/
        │   └── index.ts
        ├── atm-summary/
        │   └── index.ts
        ├── atm-publisher/
        │   └── index.ts
        └── atm-countdown/
            └── index.ts
```

---

## 📰 ATM-01 — Automated News Collector

### Function Name

`atm-collector`

### Objective

Automatically collect relevant financial market headlines from supported RSS and Atom feeds.

### News Sources

- Investing.com Forex
- Investing.com Commodities
- Federal Reserve
- Federal Reserve Speeches
- European Central Bank

### Working Procedure

1. Authenticate the scheduled request.
2. Fetch news feeds asynchronously.
3. Extract article headlines, publication dates and source URLs.
4. Filter relevant Forex, Gold, inflation, interest rate and macroeconomic news.
5. Reject outdated or invalid articles.
6. Store eligible headlines in PostgreSQL.
7. Prevent duplicate discovery URLs from being inserted.

The collector operates every 30 minutes.

It collects news candidates only and does not publish directly to social media.

---

## 🧠 ATM-02 — AI Intelligence & Summary Engine

### Function Name

`atm-summary`

### Objective

Transform readable official economic releases into structured, evidence-backed financial news bulletins.

### AI Technology

OpenRouter API with supported free-model routing.

### Official Information Sources

- Federal Reserve
- Federal Reserve Speeches
- European Central Bank
- ECB Statistics
- US Energy Information Administration
- Bank of Canada

### Working Procedure

1. Collect fresh official economic releases.
2. Retrieve the original article content from supported official websites.
3. Extract relevant paragraphs and assign evidence sentence IDs.
4. Send the extracted information to the AI model.
5. Generate five or six concise factual developments.
6. Assign an importance score between 0 and 100.
7. Validate numerical claims, dates and supporting evidence.
8. Reject unsupported information, duplicate statements and speculative trading advice.
9. Store successfully validated summaries in PostgreSQL.

### Importance Filter

- Minimum eligibility score: 65/100
- Maximum news age: 24 hours
- Missing or insufficient evidence: Hold for review

The system does not generate summaries from inaccessible headline-only articles.

Evidence validation checks consistency with the original source. It is not a guarantee of independent factual verification.

---

## 📢 ATM-03 — Automated News Publisher

### Function Name

`atm-publisher`

### Objective

Automatically publish important, eligible financial news on Telegram and X.

### Integrations

- Telegram Bot API
- Buffer API
- Supabase Storage
- PostgreSQL

### Working Procedure

1. Retrieve the highest-ranked eligible news story.
2. Verify publication time, importance and evidence availability.
3. Check whether the article or posting slot has already been reserved.
4. Classify the news by market category.
5. Select the relevant branded news image.
6. Create a formatted Telegram news bulletin.
7. Generate a condensed X-compatible post.
8. Validate destination connectivity and image availability.
9. Reserve the dispatch and individual platform delivery records.
10. Publish through Telegram and Buffer APIs.
11. Save delivery receipts to prevent duplicate posting.

### News Categories

- 🪙 Precious Metals
- 💵 US Dollar
- 🏦 Central Banks
- 🛢️ Energy Markets
- 📊 Economic Data
- 🌐 Global Markets

### News Presentation

The Telegram bulletin includes:

- Branded market news image
- Bold and underlined headline
- Key developments
- Highlighted numerical information
- Relevant emojis and hashtags
- Original news source
- Read full news link

---

## ⏱️ ATM-04 — Economic News Countdown

### Function Name

`atm-countdown`

### Objective

Automatically notify traders about upcoming high-impact economic events.

### Data Source

Forex Factory Economic Calendar.

### Events Monitored

- CPI Inflation
- Core PCE Price Index
- Non-Farm Payrolls
- GDP Releases
- Central Bank Interest Rate Decisions
- FOMC Events
- Central Bank Speeches
- Other high-impact currency events

### Working Procedure

1. Retrieve the economic calendar feed.
2. Identify eligible high-impact economic events.
3. Convert release times into Indian Standard Time.
4. Select upcoming events within the next 60 minutes.
5. Group simultaneous releases together.
6. Create and pin a Telegram countdown message.
7. Update the existing countdown every five minutes.
8. Publish one X alert per scheduled event group.
9. Prevent duplicate event notifications.
10. Update the countdown status when the scheduled release time is reached.

The countdown tracks scheduled event timings, not actual economic release figures.

---

## 📅 Automatic Scheduling

All automation is managed through Supabase pg_cron.

| Automation | Execution Time |
|---|---|
| News Collector | Every 30 minutes |
| AI Intelligence Engine | Every 30 minutes |
| Morning News | 9:00 AM IST |
| Afternoon News | 2:00 PM IST |
| Evening News | 8:00 PM IST |
| Economic Countdown | Every 5 minutes |

Maximum three news dispatches per day.

Publishing takes place only when sufficiently fresh and evidence-supported news is available.

Economic countdown alerts operate separately from the daily news limit.

---

## 🛡️ Duplicate Prevention & Database Management

The application uses PostgreSQL to maintain persistent automation state.

| Database Table | Purpose |
|---|---|
| `stories` | News articles, summaries and evidence |
| `news_dispatch` | Previously reserved news and daily posting slots |
| `delivery` | Individual platform delivery records |
| `countdown_state` | Economic countdown message tracking |

Duplicate prevention is implemented through:

- Unique discovery URLs
- Canonical article URLs
- Normalized headline comparison
- Unique story dispatch reservations
- Unique daily publishing slots
- Platform-specific delivery tracking
- Economic event identifier tracking

Uncertain deliveries require manual verification instead of automatic reposting.

---

## 🔐 Security Architecture

- Environment-based API credential management
- Shared-secret authentication for Edge Functions
- Supabase Vault for scheduler secrets
- Private PostgreSQL schema
- Row-Level Security
- Source URL validation
- Request timeouts
- Preview and diagnostic modes
- Independent live publishing controls

API keys, Telegram credentials, database passwords, production identifiers and private database records are excluded from the public repository.

---

## ☁️ Cloud Deployment

The application is deployed through Supabase Edge Functions and scheduled using PostgreSQL Cron.

### Deployment Workflow

1. Configure a Supabase project.
2. Initialize the PostgreSQL database schema.
3. Configure API credentials securely.
4. Deploy all four Edge Functions.
5. Configure branded images in Supabase Storage.
6. Connect Telegram and X destinations.
7. Configure Supabase Vault and scheduled jobs.
8. Perform source, database and destination connectivity tests.
9. Enable live publishing after verification.

Once configured, the application can operate independently of the developer's local computer.

---

## 🎯 Project Objectives

- Reduce manual financial news monitoring.
- Automate source-linked market intelligence.
- Maintain consistent news delivery.
- Avoid duplicate and unsupported news.
- Provide timely high-impact economic alerts.
- Minimize infrastructure and AI usage costs.

---

## ⚠️ Current Scope & Limitations

- Supports one configured Telegram destination and one X destination.
- News availability depends on accessible, fresh and sufficiently supported official information.
- Three daily news posts is a maximum, not a guaranteed publishing count.
- Free-tier services and model quotas are subject to provider limits.
- Actual social media delivery must be monitored separately from connectivity checks.
- This project provides informational news and does not execute trades or generate investment recommendations.

---

## 👨‍💻 Developed For

### TRADE MONK NITIN

**Global Market Intelligence**

AI-Powered Financial News Automation & Economic Event Monitoring.

---

