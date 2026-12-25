import { createHash } from "node:crypto";

const WINDOW = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;
const MAX_ENTRIES = 10000;

export const LOGIN_LIMIT_MESSAGE = "Too many login attempts, try again later";
export const LOGIN_FAILED_MESSAGE = "Invalid account credentials";

// Counts password attempts per client address and account name. An attempt is
// counted before the password is checked, so parallel requests cannot exceed the limit.
export class LoginLimit {
  // Insertion order is also expiry order, because a window never moves once it starts.
  private entries = new Map<string, { until: number; count: number }>();
  constructor(private maxEntries = MAX_ENTRIES) {}

  // The hash keeps an entry small however long the submitted name is.
  key(ip: string | undefined, name: string) {
    return createHash("sha256").update(JSON.stringify([ip || "unknown", name])).digest("hex");
  }

  take(key: string, now = Date.now()) {
    let entry = this.entries.get(key);
    if (!entry || entry.until <= now) {
      this.entries.delete(key);
      // When full, drop the oldest window instead of refusing new clients.
      if (this.entries.size >= this.maxEntries)
        this.entries.delete(this.entries.keys().next().value!);
      entry = { until: now + WINDOW, count: 0 };
      this.entries.set(key, entry);
    }
    if (entry.count >= MAX_ATTEMPTS) return false;
    entry.count++;
    return true;
  }

  // A server error says nothing about the password, so it does not count.
  release(key: string) {
    const entry = this.entries.get(key);
    if (entry && entry.count > 0) entry.count--;
  }

  reset(key: string) {
    this.entries.delete(key);
  }
}

// Shared by every password login, so switching endpoint does not give extra attempts.
export const loginLimit = new LoginLimit();

// No password matches this value, but checking one takes as long as for a real account.
const DUMMY_HASH = "pbkdf2:00000000000000000000000000000000:none";
export const comparableHash = (stored?: string | null) =>
  stored?.startsWith("pbkdf2:") ? stored : DUMMY_HASH;
