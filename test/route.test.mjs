import test from 'node:test'; import assert from 'node:assert/strict'; import { execFile } from 'node:child_process';
import { Wallet } from 'ethers'; import { Router } from '../src/route.mjs'; import { Gate } from '../src/gate.mjs'; import { Lane } from '../src/lane.mjs';
const A = '0x' + 'a1'.repeat(20), B = '0x' + 'b2'.repeat(20), TOKEN = '0x' + 'cc'.repeat(20), pad = a => a.slice(2).padStart(64, '0');
const fake = made => (name, provider) => { const l = { name, provider, used: Date.now(), seen: [], calls: new Map(), queue: [], state: 'ready', async rpc(m, p) { this.seen.push([m, p]); return { result: '0x1' }; }, close() { this.closed = true; } }; made.push(l); return l; };

test('a batch for two accounts is split into two lanes with different providers', async () => {
  const made = [], g = new Gate({ lane: fake(made) });
  const r = await g.handle('bsc', [{ id: 7, method: 'eth_getBalance', params: [A, 'latest'] }, { id: 8, method: 'eth_getBalance', params: [B, 'latest'] }]);
  assert.deepEqual(r.map(x => x.id), [7, 8]);
  assert.deepEqual(made.map(l => l.name), [A, B]);
  assert.notEqual(made[0].provider, made[1].provider);
  assert.ok(made.every(l => l.seen.length === 1));
});
test('token balances and logs follow the account they are about', () => {
  const r = new Router(); r.route('eth_getBalance', [A]); r.route('eth_getBalance', [B]);
  assert.equal(r.route('eth_call', [{ to: TOKEN, data: '0x70a08231' + pad(B) }]).account, B);
  assert.equal(r.route('eth_getLogs', [{ topics: [null, '0x' + pad(A)] }]).account, A);
  assert.equal(r.route('eth_blockNumber').account, null);
  assert.equal(r.route('eth_call', [{ to: TOKEN, data: '0x18160ddd' }]).account, null);
});
test('a request that ties accounts together is reported, and blocked in strict mode', async () => {
  const multi = [{ to: TOKEN, data: '0xf0002ea9' + pad(A) + pad(B) }], made = [], g = new Gate({ strict: true, lane: fake(made) });
  await g.handle('bsc', [{ id: 1, method: 'eth_getBalance', params: [A] }, { id: 2, method: 'eth_getBalance', params: [B] }]);
  assert.match((await g.handle('bsc', { id: 3, method: 'eth_call', params: multi })).error.message, /2 accounts/);
  assert.ok(made.every(l => l.seen.length === 1));
});
test('a transaction and its receipt use the lane of the sender', async () => {
  const w = Wallet.createRandom(), raw = await w.signTransaction({ to: A, value: 1n, nonce: 0, gasLimit: 21000n, gasPrice: 1n, chainId: 56 }), r = new Router(), s = r.route('eth_sendRawTransaction', [raw]);
  assert.equal(s.account, w.address.toLowerCase());
  assert.equal(r.route('eth_getTransactionReceipt', [s.sends]).account, w.address.toLowerCase());
});
test('a failed send is never repeated, a failed read is', async () => {
  let n = 0; const g = new Gate({ lane: () => ({ provider: 'https://x.y', calls: new Map(), queue: [], async rpc() { n++; throw Error('down'); }, close() {} }) }), w = Wallet.createRandom();
  const raw = await w.signTransaction({ to: A, value: 1n, nonce: 0, gasLimit: 21000n, gasPrice: 1n, chainId: 56 });
  assert.match((await g.handle('bsc', { id: 1, method: 'eth_sendRawTransaction', params: [raw] })).error.message, /Nothing was sent around/); assert.equal(n, 1);
  await g.handle('bsc', { id: 1, method: 'eth_blockNumber' }); assert.equal(n, 3);
});
test('the oldest idle lane makes room', async () => {
  const made = [], g = new Gate({ maxLanes: 2, lane: fake(made) });
  for (const x of ['11', '22', '33']) await g.handle('bsc', { id: 1, method: 'eth_getBalance', params: ['0x' + x.repeat(20)] });
  assert.equal(g.lanes.size, 2); assert.ok(made[0].closed);
});
test('the guard stops fetch, http, tls and WebSocket, and lets loopback pass', async () => {
  const code = `import { guard, nymOnly } from './src/guard.mjs'; import http from 'node:http'; import https from 'node:https'; import tls from 'node:tls';
    guard(nymOnly); const out = [], t = f => new Promise(f).then(() => out.push('open'), e => out.push((e.cause ?? e).code ?? 'closed'));
    await t((o, n) => fetch('https://example.com').then(o, n)); await t((o, n) => http.get('http://example.com', o).on('error', n)); await t((o, n) => https.get('https://example.com', o).on('error', n));
    await t((o, n) => tls.connect(443, 'example.com', o).on('error', n)); await t((o, n) => { const w = new WebSocket('wss://example.com'); w.onopen = o; w.onerror = () => n({ code: 'EBLOCKED' }); });
    const s = http.createServer((q, r) => r.end('ok')); await new Promise(r => s.listen(0, r)); await t((o, n) => fetch('http://127.0.0.1:' + s.address().port).then(o, n)); s.close(); console.log(out.join());process.exit()`;
  const out = await new Promise((ok, no) => execFile(process.execPath, ['--input-type=module', '-e', code], { cwd: new URL('..', import.meta.url) }, (e, o) => e ? no(e) : ok(o.trim())));
  assert.equal(out, 'EBLOCKED,EBLOCKED,EBLOCKED,EBLOCKED,EBLOCKED,open');
});
test('no way around the tunnel is open: names, UDP and every kind of connection', async () => {
  const code = `import { guard, nymOnly } from './src/guard.mjs'; import { tryAll } from './src/leaks.mjs'; guard(nymOnly); console.log(JSON.stringify(await tryAll())); process.exit()`;
  const out = JSON.parse(await new Promise((ok, no) => execFile(process.execPath, ['--input-type=module', '-e', code], { cwd: new URL('..', import.meta.url) }, (e, o) => e ? no(e) : ok(o))));
  assert.equal(Object.keys(out).length, 8); for (const [k, v] of Object.entries(out)) assert.equal(v, 'blocked', k);
});
test('websites and foreign host names are turned away', async () => {
  const g = new Gate({ lane: fake([]) }), s = await g.listen(0), u = `http://127.0.0.1:${s.address().port}`, post = (path, origin) => fetch(u + path, { method: 'POST', headers: { origin }, body: '{"id":1,"method":"eth_chainId"}' }).then(r => r.status);
  assert.deepEqual([await post('/bsc', 'https://evil.example'), await post('/check', 'https://evil.example'), await post('/bsc', 'null'), await post('/bsc', 'chrome-extension://abc')], [403, 403, 403, 200]);
  s.closeAllConnections(); s.close();
});
const lane = other => new Lane(A, 'https://one.example', () => {}, () => other ?? 'https://two.example', new URL('./fake-tunnel.mjs', import.meta.url));
test('a tunnel that stops answering is replaced, together with the provider', async () => {
  const l = lane(), before = (await l.rpc('x')).result;
  await assert.rejects(l.rpc('hang'), /timed out/); assert.equal(l.provider, 'https://two.example');
  assert.notEqual((await l.rpc('x')).result, before); l.close();
});
test('a send in flight is not cut off when its tunnel is due for replacement', async () => {
  const l = lane(); await l.ready;
  const send = l.rpc('eth_sendRawTransaction', ['0x']); await new Promise(r => setTimeout(r, 30));
  await assert.rejects(l.rpc('hang')); const pid = (await send).result; assert.ok(pid);
  assert.notEqual((await l.rpc('x')).result, pid); l.close();
});
test('a tunnel that dies does not take the program down, and requests wait for the next one', async () => {
  const l = lane(); await assert.rejects(l.rpc('die'), /tunnel closed/); assert.equal(l.state, 'reconnecting');
  assert.ok((await l.rpc('x')).result);
  l.child.kill(); const r = await Promise.allSettled([l.rpc('x'), l.rpc('y')]); assert.ok(r.every(x => x.status === 'fulfilled' || /tunnel closed/.test(x.reason.message))); assert.ok((await l.rpc('x')).result); l.close();
});
test('a new account takes over the spare tunnel, and a new spare is opened with another provider', async () => {
  const made = [], g = new Gate({ spares: 1, lane: fake(made) });
  await g.handle('bsc', { id: 1, method: 'eth_getBalance', params: [A] }); const spare = made[1]; assert.equal(spare.name, 'spare'); assert.notEqual(spare.provider, made[0].provider);
  await g.handle('bsc', { id: 1, method: 'eth_getBalance', params: [B] }); assert.equal(spare.name, B); assert.equal(made[2].name, 'spare'); assert.equal(g.lanes.size, 2);
});
