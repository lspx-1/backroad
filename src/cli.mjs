#!/usr/bin/env node
import { guard } from './guard.mjs'; import { Gate, CHAINS } from './gate.mjs';
const args = process.argv.slice(2), flag = n => args.includes('--' + n), value = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
if (flag('help') || flag('h')) {
  console.log(`backroad [--port 8545] [--strict] [--lanes 6]   start the local RPC endpoint
backroad report                                  measure and write routing-report.md and .json`);
  process.exit(0);
}
if (args[0] === 'report') await (await import('./report.mjs')).report();
else {
  guard(() => false); // this process has no business on the internet, only its tunnels do
  const gate = new Gate({ spares: 2, strict: flag('strict'), maxLanes: Math.max(1, +value('lanes', 6) || 6) }), port = +value('port', 8545);
  try { await gate.listen(port); } catch (e) { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try --port ${port + 1}.` : e.message); process.exit(1); }
  gate.heat(gate.lane('bsc', null)); // connect now, so the first request does not wait
  console.log(`Backroad is running. Overview: http://127.0.0.1:${port}\n`);
  for (const [k, c] of Object.entries(CHAINS)) console.log(`  ${c.name.padEnd(26)} chain ${String(c.id).padEnd(4)} http://127.0.0.1:${port}/${k}`);
  const stop = () => { gate.close(); process.exit(0); }; process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
