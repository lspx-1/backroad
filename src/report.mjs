// The routing report. Direct measurements run first, then this process is locked and only tunnels remain.
import fs from 'node:fs'; import { Wallet } from 'ethers'; import { guard } from './guard.mjs'; import { Gate, CHAINS } from './gate.mjs';
const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2); };
const mask = ip => ip.includes(':') ? ip.split(':').slice(0, 2).join(':') + ':…' : ip.split('.').slice(0, 1) + '.x.x.x';
const USDT = '0x55d398326f99059fF775485246999027B3197955', pad = a => a.slice(2).toLowerCase().padStart(64, '0');
const flows = a => [
  ['Account overview', [['eth_getBalance', [a, 'latest']], ['eth_getTransactionCount', [a, 'latest']], ['eth_call', [{ to: USDT, data: '0x70a08231' + pad(a) }, 'latest']]]],
  ['Prepare a transfer', [['eth_gasPrice', []], ['eth_getTransactionCount', [a, 'pending']], ['eth_estimateGas', [{ from: a, to: a, value: '0x0' }]]]],
  ['Read a token contract', [['eth_call', [{ from: a, to: USDT, data: '0x18160ddd' }, 'latest']], ['eth_call', [{ from: a, to: USDT, data: '0x313ce567' }, 'latest']], ['eth_getCode', [USDT, 'latest']]]],
];
export async function report(rounds = 8) {
  const people = [Wallet.createRandom().address, Wallet.createRandom().address], direct = {}, mixed = {}, failed = {};
  const ask = async (send, list) => { const j = await send(list.map(([method, params], i) => ({ jsonrpc: '2.0', id: i, method, params }))); const bad = [j].flat().find(x => x.error || x.result === undefined); if (bad) throw Error(bad.error?.message ?? 'no result'); };
  const measure = async (into, send) => { for (let r = 0; r < rounds; r++) for (const [name, list] of flows(people[0])) { const t = performance.now(); try { await ask(send, list); (into[name] ??= []).push(performance.now() - t); } catch (e) { if (into === mixed) failed[name] = (failed[name] ?? 0) + 1; } } };
  console.log('1/3 direct, for comparison');
  const home = (await (await fetch('https://api.ipify.org?format=json')).json()).ip;
  await measure(direct, async b => (await fetch(CHAINS.bsc.rpc[0], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json());

  const own = []; guard(() => false, s => own.push(s)); // from here on nothing leaves this process
  const gate = new Gate();
  console.log('2/3 connecting three lanes');
  gate.lane('bsc', null); for (const a of people) await gate.handle('bsc', { id: 1, method: 'eth_getBalance', params: [a, 'latest'] });
  const lanes = await gate.check();
  console.log('3/3 the same flows through the mixnet');
  await measure(mixed, b => gate.handle('bsc', b));
  const outside = {}; for (const s of gate.sockets) { const k = `${s.port === 9001 ? 'Nym entry node' : s.host}:${s.port} ${s.allowed ? 'allowed' : 'blocked'}`; outside[k] = (outside[k] ?? 0) + 1; }
  const names = Object.fromEntries([['shared', 'shared'], [people[0].toLowerCase(), 'account A'], [people[1].toLowerCase(), 'account B']]);
  const out = {
    date: new Date().toISOString(), node: process.version, provider: { direct: CHAINS.bsc.rpc[0], lanes: gate.status().lanes.map(l => ({ lane: names[l.name], provider: l.provider, connectMs: l.connectMs })) },
    ip: { direct: mask(home), lanes: lanes.map(l => ({ lane: names[l.lane], entry: l.entry, exit: l.exit, differsFromDirect: l.exit !== home, bypass: l.leak })) },
    sockets: { gate: own.length, tunnels: outside },
    latency: flows(people[0]).map(([name, list]) => ({ flow: name, requests: list.length, rounds, directMedianMs: median(direct[name] ?? [NaN]), mixnetMedianMs: median(mixed[name] ?? [NaN]), mixnetMaxMs: Math.round(Math.max(...(mixed[name] ?? [NaN]))), failed: failed[name] ?? 0 })),
  };
  gate.close();
  const table = (h, rows) => `| ${h.join(' | ')} |\n|${h.map(() => '---').join('|')}|\n${rows.map(r => `| ${r.join(' | ')} |`).join('\n')}\n`;
  const md = `# Routing report\n\nMeasured ${out.date} with Node ${out.node} on BNB Smart Chain mainnet. Create your own with \`npm run report\`.\n\n## Addresses\n\nWithout Backroad the RPC provider sees ${out.ip.direct} (shortened).\n\n${table(['Lane', 'Entry node', 'Exit address', 'RPC provider', 'Differs from direct', 'Attempt to bypass the tunnel'], out.ip.lanes.map(l => [l.lane, l.entry, l.exit, out.provider.lanes.find(x => x.lane === l.lane).provider, l.differsFromDirect ? 'yes' : 'NO', l.bypass]))}\n## Connections opened\n\nThe endpoint itself: ${own.length}. Its tunnels:\n\n${table(['Target', 'Connections'], Object.entries(outside))}\n## Latency\n\n${table(['Flow', 'Requests', 'Direct, median', 'Mixnet, median', 'Mixnet, slowest', 'Failed'], out.latency.map(l => [l.flow, l.requests, l.directMedianMs + ' ms', l.mixnetMedianMs + ' ms', l.mixnetMaxMs + ' ms', `${l.failed} of ${rounds}`]))}`;
  fs.writeFileSync('routing-report.json', JSON.stringify(out, null, 2)); fs.writeFileSync('routing-report.md', md); console.log('\n' + md);
  process.exit(out.ip.lanes.every(l => l.differsFromDirect && l.bypass !== 'LEAK') ? 0 : 1);
}
