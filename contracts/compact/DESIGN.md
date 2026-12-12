# U-Safe Midnight Contract Ledger Design (M099)

This file records the ledger state of the U-Safe Compact contract that will be
implemented on Midnight (Group 9) and mirrored by the mock ledger (Group 4).
It is written before the Compact contract exists so the design can be reviewed
independently of toolchain quirks. Midnight's Compact toolchain changes quickly;
if a named primitive (map, tree, counter, block time) differs in the real
language, use the real equivalent and record the deviation here.

## Ledger fields

### Global Merkle tree of enrolled commitments

A single Merkle tree (depth 20, matching `MERKLE_TREE_DEPTH`) whose leaves are:

```
leaf = H(universityId || epoch || commitment)
```

computed with the chain's native hash function (see M098, `keccak256`). Each
leaf is a student's commitment for a university within an academic epoch.

Alternative: one tree per university. This was considered but rejected because a
global tree lets a single membership proof prove enrollment in any university
and keeps the nullifier / commitment namespaces simple. The mock ledger keeps
one tree per university for simplicity; Midnight uses the global tree.

### University registry (map universityId -> university record)

Each university stores:

- registrar public key (authority to enroll students / change status)
- investigator public key (authority to change status of university-owned complaints)
- enrollment ceiling (max members)
- member count (current number of leaves in the tree for this university)
- current epoch
- active flag (suspended universities reject new enrollments and complaints)

### UGC public key

A single UGC authority public key (or the UGC multi-signature key hash). Used to
authorise `registerUniversity`, `setCeiling`, `suspendUniversity`,
`reinstateUniversity`, `reopen`, and to seal UGC-only complaint payloads.

### Epoch validity (map epoch -> validUntil)

For each university, each historical epoch records a `validUntil` timestamp
(current time + 14-day grace window when the epoch rotates). A proof built
against an old root is accepted only while its epoch is current or within its
grace window.

### Complaint id counter

A monotonic counter that mints sequential complaint ids (`c-000001`, …).

### Complaint records (map complaintId -> record)

Each complaint stores:

- university id
- category
- urgency
- owner role (`university` or `ugc`)
- payload hash (SHA-256 of the sealed off-chain payload blob)
- created time (block time at filing)
- deadline (computed from urgency + block time)
- status (`not_started`, `pending_investigation`, `finished`)
- escalated boolean
- reopened boolean
- support count
- outcome hash (set when finished)

### Nullifier sets

- Set of filing nullifiers (one per student per month per slot; prevents double filing)
- Set of support nullifiers (one per student per complaint; prevents double support)

## `buildWitness(universityId, commitment)`

Returns the Merkle membership witness for a student's commitment in the given
university's current tree:

- `root`: the current Merkle root (within the grace window)
- `path`: the sibling hashes from leaf to root
- `leafIndex`: the leaf position (used locally to build the path; never linked to an identity)

Implemented by the mock ledger (path in the university's tree) and later by
Midnight (path in the global tree). The student portal calls `buildWitness`
(via `GET /api/universities/:id/witness`) instead of downloading all leaves and
building the path locally, so the leaf index is never sent as a separate proof
field.

## What stays off-chain

Student secrets, commitments-to-email pairings, complaint text, accused details,
evidence files, and outcome messages are never stored on the ledger. The ledger
holds only hashes, nullifiers, counters, statuses, and public keys.
