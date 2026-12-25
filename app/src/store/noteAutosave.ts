import type { NoteType } from '@shared/lib/types';

// Link changes made before the links of the note were known.
export type LinkEdits = { added: number[]; removed: number[] };
export const applyLinkEdits = (links: number[], edits?: LinkEdits) => !edits ? links :
  [...links.filter(id => !edits.added.includes(id) && !edits.removed.includes(id)), ...edits.added];

export type Snapshot = {
  content: string;
  // Left out for a recovered edit whose type was not stored.
  type?: NoteType;
  // Left out when the note was opened without its links, so saving keeps them.
  references?: number[];
  linkEdits?: LinkEdits;
  attachments: { name: string; path: string; size: number; type: string }[];
  metadata?: Record<string, unknown>;
};
type Pending = { data: Snapshot; id?: number; token: string; attempted?: boolean; base?: string };
type Draft = { id?: number; data: Snapshot };
const UNOWNED = 'blinko:unowned-drafts';
type Host = {
  account(): string;
  write(data: Omit<Snapshot, 'linkEdits'> & { id?: number }): Promise<{ id: number; updatedAt: Date }>;
  findCreation(token: string): Promise<number | undefined>;
  read(id: number): Promise<string | undefined>;
  links(id: number): Promise<number[]>;
  acknowledged(id: number, data: Snapshot, created: boolean, closed: boolean, updatedAt: Date): void;
  warn(key: string): void;
};

// One writer per note. Only the newest unsent version is needed while a request is in flight.
export class NoteAutosaves {
  private writers = new Map<string, NoteWriter>();
  constructor(private host: Host) {}

  owner() { return String(this.host.account() || ''); }

  async links(id: number) { return this.host.links(id); }

  // The unsent new note, or the unsent edit of one note, of the signed in account.
  draft(id?: number): Snapshot | undefined {
    try {
      const item: Pending | null = JSON.parse(localStorage.getItem('blinko:pending:' + this.owner() + ':' + (id ?? 'new')) || 'null');
      return typeof item?.data?.content === 'string' ? item.data : undefined;
    } catch { return undefined; }
  }

  // The unsent edits of the signed in account.
  edits(): { id: number; content: string }[] {
    const prefix = 'blinko:pending:' + this.owner() + ':';
    return Object.keys(localStorage).filter(key => key.startsWith(prefix)).flatMap(key => {
      const id = Number(key.slice(prefix.length));
      const content = id ? this.draft(id)?.content : undefined;
      return content === undefined ? [] : [{ id, content }];
    });
  }

  get hasUnowned() { return !!localStorage.getItem(UNOWNED); }

  // Move drafts from the older storage to their account, or keep them for the next one that signs in.
  keep(account: string, drafts: Draft[]) {
    try {
      // The older storage also mirrors pending drafts. Those already have an owner.
      const unsent = drafts.filter(({ id, data }) => !Object.keys(localStorage).some(key => {
        if (!key.startsWith('blinko:pending:') || !key.endsWith(':' + (id ?? 'new'))) return false;
        try { return JSON.parse(localStorage.getItem(key)!).data.content.startsWith(data.content); } catch { return false; }
      }));
      if (account) unsent.forEach(draft => this.adopt(account, draft));
      else if (unsent.length) localStorage.setItem(UNOWNED, JSON.stringify([...this.unowned(), ...unsent]));
    } catch { this.host.warn('autosave-storage-error'); }
  }

  claim() {
    const account = this.owner();
    if (!account || !this.hasUnowned) return;
    try {
      const rest = this.unowned().filter(draft => !this.adopt(account, draft));
      if (rest.length) localStorage.setItem(UNOWNED, JSON.stringify(rest));
      else localStorage.removeItem(UNOWNED);
    } catch { this.host.warn('autosave-storage-error'); }
  }

  private unowned(): Draft[] { return JSON.parse(localStorage.getItem(UNOWNED) || '[]'); }

  private adopt(account: string, { id, data }: Draft) {
    const key = 'blinko:pending:' + account + ':' + (id ?? 'new');
    if (localStorage.getItem(key)) return false;
    // The original text is unknown. An empty base asks for review instead of overwriting the note.
    const item: Pending = { data, id, token: crypto.randomUUID(), base: id ? '' : undefined };
    localStorage.setItem(key, JSON.stringify(item));
    return true;
  }

  open(id?: number, base?: string) {
    const account = this.owner();
    if (!account) throw new Error('Sign in before saving');
    const key = 'blinko:pending:' + account + ':' + (id ?? 'new');
    let writer = this.writers.get(key);
    if (!writer) {
      writer = new NoteWriter(key, account, this.host, id, base, () => this.writers.delete(key));
      this.writers.set(key, writer);
    }
    return writer;
  }

  resume() {
    const prefix = 'blinko:pending:' + this.host.account() + ':';
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(prefix)) continue;
        const suffix = key.slice(prefix.length);
        if (suffix === 'new' || /^\d+$/.test(suffix)) this.open(suffix === 'new' ? undefined : Number(suffix));
      }
    } catch { this.host.warn('autosave-storage-error'); }
    for (const writer of this.writers.values()) writer.flush();
  }
}

class NoteWriter {
  private pending?: Pending;
  private running?: Promise<boolean>;
  private timer?: ReturnType<typeof setTimeout>;
  private retry = 0;
  private firstChange = 0;
  private durable = true;
  private last = '';
  private recovering = false;
  private finished = false;
  private token: string = crypto.randomUUID();
  private attempted = false;
  private originalId?: number;

  constructor(private key: string, private account: string, private host: Host,
    private id: number | undefined, private base: string | undefined, private release: () => void) {
    this.originalId = id;
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const item: Pending = JSON.parse(raw);
        if (!item.token || typeof item.data?.content !== 'string' || (id && item.id !== id)) throw Error();
        this.pending = item;
        this.token = item.token;
        this.id = item.id;
        this.base = item.base;
        this.attempted = !!item.attempted;
        this.recovering = true;
        this.finished = true;
      }
    } catch { host.warn('autosave-storage-error'); }
  }

  get saved() { return !this.pending && !!this.last; }
  attach() { this.finished = false; }

  private persist() {
    try {
      localStorage.setItem(this.key, JSON.stringify(this.pending));
      return true;
    } catch {
      this.host.warn('autosave-storage-error');
      return false;
    }
  }

  stage(data: Snapshot, reviewed = false) {
    if (reviewed) this.recovering = false;
    if (!this.pending) this.retry = 0;
    this.attach();
    // Leaving the links out does not take back link changes that are still waiting.
    const waiting = this.pending?.data;
    if (waiting && !data.references) {
      data = waiting.references
        ? { ...data, references: applyLinkEdits(waiting.references, data.linkEdits), linkEdits: undefined }
        : { ...data, linkEdits: data.linkEdits ?? waiting.linkEdits };
    }
    const json = JSON.stringify(data);
    if (this.pending && JSON.stringify(this.pending.data) === json) return this.durable;
    if (!this.pending && json === this.last) return true;
    if (!this.id && !this.attempted && !data.content.trim() && !data.attachments.length) {
      this.pending = undefined;
      clearTimeout(this.timer);
      try { localStorage.removeItem(this.key); } catch { return false; }
      return true;
    }
    this.pending = { data: JSON.parse(json), token: this.token, id: this.id, attempted: this.attempted, base: this.base };
    this.durable = this.persist();
    clearTimeout(this.timer);
    // Long uninterrupted typing still reaches the server at least every few seconds.
    this.firstChange ||= Date.now();
    this.timer = setTimeout(() => this.flush(), Math.min(450, Math.max(0, this.firstChange + 3000 - Date.now())));
    return this.durable;
  }

  finish() {
    this.finished = true;
    if (!this.pending && !this.running) this.release();
    else void this.flush();
  }

  flush(): Promise<boolean> {
    clearTimeout(this.timer);
    this.firstChange = 0;
    if (this.running) return this.running;
    if (!this.pending) return Promise.resolve(true);
    this.running = this.drain().finally(() => {
      this.running = undefined;
      if (this.finished && !this.pending) this.release();
    });
    return this.running;
  }

  private async drain() {
    try {
      while (this.pending) {
        if (String(this.host.account()) !== this.account) return false;
        const item = this.pending;
        if (this.recovering) {
          const raw = localStorage.getItem(this.key);
          if (!raw || JSON.parse(raw).token !== this.token) return false;
        }
        if (globalThis.navigator?.onLine === false) throw Error('Offline');
        if (!this.id && this.attempted) this.id = await this.host.findCreation(this.token);
        if (this.recovering && this.originalId && this.base !== undefined) {
          const remote = await this.host.read(this.originalId);
          if (remote !== this.base && remote !== item.data.content) {
            this.host.warn('autosave-conflict');
            return false;
          }
        }
        const { linkEdits, ...data } = item.data;
        // The server replaces the whole set, so a change needs the links that are already there.
        if (linkEdits && this.id) data.references = applyLinkEdits(await this.host.links(this.id), linkEdits);
        this.recovering = false;
        if (String(this.host.account()) !== this.account) return false;
        if (!this.id) {
          this.attempted = item.attempted = true;
          this.persist();
        }
        const result = await this.host.write({
          ...data, id: this.id,
          metadata: this.originalId ? data.metadata : { ...data.metadata, blinkoDraftId: this.token },
        });
        if (!result?.id || (this.id && this.id !== result.id)) throw Error('Save not acknowledged');
        this.id = result.id;
        this.base = item.data.content;
        this.last = JSON.stringify(item.data);
        this.retry = 0;
        if (this.pending !== item) {
          this.pending.id = result.id;
          this.pending.base = this.base;
          this.persist();
          continue;
        }
        this.pending = undefined;
        this.durable = true;
        try {
          const raw = localStorage.getItem(this.key);
          if (raw && JSON.parse(raw).token === this.token) localStorage.removeItem(this.key);
        } catch { this.host.warn('autosave-storage-error'); }
        if (String(this.host.account()) === this.account) {
          this.host.acknowledged(result.id, item.data, !this.originalId, this.finished, result.updatedAt);
        }
      }
      return true;
    } catch {
      if (!this.retry) this.host.warn('autosave-pending');
      clearTimeout(this.timer);
      if (this.retry < 3) this.timer = setTimeout(() => this.flush(), [2000, 6000, 15000][this.retry++]);
      return false;
    }
  }
}
