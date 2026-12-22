# Routing report

Measured 2026-12-22T05:41:23.844Z with Node v22.22.1 on BNB Smart Chain mainnet. Create your own with `npm run report`.

## Addresses

Without Backroad the RPC provider sees 152.x.x.x (shortened).

| Lane | Entry node | Exit address | RPC provider | Differs from direct | Attempt to bypass the tunnel |
|---|---|---|---|---|---|
| shared | nym-exit.node11.supermeia.com | 138.226.252.60 | bsc-dataseed.bnbchain.org | yes | backroad blocked a direct connection to api.ipify.org:443 |
| account A | mainnet-gateway2.nymte.ch | 57.129.203.159 | bsc-rpc.publicnode.com | yes | backroad blocked a direct connection to api.ipify.org:443 |
| account B | norway3.nymgateway.com | 57.131.34.216 | bsc-dataseed1.defibit.io | yes | backroad blocked a direct connection to api.ipify.org:443 |

## Connections opened

The endpoint itself: 0. Its tunnels:

| Target | Connections |
|---|---|
| validator.nymtech.net:443 allowed | 9 |
| Nym entry node:9001 allowed | 6 |
| api.ipify.org:443 blocked | 3 |

## Latency

| Flow | Requests | Direct, median | Mixnet, median | Mixnet, slowest | Failed |
|---|---|---|---|---|---|
| Account overview | 3 | 69 ms | 723 ms | 831 ms | 0 of 8 |
| Prepare a transfer | 3 | 66 ms | 713 ms | 5588 ms | 0 of 8 |
| Read a token contract | 3 | 66 ms | 843 ms | 1257 ms | 0 of 8 |
