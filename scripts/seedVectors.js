"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// scripts/seedVectors.ts
const vectorStore_1 = require("../src/rag/vectorStore");
async function seed() {
    try {
        await (0, vectorStore_1.upsertVector)("Product: ReachInbox is an AI-driven cold outreach platform that finds, verifies, and engages high-intent leads across email, LinkedIn and Twitter. It automates prospecting, personalization, sequence creation, and reply tracking.", { id: "product_reachinbox", type: "product" });
        await (0, vectorStore_1.upsertVector)("Outreach agenda: We are hiring for backend roles; when a lead is interested, share the meeting booking link: https://cal.com/example. Be concise and professional.", { id: "outreach_agenda", type: "agenda" });
        console.log("✅ Vector seed complete");
    }
    catch (err) {
        console.error("❌ Vector seeding failed:", err);
        process.exit(1);
    }
    process.exit(0);
}
seed();
