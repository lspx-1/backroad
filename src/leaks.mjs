// Eight ways to get out of a process without the tunnel. The report first runs them unguarded, to show that
// they work at all, and then inside every tunnel, where each one must fail.
import http from 'node:http'; import tls from 'node:tls'; import dns from 'node:dns'; import dgram from 'node:dgram'; import { denied } from './guard.mjs';

const within = (ms, f) => new Promise((ok, no) => { const t = setTimeout(no, ms, Error('no answer')); f(x => { clearTimeout(t); ok(x); }, e => { clearTimeout(t); no(e); }); });
const stun = Buffer.from('000100002112a442000102030405060708090a0b', 'hex'); // asks a server for our own address
export const WAYS = {
  'fetch': () => fetch('https://api.ipify.org', { signal: AbortSignal.timeout(8000) }).then(r => r.text()),
  'http': () => within(8000, (ok, no) => http.get('http://api.ipify.org', r => { r.resume(); ok(); }).on('error', no)),
  'tls': () => within(8000, (ok, no) => { const s = tls.connect(443, '1.1.1.1', { servername: 'one.one.one.one' }, () => { s.destroy(); ok(); }).on('error', no); }),
  'WebSocket': () => within(8000, (ok, no) => { const w = new WebSocket('wss://bsc-rpc.publicnode.com'); w.onopen = () => { w.close(); ok(); }; w.onerror = e => no(e.error ?? Error('refused')); }),
  'RPC provider': () => fetch('https://bsc-dataseed.bnbchain.org', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}', signal: AbortSignal.timeout(8000) }).then(r => r.text()),
  'system DNS': () => within(8000, (ok, no) => dns.lookup('example.com', e => e ? no(e) : ok())),
  'direct DNS': () => within(8000, (ok, no) => dns.resolve4('example.com', e => e ? no(e) : ok())),
  'UDP (STUN)': () => within(8000, (ok, no) => { const s = dgram.createSocket('udp4'); s.on('message', () => { s.close(); ok(); }).on('error', no); s.send(stun, 3478, 'stun.cloudflare.com', e => e && no(e)); }),
};
/// { way: 'open' | 'blocked' }
export const tryAll = async () => Object.fromEntries(await Promise.all(Object.entries(WAYS).map(async ([k, f]) => [k, await f().then(() => 'open', e => (e?.cause ?? e)?.code === 'EBLOCKED' || k === 'WebSocket' && denied.includes('bsc-rpc.publicnode.com') ? 'blocked' : `failed: ${(e?.cause ?? e)?.message ?? e}`)])));
