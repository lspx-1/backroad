// A lane is one account's private way out: one tunnel, one RPC provider, one queue.
import { fork } from 'node:child_process';

const TUNNEL = new URL('./tunnel.mjs', import.meta.url);
export class Lane {
  constructor(name, provider, onSocket = () => {}, otherProvider = p => p, tunnel = TUNNEL) {
    Object.assign(this, { name, provider, onSocket, otherProvider, tunnel, calls: new Map(), seq: 0, queue: [], used: Date.now(), requests: 0, restarts: 0, entry: null, exit: null });
    this.wait('connecting'); this.start();
  }
  /// `ready` is pending whenever there is no working tunnel, so requests queue up behind it.
  wait(state) { this.state = state; this.ready = new Promise((ok, no) => { this.ok = ok; this.no = no; }); this.ready.catch(() => {}); }
  start() {
    const t = Date.now(), p = this.child = fork(this.tunnel, { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }), slow = setTimeout(() => p.kill(), 45_000);
    let gone = false;
    const end = () => {
      if (gone) return; gone = true; clearTimeout(slow);
      const quick = this.renewing; this.renewing = this.stale = false; this.exit = null;
      if (this.state === 'ready') this.wait('reconnecting'); else this.state = 'reconnecting';
      const open = [...this.calls.values()]; this.calls.clear(); for (const c of open) c.no(Error('the tunnel closed'));
      if (this.closed) return this.no(Error('lane closed'));
      this.restarts++; setTimeout(() => this.closed || this.start(), quick ? 0 : Math.min(1000 * this.restarts, 10_000));
    };
    p.on('exit', end); p.on('disconnect', () => { end(); p.kill(); }); p.on('error', () => {});
    p.on('message', m => {
      if (gone) return;
      if (m.socket) { if (m.socket.port === 9001) this.entry = m.socket.host; return this.onSocket(this, m.socket); }
      if (m.ready) { clearTimeout(slow); this.state = 'ready'; this.connectMs = Date.now() - t; return this.ok(); }
      const c = this.calls.get(m.id); if (!c) return;
      this.calls.delete(m.id); m.error ? c.no(Error(m.error)) : c.ok(m); if (this.stale) this.renew();
    });
  }
  /// A tunnel that stopped answering is replaced, together with the provider. A send in flight is never cut off.
  renew() {
    if (this.closed || this.renewing || this.state !== 'ready') return;
    if ([...this.calls.values()].some(c => c.send)) { this.stale = true; return; }
    this.renewing = true; this.provider = this.otherProvider(this.provider); this.wait('reconnecting'); this.child.kill();
  }
  async fetch(url, body, direct, { ms, send } = {}) {
    let timer; const late = new Promise((_, no) => { timer = setTimeout(no, 60_000, Error('no Nym tunnel within 60 seconds')); });
    try { await Promise.race([this.ready, late]); } finally { clearTimeout(timer); }
    return new Promise((ok, no) => {
      const id = ++this.seq; this.calls.set(id, { ok, no, send });
      this.child.send({ id, url, body, direct, ms }, e => { if (e && this.calls.delete(id)) no(Error('the tunnel closed')); });
    });
  }
  /// Requests that arrive together travel as one batch, because every trip through the mixnet costs about a second.
  rpc(method, params) {
    this.used = Date.now(); this.requests++;
    return new Promise((ok, no) => { this.queue.push({ method, params, ok, no }); if (this.queue.length === 1) setTimeout(() => this.flush(), 12); });
  }
  async flush() {
    const q = this.queue.splice(0, 50); if (this.queue.length) setTimeout(() => this.flush(), 0);
    const send = q.some(x => x.method === 'eth_sendRawTransaction'), list = q.map((x, i) => ({ jsonrpc: '2.0', id: i + 1, method: x.method, params: x.params }));
    let r;
    try { r = await this.fetch(this.provider, JSON.stringify(list.length === 1 ? list[0] : list), false, { send, ms: send ? 40_000 : 15_000 }); }
    catch (e) { this.renew(); return q.forEach(x => x.no(e)); }
    try {
      let j; try { j = JSON.parse(r.text); } catch { throw Error(`${new URL(this.provider).host} answered ${r.status} without JSON`); }
      const by = new Map([j].flat().map(x => [x.id, x]));
      q.forEach((x, i) => { const a = by.get(i + 1); a ? x.ok(a.error ? { error: a.error } : { result: a.result }) : x.no(Error(j.error?.message ?? 'the provider left out an answer')); });
    } catch (e) { q.forEach(x => x.no(e)); }
  }
  close() { this.closed = true; this.child.kill(); }
}
