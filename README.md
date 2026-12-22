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

Everything. The endpoint opens no internet connection at all. Each tunnel runs in its own process, where a guard sits below `fetch`, `http`, `tls` and `WebSocket` and allows only the Nym directory and port 9001, which Nym entry nodes use. If a tunnel fails, the request fails. There is no direct fallback.

A failed read is tried once more. A failed send is never repeated. A tunnel that stops answering is replaced, together with its RPC provider.

The first request of a new tunnel takes 4 to 15 seconds. Backroad keeps two spare tunnels ready, so a new account usually does not notice.

## Routing report

`npm run report` compares the addresses, tries to break out of each tunnel and measures three flows. [Our run](docs/routing-report.md) on BNB Smart Chain mainnet:

- Three lanes had three exit addresses, all different from the direct one. All three attempts to bypass a tunnel were blocked.
- The flows took 0.7 to 0.85 seconds (median), compared with 0.07 seconds directly. None of the 24 runs failed.

## Tested with a real wallet

We added Backroad to Noir Wallet 2.3.0 as a custom RPC for BNB Chain and sent BNB on mainnet: `0x3fd2fc40ae5071cefa77149147713a79e91f77dc3472ad474fef6a8874dfe53b`. The wallet looks up two addresses of its own, and each got its own tunnel. A transfer with ethers worked too: `0xe386c805e6b1e44f2805f0bf4d37b36b3d0c1cd35447d06689d6fadd4ff90b43`. We have not tried other wallets yet.

## Limits

- Backroad covers RPC requests. Your wallet may contact other servers for prices, token lists or updates, and websites you visit still see your address.
- Transactions are public on the chain. If you send BNB from one account to another, everyone can see it.
- Requests that name no account, such as the block number, share one lane. Someone who sees several providers could still compare timing.
- Right after the start, or when many accounts appear at once, a request can take up to 30 seconds.
- It keeps at most 6 lanes open. Change this with `--lanes`. Each tunnel is a process of its own and uses about 110 MB of memory.
- The guard covers connections made by Node. It is not a firewall for the rest of your computer.
- Nobody has audited this code.

## Tests

`npm test` checks the routing, strict mode, sending, access from websites and the guard.
