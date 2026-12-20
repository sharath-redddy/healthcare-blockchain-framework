// Loopback-only JSON-RPC fixture. Hardhat executes real transactions.
// Tests can hold the parent-finalized head behind latest or interrupt reads.
const http = require('node:http');
const { once } = require('node:events');

async function fixture(upstream) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(upstream)) throw new Error('Loopback only.');
  const state = { height: null, outage: false, wrongNetwork: false };
  const server = http.createServer(async (req, res) => {
    try {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const call = JSON.parse(raw);
      if (call.method === 'eth_getBlockByNumber' && call.params[0] === 'finalized') {
        call.params[0] = state.height === null ? 'latest' : '0x' + state.height.toString(16);
      }
      res.setHeader('Content-Type', 'application/json');
      if (state.prunedBefore && call.method === 'eth_call' &&
          Number(call.params[1]) < state.prunedBefore) {
        return res.end(JSON.stringify({ id: call.id, jsonrpc: '2.0',
          error: { code: -32000, message: 'Historical state unavailable' } }));
      }
      if (state.outage) return res.end(JSON.stringify({
        id: call.id, jsonrpc: '2.0', error: { code: -32000, message: 'Simulated outage' },
      }));
      if (state.wrongNetwork && call.method === 'eth_chainId') {
        return res.end(JSON.stringify({ id: call.id, jsonrpc: '2.0', result: '0x1' }));
      }
      const reply = await fetch(upstream, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(call),
      });
      res.end(await reply.text());
    } catch { res.writeHead(502).end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  state.url = 'http://127.0.0.1:' + server.address().port;
  state.stop = () => { server.close(); server.closeAllConnections(); };
  return state;
}
module.exports = { fixture };
