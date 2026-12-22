// The local RPC endpoint. This process never talks to the internet, only its tunnels do.
import http from 'node:http'; import fs from 'node:fs';
import { Lane } from './lane.mjs'; import { Router } from './route.mjs';

export const CHAINS = {
  bsc: { id: 56, name: 'BNB Smart Chain', rpc: ['https://bsc-dataseed.bnbchain.org', 'https://bsc-rpc.publicnode.com', 'https://bsc-dataseed1.defibit.io', 'https://bsc-dataseed1.ninicoin.io'], explorer: 'https://bscscan.com' },
  opbnb: { id: 204, name: 'opBNB', rpc: ['https://opbnb-mainnet-rpc.bnbchain.org', 'https://opbnb-rpc.publicnode.com'], explorer: 'https://opbnb.bscscan.com' },
  'bsc-testnet': { id: 97, name: 'BNB Smart Chain Testnet', rpc: ['https://data-seed-prebsc-1-s1.bnbchain.org:8545', 'https://bsc-testnet-rpc.publicnode.com'], explorer: 'https://testnet.bscscan.com' },
};

// The only files the overview page may load.
const UI = { '/icon.svg': 'image/svg+xml', ...Object.fromEntries(['public-sans-400', 'public-sans-600', 'public-sans-700', 'plex-mono-400'].map(f => [`/${f}.woff2`, 'font/woff2'])) };

export class Gate {
  lanes = new Map(); routers = new Map(); log = []; sockets = []; shared = new Map();
  constructor({ maxLanes = 6, strict = false, spares = 0, lane = (...a) => new Lane(...a) } = {}) { Object.assign(this, { maxLanes, strict, wantSpares: spares, spares: [], makeLane: lane }); }
  router(chain) { if (!this.routers.has(chain)) this.routers.set(chain, new Router()); return this.routers.get(chain); }
  open(chain, name) {
    // The provider with the fewest lanes, so that accounts spread out.
    const pick = not => { const list = CHAINS[chain].rpc.filter(u => u !== not), busy = list.map(u => [...this.lanes.values(), ...this.spares].filter(x => x.provider === u).length); return list[busy.indexOf(Math.min(...busy))]; };
    const l = this.makeLane(name, pick(), (lane, s) => this.sockets.push({ at: Date.now(), lane: lane.name, ...s }), pick);
    l.chain = chain; return l;
  }
  /// Keeps unused tunnels ready. The first request of a tunnel takes 4 to 15 seconds, later ones about half a second,
  /// so a spare asks one harmless question ahead of time.
  warm(chain) {
    this.spares = this.spares.filter(l => l.chain === chain || (l.close(), false));
    while (this.spares.length < this.wantSpares) { const l = this.open(chain, 'spare'); this.spares.push(l); this.heat(l); }
  }
  async heat(l) { for (let i = 0; i < 5 && !l.closed; i++) try { await l.rpc('eth_gasPrice', []); l.warm = true; return; } catch { /* the lane has already asked for a new tunnel */ } }
  lane(chain, account) {
    const key = `${chain}:${account ?? 'shared'}`; let l = this.lanes.get(key);
    if (!l) {
      if (this.lanes.size >= this.maxLanes) { const old = [...this.lanes].filter(([, x]) => !x.calls?.size && !x.queue?.length).sort((a, b) => a[1].used - b[1].used)[0]; if (!old) throw Error('all lanes are busy'); old[1].close(); this.lanes.delete(old[0]); }
      const list = this.spares.filter(x => x.chain === chain); l = list.find(x => x.warm) ?? list[0];
      if (l) { this.spares.splice(this.spares.indexOf(l), 1); l.name = account ?? 'shared'; l.used = Date.now(); }
      else l = this.open(chain, account ?? 'shared');
      this.lanes.set(key, l); this.warm(chain);
    }
    return l;
  }
  async call(chain, method, params) {
    const c = CHAINS[chain];
    if (method === 'eth_chainId') return { result: '0x' + c.id.toString(16) };
    if (method === 'net_version') return { result: String(c.id) };
    const r = this.router(chain).route(method, params), t = Date.now();
    if (r.links.length && this.strict) return { error: { code: -32001, message: `backroad blocked ${method}: it would show the provider that ${r.links.length} accounts belong together` } };
    const e = { at: t, chain, method, lane: r.account ?? 'shared', links: r.links.length }; this.log.push(e); if (this.log.length > 500) this.log.shift();
    const run = async () => {
      const l = this.lane(chain, r.account); e.provider = new URL(l.provider).host;
      try { return await l.rpc(method, params); }
      catch (x) { if (method === 'eth_sendRawTransaction') throw x; return await this.lane(chain, r.account).rpc(method, params); } // reads may be repeated, sends never
    };
    try {
      // The same question from the same lane at the same moment is asked once.
      const key = JSON.stringify([chain, r.account, method, params]);
      const known = method !== 'eth_sendRawTransaction' && this.shared.get(key);
      const work = known || run(); if (!known) { this.shared.set(key, work); work.finally(() => setTimeout(() => this.shared.delete(key), 500)).catch(() => {}); }
      const a = await work; e.ms = Date.now() - t; e.ok = !a.error; return a;
    } catch (x) { e.ms = Date.now() - t; e.ok = false; return { error: { code: -32000, message: `backroad: ${x.message}. Nothing was sent around the mixnet.` } }; }
  }
  async handle(chain, body) {
    const one = async q => { const r = q && typeof q.method === 'string' ? await this.call(chain, q.method, q.params) : { error: { code: -32600, message: 'invalid request' } }; return { jsonrpc: '2.0', id: q?.id ?? null, ...r }; };
    return Array.isArray(body) ? Promise.all(body.map(one)) : one(body);
  }
  status() {
    return { strict: this.strict, lanes: [...this.lanes.values()].map(l => ({ name: l.name, chain: l.chain, provider: new URL(l.provider).host, entry: l.entry, exit: l.exit, state: l.state, requests: l.requests, connectMs: l.connectMs })), log: this.log.slice(-60).reverse(), blocked: this.sockets.filter(s => !s.allowed).length, sockets: this.sockets.length };
  }
  listen(port) {
    const page = fs.readFileSync(new URL('./page.html', import.meta.url));
    const server = http.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://x'), chain = u.pathname.slice(1) || 'bsc', json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      // Only names of this machine, so that a website cannot reach the endpoint by DNS rebinding.
      if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')) { res.writeHead(403); return res.end(); }
      if (req.method === 'GET' && UI[u.pathname]) { res.writeHead(200, { 'content-type': UI[u.pathname] }); return res.end(fs.readFileSync(new URL('./ui' + u.pathname, import.meta.url))); }
      if (req.method === 'GET' && u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return res.end(page); }
      if (req.method === 'GET' && u.pathname === '/status') return json(this.status());
      // Wallet extensions send an extension origin. Websites must go through the wallet.
      const o = req.headers.origin; if (o && /^(https?:|null)/.test(o) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return json({ error: 'websites must ask your wallet' }, 403);
      if (req.method === 'POST' && u.pathname === '/check') return json(await this.check().catch(e => ({ error: e.message })));
      if (req.method !== 'POST' || !Object.hasOwn(CHAINS, chain)) return json({ error: `use POST /${Object.keys(CHAINS).join(', /')}` }, 404);
      let s = ''; for await (const d of req) { s += d; if (s.length > 2e6) { res.writeHead(413); return res.end(); } }
      let b; try { b = JSON.parse(s); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'bad JSON' } }); }
      json(await this.handle(chain, b));
    });
    return new Promise((ok, no) => server.once('error', no).listen(port, '127.0.0.1', () => ok(server)));
  }
  /// Asks an echo service for the exit address of every lane, and tries to break out of each tunnel.
  async check() {
    if (!this.lanes.size) this.lane('bsc', null);
    return Promise.all([...this.lanes.values()].map(async l => {
      const ask = async () => JSON.parse((await l.fetch('https://api.ipify.org?format=json')).text).ip;
      const exit = l.exit = await ask().catch(ask); // a lane may be changing its tunnel right now
      const ways = await l.fetch('', undefined, true).then(r => JSON.parse(r.text)), n = Object.keys(ways).length, bad = Object.entries(ways).filter(([, v]) => v !== 'blocked');
      return { lane: l.name, chain: l.chain, entry: l.entry, exit, ways, leak: bad.length ? 'LEAK: ' + bad.map(([k, v]) => `${k} ${v}`).join(', ') : `all ${n} blocked` };
    }));
  }
  close() { for (const l of this.spares) l.close(); for (const l of this.lanes.values()) l.close(); }
}
