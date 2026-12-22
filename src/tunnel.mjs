// One Nym tunnel in its own process. Own process means own Nym identity, own entry node, own exit.
import { guard, nymOnly } from './guard.mjs'; import { tryAll } from './leaks.mjs';
const send = m => process.connected && process.send(m);
guard(nymOnly, s => send({ socket: s }));
for (const k of ['log', 'info', 'debug', 'warn', 'error']) console[k] = () => {}; // the library is chatty
process.on('disconnect', () => process.exit(0));

const { setupMixTunnel, mixFetch, getTunnelState } = await import('@nymproject/mix-fetch');
process.on('message', async ({ id, url, body, direct, ms = 45_000 }) => {
  try {
    // `direct` is the leak test: it tries every way around the tunnel, and all of them must fail.
    if (direct) return send({ id, status: 200, text: JSON.stringify(await tryAll()) });
    const r = await mixFetch(url, { signal: AbortSignal.timeout(ms), ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body }) });
    send({ id, status: r.status, text: await r.text() });
  } catch (e) { send({ id, error: String(e.cause?.message ?? e.message ?? e) }); }
});
try { await setupMixTunnel({ connectTimeoutMs: 30_000 }); send({ ready: true }); }
catch (e) { send({ failed: String(e.message ?? e) }); setTimeout(() => process.exit(1), 50); }
setInterval(async () => { const s = await getTunnelState().catch(() => ({ state: 'failed' })); if (['failed', 'shutdown'].includes(s.state)) process.exit(1); }, 5000);
