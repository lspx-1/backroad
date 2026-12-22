# Backroad

Backroad is a local RPC endpoint for BNB Chain. It takes your wallet's requests through the Nym mixnet, with a separate tunnel for each account.

![The overview page](docs/overview.png)

## Why

Your wallet tells its RPC provider two things that never appear on the chain:

1. **Your IP address**, together with every address you look up and every transaction you send.
2. **Which accounts belong together.** A wallet asks for all its accounts from one connection, often in one request.

A VPN or a single tunnel hides the first and still shows the second. Backroad gives each account its own Nym identity, entry node, exit address and, where possible, its own RPC provider.

## Start

You need Node 22 or newer.

```
npm install
npm start
```

Open http://127.0.0.1:8545 and add the RPC URL shown there to your wallet as a custom network. BNB Smart Chain, opBNB and the BNB Smart Chain testnet are ready to use.

- `npm start -- --strict` also blocks single requests that name several of your accounts, such as multicall balance checks.
- `npm start -- --port 8600` uses another port.

## What goes through the mixnet

Everything. The endpoint opens no internet connection at all. Each tunnel runs in its own process, where a guard sits below `fetch`, `http`, `tls` and `WebSocket` and allows only the Nym directory and Nym entry nodes. If a tunnel fails, the request fails. There is no direct fallback.

A failed read is tried once more. A failed send is never repeated.

## Routing report

`npm run report` compares the addresses, tries to break out of each tunnel and measures three flows. [Our run](docs/routing-report.md) on BNB Smart Chain mainnet:

- Three lanes had three exit addresses, all different from the direct one. All three attempts to bypass a tunnel were blocked.
- The flows took 0.9 to 1.6 seconds (median), compared with 0.07 seconds directly. None of the 24 runs failed.

A real transfer sent through Backroad with ethers: `0xe386c805e6b1e44f2805f0bf4d37b36b3d0c1cd35447d06689d6fadd4ff90b43`. It took 11.5 seconds from the start to the receipt, including the setup of a new tunnel.

## Limits

- Backroad covers RPC requests. Your wallet may contact other servers for prices, token lists or updates, and websites you visit still see your address.
- Transactions are public on the chain. If you send BNB from one account to another, everyone can see it.
- Requests that name no account, such as the block number, share one lane. Someone who sees several providers could still compare timing.
- The first request of a new account waits for its tunnel, usually 5 to 10 seconds.
- It keeps at most 6 lanes open. Change this with `--lanes`.
- The guard covers connections made by Node. It is not a firewall for the rest of your computer.
- Nobody has audited this code.

## Tests

`npm test` checks the routing, strict mode, sending, access from websites and the guard.
