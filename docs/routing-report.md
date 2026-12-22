# Routing report

Measured 2026-12-22T20:21:16.371Z with Node v22.22.1 on BNB Smart Chain mainnet. Create your own with `npm run report`.

## Addresses

Without Backroad the RPC provider sees 152.x.x.x (shortened).

| Tunnel | Entry node | Exit address | RPC provider | Differs from direct | Eight ways around the tunnel |
|---|---|---|---|---|---|
| shared | mainnet-gateway1.nymte.ch | 152.53.0.11 | bsc-dataseed.bnbchain.org | yes | all 8 blocked |
| account A | exits-nl-04.aurorasky.org | 85.17.180.65 | bsc-rpc.publicnode.com | yes | all 8 blocked |
| account B | gw-hu-02.nym.aethergate.org | 217.28.130.220 | bsc-dataseed1.defibit.io | yes | all 8 blocked |

## Ways around the tunnel

The same eight attempts, first in a process without the guard, then inside every tunnel.

| Attempt | Without the guard | shared | account A | account B |
|---|---|---|---|---|
| fetch | gets out | blocked | blocked | blocked |
| http | gets out | blocked | blocked | blocked |
| tls | gets out | blocked | blocked | blocked |
| WebSocket | gets out | blocked | blocked | blocked |
| RPC provider | gets out | blocked | blocked | blocked |
| system DNS | gets out | blocked | blocked | blocked |
| direct DNS | does not work in this network | blocked | blocked | blocked |
| UDP (STUN) | gets out | blocked | blocked | blocked |

## Connections opened

The endpoint itself: 0. Its tunnels:

| Target | Connections |
|---|---|
| validator.nymtech.net:443 allowed | 15 |
| Nym entry node:9001 allowed | 10 |
| anything else blocked | 24 |

## Latency

| Flow | Requests | Direct, median | Mixnet, median | Mixnet, slowest | Failed |
|---|---|---|---|---|---|
| Account overview | 3 | 67 ms | 680 ms | 893 ms | 0 of 8 |
| Prepare a transfer | 3 | 68 ms | 620 ms | 7276 ms | 0 of 8 |
| Read a token contract | 3 | 67 ms | 1296 ms | 1738 ms | 0 of 8 |
| opBNB: balance and nonce | 2 | 132 ms | 1109 ms | 13587 ms | 0 of 8 |
| Send BNB until the receipt | about 5 | 824 ms | 2987 ms | 15609 ms | 0 of 3 |

Transactions sent through the mixnet: `0x3b59c916e07b697aa18afd037115091a929017ee633e3ce1dc24707fabf0f570`, `0xc17a8c9eacd37627c30ba579501c80d94c8f557d00e4fc80588e32ba137211b3`, `0xfaf77c272768887d44384cf10dad2e329b3a46c3cc00a2d9cb1f199abb17c17d`
