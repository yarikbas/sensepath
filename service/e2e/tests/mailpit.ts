/** Reads the letters with three words (the spoken password) from Mailpit, the cluster's fake mail server. */
const MAILPIT = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';

const read = new Set<string>();

/** The words of the newest letter that has not been read yet, as they stand in its subject. */
export async function wordsFromLetter(email: string, timeoutMs = 60_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const search = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    if (search.ok) {
      const found = (await search.json()) as { messages?: { ID: string; Subject: string }[] };
      const letter = found.messages?.[0];
      const words = letter?.Subject.split(': ')[1];
      if (letter && words && !read.has(letter.ID)) {
        read.add(letter.ID);
        return words;
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`No new letter for ${email}`);
}
