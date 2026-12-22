// A lane is one account's private way out: one tunnel, one RPC provider, one queue.
import { fork } from 'node:child_process';

export class Lane {
  constructor(name, provider, onSocket = () => {}) {
    Object.assign(this, { name, provider, onSocket, calls: new Map(), seq: 0, queue: [], state: 'connecting', used: Date.now(), requests: 0, restarts: 0, entry: null, exit: null });
    this.start();
  }
  start() {
    const t = Date.now();
    this.state = 'connecting';
    this.ready = new Promise((ok, no) => { this.ok = ok; this.no = no; }); this.ready.catch(() => {});
    const p = this.child = fork(new URL('./tunnel.mjs', import.meta.url), { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const slow = setTimeout(() => p.kill(), 45_000);
    p.on('message', m => {
      if (m.socket) { if (m.socket.port === 9001) this.entry = m.socket.host; return this.onSocket(this, m.socket); }
      if (m.ready) { clearTimeout(slow); this.state = 'ready'; this.connectMs = Date.now() - t; this.ok(); return; }
      if (m.failed) { this.error = m.failed; return; }
      const c = this.calls.get(m.id); if (!c) return;
      this.calls.delete(m.id); m.error ? c.no(Error(m.error)) : c.ok(m);
    });
    p.on('exit', () => {
      clearTimeout(slow);
      for (const c of this.calls.values()) c.no(Error('the tunnel closed'));
      this.calls.clear();
      if (this.closed) return this.no(Error('lane closed'));
      this.state = 'reconnecting'; this.restarts++;
      const next = this.ok; setTimeout(() => { if (this.closed) return; this.start(); this.ready.then(next); }, Math.min(1000 * this.restarts, 10_000));
    });
  }
  async fetch(url, body, direct) {
    await Promise.race([this.ready, new Promise((_, no) => setTimeout(no, 60_000, Error('no Nym tunnel within 60 seconds')).unref())]);
    return new Promise((ok, no) => { const id = ++this.seq; this.calls.set(id, { ok, no }); this.child.send({ id, url, body, direct }); });
  }
  /// Requests that arrive together travel as one batch, because every trip through the mixnet costs about a second.
  rpc(method, params) {
    this.used = Date.now(); this.requests++;
    return new Promise((ok, no) => { this.queue.push({ method, params, ok, no }); if (this.queue.length === 1) setTimeout(() => this.flush(), 12); });
  }
  async flush() {
    const q = this.queue.splice(0, 50); if (this.queue.length) setTimeout(() => this.flush(), 0);
    const list = q.map((x, i) => ({ jsonrpc: '2.0', id: i + 1, method: x.method, params: x.params }));
    try {
      const r = await this.fetch(this.provider, JSON.stringify(list.length === 1 ? list[0] : list));
      let j; try { j = JSON.parse(r.text); } catch { throw Error(`${new URL(this.provider).host} answered ${r.status} without JSON`); }
      const by = new Map([j].flat().map(x => [x.id, x]));
      q.forEach((x, i) => { const a = by.get(i + 1); a ? x.ok(a.error ? { error: a.error } : { result: a.result }) : x.no(Error(j.error?.message ?? 'the provider left out an answer')); });
    } catch (e) { q.forEach(x => x.no(e)); }
  }
  close() { this.closed = true; this.child.kill(); }
}
