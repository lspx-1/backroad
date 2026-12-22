// Decides which account a request belongs to. Wallets ask for all their accounts at once, which tells
// the RPC provider that one person owns them. Here every account gets its own lane.
import { Transaction } from 'ethers';

const ADDRESS = /^0x[0-9a-f]{40}$/i, NOBODY = '0x' + '0'.repeat(40);
const low = a => typeof a === 'string' && ADDRESS.test(a) && a.toLowerCase() !== NOBODY ? a.toLowerCase() : null;

export class Router {
  accounts = new Set(); hashes = new Map();
  /// Returns { account, links }. `links` lists accounts that this single request ties together.
  route(method, params = []) {
    const own = a => { a = low(a); if (a) this.accounts.add(a); return a; };
    const p = params?.[0];
    switch (method) {
      case 'eth_getBalance': case 'eth_getTransactionCount': return { account: own(p), links: [] };
      case 'eth_sendRawTransaction': {
        const t = Transaction.from(p); this.hashes.set(t.hash, t.from.toLowerCase());
        return { account: own(t.from), links: [], sends: t.hash };
      }
      case 'eth_getTransactionByHash': case 'eth_getTransactionReceipt': return { account: this.hashes.get(String(p).toLowerCase()) ?? null, links: [] };
    }
    if (method === 'eth_call' || method === 'eth_estimateGas' || method === 'eth_createAccessList') own(p?.from);
    // Anywhere else, look for accounts we already know: call data, log topics, plain parameters.
    const text = JSON.stringify(params ?? []).toLowerCase(), found = [...this.accounts].filter(a => text.includes(a.slice(2)));
    const from = low(p?.from);
    return { account: from ?? found[0] ?? null, links: found.length > 1 ? found : [] };
  }
}
