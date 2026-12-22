// The routing report. Direct measurements run first, then this process is locked and only tunnels remain.
import fs from 'node:fs'; import { Wallet } from 'ethers'; import { guard } from './guard.mjs'; import { Gate, CHAINS } from './gate.mjs'; import { tryAll } from './leaks.mjs';
const OP = 'opBNB: balance and nonce', SEND = 'Send BNB until the receipt';
const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2); };
const mask = ip => ip.includes(':') ? ip.split(':').slice(0, 2).join(':') + ':…' : ip.split('.').slice(0, 1) + '.x.x.x';
const USDT = '0x55d398326f99059fF775485246999027B3197955', pad = a => a.slice(2).toLowerCase().padStart(64, '0');
const flows = a => [
  ['Account overview', [['eth_getBalance', [a, 'latest']], ['eth_getTransactionCount', [a, 'latest']], ['eth_call', [{ to: USDT, data: '0x70a08231' + pad(a) }, 'latest']]]],
  ['Prepare a transfer', [['eth_gasPrice', []], ['eth_getTransactionCount', [a, 'pending']], ['eth_estimateGas', [{ from: a, to: a, value: '0x0' }]]]],
  ['Read a token contract', [['eth_call', [{ from: a, to: USDT, data: '0x18160ddd' }, 'latest']], ['eth_call', [{ from: a, to: USDT, data: '0x313ce567' }, 'latest']], ['eth_getCode', [USDT, 'latest']]]],
];
const post = u => async b => (await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
/// From signing to the receipt. It sends 0 BNB from the account to itself, so it only costs gas.
async function transfer(send, wallet) {
  const ask = async (method, params) => { const j = await send({ jsonrpc: '2.0', id: 1, method, params }); if (j.error) throw Error(j.error.message); return j.result; };
  const nonce = +await ask('eth_getTransactionCount', [wallet.address, 'pending']), gasPrice = BigInt(await ask('eth_gasPrice', []));
  const hash = await ask('eth_sendRawTransaction', [await wallet.signTransaction({ to: wallet.address, value: 0, nonce, gasPrice, gasLimit: 21_000, chainId: 56, type: 0 })]);
  for (const end = Date.now() + 60_000; Date.now() < end;) { if (await ask('eth_getTransactionReceipt', [hash])) return hash; await new Promise(r => setTimeout(r, 300)); }
  throw Error('no receipt within a minute');
}
export async function report(rounds = 8) {
  const payer = process.env.BACKROAD_TEST_KEY && new Wallet(process.env.BACKROAD_TEST_KEY), sends = 3, hashes = [];
  const people = [Wallet.createRandom().address, Wallet.createRandom().address], direct = {}, mixed = {}, failed = {};
  const ask = async (send, list) => { const j = await send(list.map(([method, params], i) => ({ jsonrpc: '2.0', id: i, method, params }))); const bad = [j].flat().find(x => x.error || x.result === undefined); if (bad) throw Error(bad.error?.message ?? 'no result'); };
  const measure = async (into, send) => { for (let r = 0; r < rounds; r++) for (const [name, list] of flows(people[0])) { const t = performance.now(); try { await ask(send, list); (into[name] ??= []).push(performance.now() - t); } catch (e) { if (into === mixed) failed[name] = (failed[name] ?? 0) + 1; } } };
  const extra = async (into, bsc, opbnb) => {
    const time = async (name, n, f) => { for (let i = 0; i < n; i++) { await new Promise(r => setTimeout(r, 700)); /* longer than the gate remembers an answer */ const t = performance.now(); try { const x = await f(); (into[name] ??= []).push(performance.now() - t); if (into === mixed && typeof x === 'string') hashes.push(x); } catch (e) { if (into === mixed) failed[name] = (failed[name] ?? 0) + 1; else throw e; } } };
    await time(OP, rounds, () => ask(opbnb, flows(people[0])[0][1].slice(0, 2)));
    if (payer) await time(SEND, sends, () => transfer(bsc, payer));
  };
  console.log('1/3 direct, for comparison');
  const control = await tryAll();
  const home = (await (await fetch('https://api.ipify.org?format=json')).json()).ip;
  await measure(direct, post(CHAINS.bsc.rpc[0])); await extra(direct, post(CHAINS.bsc.rpc[0]), post(CHAINS.opbnb.rpc[0]));

  const own = []; guard(() => false, s => own.push(s)); // from here on nothing leaves this process
  const gate = new Gate();
  console.log('2/3 connecting three tunnels');
  gate.lane('bsc', null); for (const a of people) await gate.handle('bsc', { id: 1, method: 'eth_getBalance', params: [a, 'latest'] });
  const lanes = await gate.check();
  console.log('3/3 the same flows through the mixnet');
  await measure(mixed, b => gate.handle('bsc', b)); await extra(mixed, b => gate.handle('bsc', b), b => gate.handle('opbnb', b));
  const outside = {}; for (const s of gate.sockets) { const k = `${s.port === 9001 ? 'Nym entry node' : s.allowed ? s.host : 'anything else'}${s.allowed ? ':' + s.port : ''} ${s.allowed ? 'allowed' : 'blocked'}`; outside[k] = (outside[k] ?? 0) + 1; }
  const names = Object.fromEntries([['shared', 'shared'], [people[0].toLowerCase(), 'account A'], [people[1].toLowerCase(), 'account B']]);
  const out = {
    date: new Date().toISOString(), node: process.version, provider: { direct: CHAINS.bsc.rpc[0], lanes: gate.status().lanes.map(l => ({ lane: names[l.name], provider: l.provider, connectMs: l.connectMs })) },
    ip: { direct: mask(home), lanes: lanes.map(l => ({ lane: names[l.lane], entry: l.entry, exit: l.exit, differsFromDirect: l.exit !== home, bypass: l.leak, ways: l.ways })) }, control, sent: hashes,
    sockets: { gate: own.length, tunnels: outside },
    latency: [...flows(people[0]).map(([name, list]) => [name, list.length, rounds]), [OP, 2, rounds], ...(payer ? [[SEND, 'about 5', sends]] : [])].map(([name, requests, rounds]) => ({ flow: name, requests, rounds, directMedianMs: median(direct[name] ?? [NaN]), mixnetMedianMs: median(mixed[name] ?? [NaN]), mixnetMaxMs: Math.round(Math.max(...(mixed[name] ?? [NaN]))), failed: failed[name] ?? 0 })),
  };
  gate.close();
  const table = (h, rows) => `| ${h.join(' | ')} |\n|${h.map(() => '---').join('|')}|\n${rows.map(r => `| ${r.join(' | ')} |`).join('\n')}\n`;
  const md = `# Routing report\n\nMeasured ${out.date} with Node ${out.node} on BNB Smart Chain mainnet. Create your own with \`npm run report\`.\n\n## Addresses\n\nWithout Backroad the RPC provider sees ${out.ip.direct} (shortened).\n\n${table(['Tunnel', 'Entry node', 'Exit address', 'RPC provider', 'Differs from direct', 'Eight ways around the tunnel'], out.ip.lanes.map(l => [l.lane, l.entry, l.exit, out.provider.lanes.find(x => x.lane === l.lane).provider, l.differsFromDirect ? 'yes' : 'NO', l.bypass]))}\n## Ways around the tunnel\n\nThe same eight attempts, first in a process without the guard, then inside every tunnel.\n\n${table(['Attempt', 'Without the guard', ...out.ip.lanes.map(l => l.lane)], Object.keys(control).map(k => [k, control[k] === 'open' ? 'gets out' : 'does not work in this network', ...out.ip.lanes.map(l => l.ways[k])]))}\n## Connections opened\n\nThe endpoint itself: ${own.length}. Its tunnels:\n\n${table(['Target', 'Connections'], Object.entries(outside))}\n## Latency\n\n${table(['Flow', 'Requests', 'Direct, median', 'Mixnet, median', 'Mixnet, slowest', 'Failed'], out.latency.map(l => [l.flow, l.requests, l.directMedianMs + ' ms', l.mixnetMedianMs + ' ms', l.mixnetMaxMs + ' ms', `${l.failed} of ${l.rounds}`]))}${hashes.length ? `\nTransactions sent through the mixnet: ${hashes.map(h => '`' + h + '`').join(', ')}\n` : ''}`;
  fs.writeFileSync('routing-report.json', JSON.stringify(out, null, 2)); fs.writeFileSync('routing-report.md', md); console.log('\n' + md);
  process.exit(out.ip.lanes.every(l => l.differsFromDirect && !l.bypass.startsWith('LEAK')) ? 0 : 1);
}
