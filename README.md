# ReachInbox Onebox Assignment

## Overview
This is my submission for the **Associate Backend Engineer** assignment at ReachInbox.  
The project implements a feature-rich Onebox system with email ingestion, search, classification, notifications, and AI-powered reply suggestions.

---

## Features Implemented ✅
### Backend (Node.js + TypeScript)
- **Express Server** with endpoints:
  - `/health` → check server status.
  - `/emails` → search/filter emails from Elasticsearch.
  - `/test/new-email` → inject synthetic emails (goes through pipeline).
  - `/emails/:id/suggest` → AI-powered (RAG) reply suggestions.
  - `/dev/mock-inject` → helper for injecting demo/test emails.
  - `/dev/quick-suggest/:id` → fallback reply endpoint for demo.

- **Email Ingestion & Pipeline**
  - Injects emails → indexes into Elasticsearch.
  - Classifies emails with rule-based classifier:
    - Interested, Meeting Booked, Not Interested, Spam, Out of Office.
  - Updates ES with classification label & confidence.
  - Triggers Slack/Webhook notify (stubbed in demo).

- **Elasticsearch Integration**
  - Docker-based local Elasticsearch service.
  - Emails indexed into `emails` index.
  - Search supports query + filters by account/folder.

- **AI Reply Suggestions (RAG)**
  - Vector store (`data/vectors.json`) seeded with product/outreach agenda.
  - `/emails/:id/suggest` fetches email → RAG → suggests reply.
  - Deterministic fallback reply provided if embeddings/LLM unavailable.

- **Integrations**
  - Slack & webhook notification (works with real config).
  - For demo: disabled to avoid external dependency.

- **IMAP Sync**
  - Implemented via `imapflow`.
  - Supports last 30 days fetch + IDLE real-time sync.
  - Disabled for demo (`DISABLE_IMAP=1`) due to Gmail auth issues.

### Frontend (React + Vite + TS)
- Vite + React project scaffolded (`onebox-frontend`).
- Planned features: email list, filters, classification labels, suggest reply button.
- For demo: backend endpoints verified using curl/Postman.

---

## Setup Instructions ⚙️

### 1. Clone repo
```bash
git clone <your-repo-url>
cd reachinbox-onebox
