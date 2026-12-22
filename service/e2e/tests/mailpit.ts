/** Reads the confirmation letter from Mailpit (the cluster's fake mail server). */
const MAILPIT = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';

export interface ConfirmationLink {
  userId: string;
  token: string;
}

export async function confirmationLink(email: string, timeoutMs = 60_000): Promise<ConfirmationLink> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const search = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    if (search.ok) {
      const found = (await search.json()) as { messages?: { ID: string }[] };
      const id = found.messages?.[0]?.ID;
      if (id) {
        const message = (await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json()) as { Text: string };
        const userId = /userId=([0-9a-f-]+)/.exec(message.Text)?.[1];
        const token = /token=([A-Za-z0-9_-]+)/.exec(message.Text)?.[1];
        if (userId && token) {
          return { userId, token };
        }
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`No confirmation letter for ${email}`);
}
