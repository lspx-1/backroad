# Routing report

Measured 2026-12-22T05:25:53.351Z with Node v22.22.1 on BNB Smart Chain mainnet. Create your own with `npm run report`.

## Addresses

Without Backroad the RPC provider sees 152.x.x.x (shortened).

| Lane | Entry node | Exit address | RPC provider | Differs from direct | Attempt to bypass the tunnel |
|---|---|---|---|---|---|
| shared | se1.oceanus-nym-vpn-exit.ch | 89.36.161.171 | bsc-dataseed.bnbchain.org | yes | backroad blocked a direct connection to api.ipify.org:443 |
| account A | ng1.oceanus-nym-vpn-exit.ch | 85.17.179.167 | bsc-rpc.publicnode.com | yes | backroad blocked a direct connection to api.ipify.org:443 |
| account B | nym-exit.node9.supermeia.com | 23.137.255.202 | bsc-dataseed1.defibit.io | yes | backroad blocked a direct connection to api.ipify.org:443 |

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
| Account overview | 3 | 67 ms | 910 ms | 1880 ms | 0 of 8 |
| Prepare a transfer | 3 | 67 ms | 1177 ms | 5788 ms | 0 of 8 |
| Read a token contract | 3 | 67 ms | 1640 ms | 1935 ms | 0 of 8 |
