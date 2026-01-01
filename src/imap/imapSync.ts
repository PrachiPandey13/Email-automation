// src/imap/imapSync.ts
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { indexEmail } from "../es/client";
import { classifyEmail } from "../classifier/index";
import { notifyInterested } from "../integrations/notify";

type ImapAccount = {
  host: string;
  port: number;
  user: string;
  pass: string;
  name: string;
};

function readAccountsFromEnv(): ImapAccount[] {
  const accounts: ImapAccount[] = [];

  if (process.env.IMAP1_HOST && process.env.IMAP1_USER && process.env.IMAP1_PASS) {
    accounts.push({
      host: process.env.IMAP1_HOST,
      port: Number(process.env.IMAP1_PORT ?? 993),
      user: process.env.IMAP1_USER,
      pass: process.env.IMAP1_PASS,
      name: process.env.IMAP1_NAME ?? "imap1",
    });
  }

  if (process.env.IMAP2_HOST && process.env.IMAP2_USER && process.env.IMAP2_PASS) {
    accounts.push({
      host: process.env.IMAP2_HOST,
      port: Number(process.env.IMAP2_PORT ?? 993),
      user: process.env.IMAP2_USER,
      pass: process.env.IMAP2_PASS,
      name: process.env.IMAP2_NAME ?? "imap2",
    });
  }

  return accounts;
}

/**
 * Fetch last 30 days of messages (INBOX) for the connected client.
 */
async function fetchLast30Days(client: ImapFlow, accountName: string) {
  try {
    await client.mailboxOpen("INBOX");
    const since = new Date();
    since.setDate(since.getDate() - 30);

    const uids = await client.search({ since });
    if (!uids || uids.length === 0) {
      console.log(`[IMAP:${accountName}] no messages found for last 30 days`);
      return;
    }

    for (const uid of uids) {
      try {
        const dl: any = await (client as any).download(uid);
        const raw = dl?.content ?? dl?.message ?? dl;

        const parsed = await simpleParser(raw);

        const doc: any = {
          account: accountName,
          folder: "INBOX",
          subject: parsed.subject ?? "",
          from: parsed.from?.text ?? "",
          to: (parsed as any).to?.text ?? "",
          body: parsed.text ?? (parsed.html as any) ?? "",
          date: parsed.date ? parsed.date.toISOString() : new Date().toISOString(),
          messageId: parsed.messageId ?? `uid-${uid}-${accountName}`,
        };

        await indexEmail(doc);
      } catch (e) {
        console.error(`[IMAP:${accountName}] error processing uid=${uid}:`, e);
      }
    }

    console.log(`[IMAP:${accountName}] fetched ${uids.length} messages (last 30 days)`);
  } catch (err) {
    console.error(`[IMAP:${accountName}] fetchLast30Days failed:`, err);
  }
}

/**
 * Handle a single new message UID.
 */
async function handleNewMessage(client: ImapFlow, uid: number, accountName: string) {
  try {
    const dl: any = await (client as any).download(uid);
    const raw = dl?.content ?? dl?.message ?? dl;

    const parsed = await simpleParser(raw);

    const doc: any = {
      account: accountName,
      folder: "INBOX",
      subject: parsed.subject ?? "",
      from: parsed.from?.text ?? "",
      to: (parsed as any).to?.text ?? "",
      body: parsed.text ?? (parsed.html as any) ?? "",
      date: parsed.date ? parsed.date.toISOString() : new Date().toISOString(),
      messageId: parsed.messageId ?? `uid-${uid}-${accountName}`,
    };

    await indexEmail(doc);
    console.log(`[IMAP:${accountName}] new email indexed: ${doc.subject}`);

    // classify & notify best-effort
    try {
      const cls = await classifyEmail(doc);
      doc.labels = cls.label;
      doc.label_confidence = cls.confidence;

      await indexEmail(doc); // update doc with labels

      if (cls.label === "Interested") {
        notifyInterested(doc).catch((e) =>
          console.error(`[IMAP:${accountName}] notify failed:`, e)
        );
      }
    } catch (e) {
      console.error(`[IMAP:${accountName}] classification/notify error:`, e);
    }
  } catch (e) {
    console.error(`[IMAP:${accountName}] handleNewMessage error uid=${uid}:`, e);
  }
}

/**
 * Connect a single IMAP account and set up IDLE/exists handling.
 */
async function connectAccount(a: ImapAccount) {
  const client = new ImapFlow({
    host: a.host,
    port: a.port,
    secure: true,
    auth: { user: a.user, pass: a.pass },
    logger: false,
  });

  client.on("error", (err) => {
    console.error(`[IMAP:${a.name}] client error:`, err);
  });

  try {
    await client.connect();
    console.log(`[IMAP:${a.name}] connected`);
  } catch (e) {
    console.error(`[IMAP:${a.name}] connect failed:`, e);
    return;
  }

  await fetchLast30Days(client, a.name);

  client.on("exists", async () => {
    try {
      const recent = await client.search({ since: new Date(Date.now() - 1000 * 60 * 60) });
      let latestUid: number | null = null;

      if (recent && recent.length > 0) {
        latestUid = recent[recent.length - 1];
      } else {
        const all = await client.search({});
        if (all && all.length > 0) latestUid = all[all.length - 1];
      }

      if (latestUid) {
        await handleNewMessage(client, latestUid, a.name);
      }
    } catch (e) {
      console.error(`[IMAP:${a.name}] exists handler error:`, e);
    }
  });

  client.on("close", () => {
    console.warn(`[IMAP:${a.name}] connection closed — will attempt reconnect in 10s`);
    setTimeout(() => {
      connectAccount(a).catch((err) =>
        console.error(`[IMAP:${a.name}] reconnect failed:`, err)
      );
    }, 10_000);
  });
}

/**
 * Start IMAP sync for all configured accounts. Exported function expected by src/index.ts
 */
export async function startImapSyncForAll(): Promise<void> {
  const accounts = readAccountsFromEnv();
  if (!accounts || accounts.length === 0) {
    console.log("[IMAP] No IMAP accounts configured. Skipping IMAP sync.");
    return;
  }

  for (const a of accounts) {
    connectAccount(a).catch((err) => {
      console.error(`[IMAP:${a.name}] connectAccount top-level error:`, err);
    });
  }
}
