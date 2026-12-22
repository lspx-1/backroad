// Stands in for a Nym tunnel: "die" ends it, "hang" never answers.
setTimeout(() => process.send({ ready: true }), 30);
process.on('disconnect', () => process.exit(0));
process.on('message', ({ id, body, ms }) => {
  const q = [JSON.parse(body)].flat(), m = q[0].method;
  if (m === 'die') process.exit(1);
  if (m === 'hang') return void setTimeout(() => process.send({ id, error: 'timed out' }), 20);
  setTimeout(() => process.send({ id, status: 200, text: JSON.stringify(q.map(x => ({ id: x.id, result: String(process.pid) }))) }), m === 'eth_sendRawTransaction' ? 150 : 5);
});
