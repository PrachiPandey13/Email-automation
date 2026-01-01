// scripts/run-inject-test.ts
import { injectTestEmail } from "../src/pipeline/inject";

async function run() {
  const sample = {
    messageId: `demo-${Date.now()}`,
    subject: "Demo: indexing test (please ignore)",
    from: "demo@example.com",
    to: ["you@example.com"],
    body: "This is a test email created by run-inject-test script.",
  };

  const res = await injectTestEmail(sample);
  console.log("injectTestEmail result:", res);
}

run().catch((e) => {
  console.error("run-inject-test failed:", e);
  process.exit(1);
});
