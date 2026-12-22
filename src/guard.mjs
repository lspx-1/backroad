// Watches every way out of this process. All TCP code in Node (fetch, WebSocket, http, tls) ends in
// Socket.connect. Name lookups and UDP do not, so they are guarded on their own.
import net from 'node:net'; import dns from 'node:dns'; import dgram from 'node:dgram'; import { syncBuiltinESMExports } from 'node:module';

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|::1)$/;
export const denied = []; // hosts that were refused, for the leak test
const blocked = (what, host, port) => (denied.push(host), Object.assign(Error(`backroad blocked ${what} to ${host}${port ? ':' + port : ''}`), { code: 'EBLOCKED' }));
/// `allow(host, port)` decides, `note({host, port, allowed})` records.
export function guard(allow, note = () => {}) {
  const names = new Set(); // names may be looked up only for a connection that was allowed
  const real = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    const o = Array.isArray(args[0]) ? args[0][0] : args[0];
    const opt = typeof o === 'object' ? o : { port: o, host: typeof args[1] === 'string' ? args[1] : 'localhost' };
    if (opt.path) return real.apply(this, args); // a pipe on this machine
    const host = opt.host ?? 'localhost', port = +opt.port;
    if (LOOPBACK.test(host)) return real.apply(this, args);
    const allowed = allow(host, port);
    note({ host, port, allowed });
    if (allowed) { names.add(host); return real.apply(this, args); }
    process.nextTick(() => this.destroy(blocked('a direct connection', host, port)));
    return this;
  };
  const known = host => LOOPBACK.test(host) || net.isIP(host) || names.has(host);
  const refuse = host => { note({ host, port: 'DNS', allowed: false }); return blocked('a name lookup', host); };
  for (const o of [dns, dns.Resolver.prototype]) for (const k of Object.getOwnPropertyNames(o).filter(k => /^(lookup|resolve|reverse)/.test(k) && typeof o[k] === 'function')) {
    const f = o[k]; o[k] = function (host, ...rest) { if (k === 'lookup' && known(host)) return f.call(this, host, ...rest); const e = refuse(host); process.nextTick(rest.at(-1), e); };
  }
  for (const o of [dns.promises, dns.promises.Resolver.prototype]) for (const k of Object.getOwnPropertyNames(o).filter(k => /^(lookup|resolve|reverse)/.test(k) && typeof o[k] === 'function')) {
    const f = o[k]; o[k] = async function (host, ...rest) { if (k === 'lookup' && known(host)) return f.call(this, host, ...rest); throw refuse(host); };
  }
  for (const k of ['send', 'connect']) dgram.Socket.prototype[k] = function (...args) {
    const host = args.findLast(x => typeof x === 'string') ?? '?'; note({ host, port: 'UDP', allowed: false });
    const e = blocked('a UDP packet', host), cb = args.findLast(x => typeof x === 'function'); process.nextTick(() => cb ? cb(e) : this.emit('error', e));
  };
  syncBuiltinESMExports();
}
/// What a tunnel needs in the clear: the Nym directory, and the entry node (WebSocket on port 9001).
export const nymOnly = (host, port) => host === 'validator.nymtech.net' || port === 9001;
