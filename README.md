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

Every RPC request of the wallet. This table lists every connection we know of, including the ones that stay direct.

| Flow | Route | Why, and what an observer sees |
|---|---|---|
| Balance, nonce, token and contract reads | mixnet | Through the tunnel of that account |
| Gas price, block number, logs without an account | mixnet | Through one shared tunnel, because they name nobody |
| Sending a signed transaction, waiting for its receipt | mixnet | Through the tunnel of the sender. A failed send is never repeated |
| Exit address check (`api.ipify.org`), only on your click | mixnet | The service sees the exit, not you |
| Wallet to Backroad | this computer | Plain HTTP on 127.0.0.1. Websites are turned away |
| Tunnel to the Nym directory (`validator.nymtech.net:443`) | direct | Needed to find the network. It sees your IP address and that you use Nym, not what you ask |
| Tunnel to its Nym entry node (port 9001) | direct | This is where the mixnet begins. The entry node sees your IP address, not the target |
| Name lookup of `validator.nymtech.net` and of the entry node | direct | Your DNS server learns that you use Nym. Every other name is refused |
| `npm install` | direct | Once, before anything runs |
| First part of `npm run report` | direct | On purpose, to compare. It uses throwaway addresses. Normal use never does this |
| Prices, token lists and updates of the wallet itself | outside Backroad | The wallet opens these on its own. Backroad cannot see or stop them |

The process with the endpoint opens no connection at all. Each tunnel runs in its own process with a guard below `fetch`, `http`, `tls`, `WebSocket`, name lookups and UDP. It lets through only the Nym directory and port 9001, which Nym entry nodes use. The guard does not verify that a server on port 9001 belongs to Nym. If a tunnel fails, the request fails. There is no direct fallback.

One request can name several of your accounts at once, for example a multicall that reads all balances. The provider of that tunnel then sees them together. `--strict` blocks such requests, but some wallets need them, so it is off by default.

A failed read is tried once more. A failed send is never repeated. A tunnel that stops answering is replaced, together with its RPC provider.

The first request of a new tunnel takes 4 to 15 seconds. Backroad keeps two spare tunnels ready, so a new account usually does not notice.

## Routing report

`npm run report` compares the addresses, tries eight ways around each tunnel and measures the flows, directly and through the mixnet. [Our run](docs/routing-report.md) on BNB Smart Chain mainnet and opBNB:

- Three tunnels had three exit addresses, all different from the direct one.
- We tried to leave each tunnel by fetch, http, tls, WebSocket, a plain call to an RPC provider, system DNS, direct DNS and UDP. All 24 attempts were blocked. Without the guard, seven of the eight ways get out on the same computer. The eighth, direct DNS, does not work in our network anyway.
- An account overview took 0.68 seconds (median of 8), compared with 0.07 seconds directly. Sending BNB until the receipt took 3 seconds instead of 0.8 (median of 3). Single requests can take much longer, the slowest flow needed 15.6 seconds. None of the 35 runs failed.
- The transactions of the last flow are real. They send 0 BNB from an account to itself. Set `BACKROAD_TEST_KEY` to repeat this part.

## Tested with a real wallet

We added Backroad to Noir Wallet 2.3.0 as a custom RPC for BNB Chain and sent BNB on mainnet: `0x3fd2fc40ae5071cefa77149147713a79e91f77dc3472ad474fef6a8874dfe53b`. The wallet looks up two addresses of its own, and each got its own tunnel. A transfer with ethers worked too: `0xe386c805e6b1e44f2805f0bf4d37b36b3d0c1cd35447d06689d6fadd4ff90b43`. We have not tried other wallets yet.

## Limits

- Backroad covers RPC requests. Your wallet may contact other servers for prices, token lists or updates, and websites you visit still see your address.
- Transactions are public on the chain. If you send BNB from one account to another, everyone can see it.
- Requests that name no account, such as the block number, share one tunnel. Someone who sees several providers could still compare timing.
- Right after the start, or when many accounts appear at once, a request can take up to 30 seconds.
- It keeps at most 6 tunnels open. Change this with `--lanes`. Each tunnel is a process of its own and uses about 110 MB of memory.
- The guard covers connections made by Node. It is not a firewall for the rest of your computer.
- Nobody has audited this code.

## Tests

`npm test` checks the routing, strict mode, sending, access from websites and the guard.
