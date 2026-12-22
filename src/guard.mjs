// Watches every socket this process opens. All network code in Node (fetch, WebSocket, http, tls)
// ends in Socket.connect, so nothing gets out without passing here.
import net from 'node:net';

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|::1)$/;
/// `allow(host, port)` decides, `note({host, port, allowed})` records.
export function guard(allow, note = () => {}) {
  const real = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    const o = Array.isArray(args[0]) ? args[0][0] : args[0];
    const opt = typeof o === 'object' ? o : { port: o, host: typeof args[1] === 'string' ? args[1] : 'localhost' };
    if (opt.path) return real.apply(this, args); // a pipe on this machine
    const host = opt.host ?? 'localhost', port = +opt.port;
    if (LOOPBACK.test(host)) return real.apply(this, args);
    const allowed = allow(host, port);
    note({ host, port, allowed });
    if (allowed) return real.apply(this, args);
    process.nextTick(() => this.destroy(Object.assign(Error(`backroad blocked a direct connection to ${host}:${port}`), { code: 'EBLOCKED' })));
    return this;
  };
}
/// What a tunnel needs in the clear: the Nym directory, and the entry node (WebSocket on port 9001).
export const nymOnly = (host, port) => host === 'validator.nymtech.net' || port === 9001;
