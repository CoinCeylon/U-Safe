# U-Safe Blockers

## M081 — Cardano preprod sponsor wallet (blocked on a human)

`scripts/cardano-ping.ts` (`npm run cardano:ping`) is implemented and connects to
Cardano preprod via public Koios (or Blockfrost when configured), printing the
latest block. Printing the sponsor address and a positive balance is blocked
until a human creates a Cardano preprod Lace sponsor wallet, funds it with at
least 10,000 test ADA from the preprod faucet, and adds `SPONSOR_MNEMONIC` to
the git-ignored `server/.env` file. Exact steps are in `docs/HUMAN_TODO.md`
(M081).

## M084 — UGC officer key hashes (blocked on a human)

`scripts/make-ugc-multisig.ts` (`npm run cardano:multisig`) is implemented and
tested, but generating the real `deployments/preprod.json` `ugcMultisig` entry
is blocked until a human provides three preprod payment key hashes in
`deployments/ugc-officers.json` (steps in `docs/HUMAN_TODO.md` M084).