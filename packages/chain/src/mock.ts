import type Database from "better-sqlite3";
import {
  bucketCount,
  computeZeroNodes,
  MERKLE_TREE_DEPTH,
  MerkleTree,
  Sha256Adapter,
  type MockProofData,
  verifyMembershipMock,
} from "@usafe/crypto";
import {
  CATEGORIES,
  DEMO_SLA_SECONDS,
  ENROLLMENT_GRACE_DAYS,
  MIN_GROUP_SIZE,
  NORMAL_DEADLINE_SECONDS,
  STATUSES,
  URGENT_DEADLINE_SECONDS,
  URGENCIES,
} from "@usafe/shared";
import type {
  Category,
  ComplaintListItem,
  ComplaintRecord,
  ComplaintViewerRole,
  EnrollCommitmentInput,
  EnrollCommitmentResult,
  BuildWitnessInput,
  BuildWitnessResult,
  FileComplaintInput,
  FileComplaintResult,
  GetComplaintInput,
  GetComplaintResult,
  GetHistoryInput,
  GetHistoryResult,
  GetLeavesInput,
  GetLeavesResult,
  GetRootsInput,
  GetRootsResult,
  GetStatsInput,
  GetStatsResult,
  GetNationalSummaryResult,
  UniversitySummaryRow,
  HistoryActorRole,
  ListComplaintsFilter,
  ListComplaintsResult,
  AddComplaintNoteInput,
  AddComplaintNoteResult,
  ListComplaintNotesInput,
  ListComplaintNotesResult,
  MarkEscalatedInput,
  MarkEscalatedResult,
  MembershipProof,
  OwnerRole,
  ReopenComplaintInput,
  ReopenComplaintResult,
  RedactedComplaintRecord,
  Status,
  StatsBreakdown,
  SupportComplaintInput,
  SupportComplaintResult,
  Urgency,
  UpdateStatusInput,
  UpdateStatusResult,
} from "@usafe/shared";
import { LedgerAdapter, LedgerAuthorizationError } from "./ledger.js";

const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

type TreeEntry = {
  tree: MerkleTree;
  leafCount: number;
};

type ComplaintRow = {
  id: string;
  university_id: string;
  category: string;
  urgency: string;
  staff_involved: number;
  owner_role: string;
  payload_hash: string;
  payload_locator: string | null;
  outcome_locator: string | null;
  outcome_locator_ugc: string | null;
  created_at: string;
  deadline_at: string;
  status: string;
  escalated: number;
  reopened: number;
  support_count: number;
  outcome_hash: string | null;
  last_updated_at: string;
};

/**
 * In-memory/SQLite mock implementation of `LedgerAdapter` for Groups 1-7.
 *
 * The mock is intentionally not anonymous: the proof carries the commitment and
 * Merkle path so the server can check membership, then discards it. Persistence
 * uses the `ml_*` tables created in M036.
 *
 * Methods not yet implemented in this milestone throw so that later milestones
 * (M038-M047) can fill them in one at a time.
 */
export class MockLedger implements LedgerAdapter {
  private readonly db: Database.Database;
  private readonly hashAdapter = new Sha256Adapter();
  private readonly zeroNodesPromise: Promise<Uint8Array[]>;
  private readonly trees = new Map<string, TreeEntry>();
  private readonly publish: (event: { type: string; id: string }) => void;

  constructor(
    db: Database.Database,
    options?: { publish?: (event: { type: string; id: string }) => void },
  ) {
    this.db = db;
    this.publish = options?.publish ?? (() => {});
    this.zeroNodesPromise = computeZeroNodes(
      MERKLE_TREE_DEPTH,
      this.hashAdapter,
    );
  }

  private publishEvent(event: { type: string; id: string }): void {
    try {
      this.publish(event);
    } catch {
      // Event publishing failures must not fail the action.
    }
  }

  // ------------------------------------------------------------------
  // Enroll commitment (M037)
  // ------------------------------------------------------------------

  /**
   * Computes everything an enrollment needs (leaf index, path, root) without
   * writing anything. `commit()` then performs the leaf/root inserts inside
   * the caller's SQLite transaction (M029), so ticket burn, ceiling check,
   * roster update and ledger writes all commit or roll back together.
   */
  async prepareEnrollment(input: EnrollCommitmentInput): Promise<{
    receipt: EnrollCommitmentResult;
    commit: () => void;
  }> {
    const university = this.getUniversity(input.universityId);
    if (university === null) {
      throw new Error(`unknown university: ${input.universityId}`);
    }
    // M075: a suspended university cannot accept new enrollments.
    if (university.status !== "active") {
      throw new Error("university is suspended");
    }
    const epoch = this.currentEpochNumber(input.universityId);
    if (epoch === null) {
      throw new Error(`unknown university: ${input.universityId}`);
    }

    const commitmentBytes = Buffer.from(input.commitment, "hex");
    if (commitmentBytes.length !== 32) {
      throw new Error("commitment must be a 32-byte hex value");
    }

    const existing = this.getLeavesInternal(input.universityId);
    if (existing.includes(input.commitment)) {
      throw new Error("duplicate commitment");
    }

    if (existing.length >= university.enrollmentCeiling) {
      throw new Error("enrollment ceiling reached");
    }

    const zeroNodes = await this.zeroNodesPromise;
    const tree = new MerkleTree(MERKLE_TREE_DEPTH, this.hashAdapter, zeroNodes);
    for (const hex of existing) {
      await tree.insert(Buffer.from(hex, "hex"));
    }

    const leafIndex = await tree.insert(commitmentBytes);
    const proof = tree.proof(leafIndex);
    const root = tree.getRoot();
    const now = new Date().toISOString();

    const insertLeaf = this.db.prepare(
      `INSERT INTO ml_leaves (university_id, epoch, leaf_index, commitment) VALUES (?, ?, ?, ?)`,
    );
    const insertRoot = this.db.prepare(
      `INSERT INTO ml_roots (university_id, epoch, root, created_at) VALUES (?, ?, ?, ?)`,
    );

    return {
      receipt: {
        leafIndex,
        path: proof.map((sibling) => Buffer.from(sibling).toString("hex")),
        root: toHex(root),
      },
      commit: () => {
        // Re-check under the caller's transaction: another request may have
        // enrolled between prepareEnrollment and commit.
        if (this.currentEpochNumber(input.universityId) !== epoch) {
          throw new Error("enrollment epoch changed, please retry");
        }
        const current = this.getLeavesInternal(input.universityId);
        if (current.includes(input.commitment)) {
          throw new Error("duplicate commitment");
        }
        if (current.length !== leafIndex) {
          throw new Error("enrollment state changed, please retry");
        }
        insertLeaf.run(input.universityId, epoch, leafIndex, input.commitment);
        insertRoot.run(input.universityId, epoch, toHex(root), now);
        this.trees.delete(input.universityId);
      },
    };
  }

  async enrollCommitment(
    input: EnrollCommitmentInput,
  ): Promise<EnrollCommitmentResult> {
    const prepared = await this.prepareEnrollment(input);
    const transaction = this.db.transaction(() => prepared.commit());
    transaction();
    return prepared.receipt;
  }

  /**
   * Starts an empty tree epoch and gives every root in the previous epoch a
   * fresh 14-day verification window. Leaves and nullifiers stay in their
   * original epochs; continuing students insert the same commitment anew.
   */
  async startNewEpoch(
    universityId: string,
  ): Promise<{ epoch: number; root: string }> {
    if (this.getUniversity(universityId) === null) {
      throw new Error(`unknown university: ${universityId}`);
    }
    const zeroNodes = await this.zeroNodesPromise;
    const root = toHex(zeroNodes[MERKLE_TREE_DEPTH]!);
    let nextEpoch = 0;
    const now = new Date().toISOString();
    const graceUntil = new Date(
      Date.now() + ENROLLMENT_GRACE_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();
    const transaction = this.db.transaction(() => {
      const currentEpoch = this.currentEpochNumber(universityId);
      if (currentEpoch === null) {
        throw new Error(`unknown university: ${universityId}`);
      }
      nextEpoch = currentEpoch + 1;
      this.db
        .prepare(
          `UPDATE ml_epochs
           SET is_current = 0, grace_until = ?
           WHERE university_id = ? AND epoch = ? AND is_current = 1`,
        )
        .run(graceUntil, universityId, currentEpoch);
      this.db
        .prepare(
          `INSERT INTO ml_epochs (university_id, epoch, created_at, grace_until, is_current)
           VALUES (?, ?, ?, NULL, 1)`,
        )
        .run(universityId, nextEpoch, now);
      this.db
        .prepare(
          `INSERT INTO ml_roots (university_id, epoch, root, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run(universityId, nextEpoch, root, now);
      this.trees.delete(universityId);
    });
    transaction();
    return { epoch: nextEpoch, root };
  }

  // ------------------------------------------------------------------
  // Get leaves (M037)
  // ------------------------------------------------------------------

  getLeaves(input: GetLeavesInput): Promise<GetLeavesResult> {
    return Promise.resolve({
      commitments: this.getLeavesInternal(input.universityId),
    });
  }

  // ------------------------------------------------------------------
  // Get roots (M037)
  // ------------------------------------------------------------------

  async getRoots(input: GetRootsInput): Promise<GetRootsResult> {
    const zeroNodes = await this.zeroNodesPromise;
    const zeroRoot = toHex(zeroNodes[MERKLE_TREE_DEPTH]!);
    const currentEpoch = this.currentEpochNumber(input.universityId);
    if (currentEpoch === null) {
      return { currentRoot: zeroRoot, roots: [zeroRoot] };
    }
    const currentRows = this.db
      .prepare(
        `SELECT root FROM ml_roots
         WHERE university_id = ? AND epoch = ?
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(input.universityId, currentEpoch) as Array<{ root: string }>;
    const currentRoot = currentRows[0]?.root ?? zeroRoot;

    const cutoff = new Date(
      Date.now() - ENROLLMENT_GRACE_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();
    const rows = this.db
      .prepare(
        `SELECT r.root, r.created_at, e.epoch, e.grace_until, e.is_current
         FROM ml_roots r
         JOIN ml_epochs e ON e.university_id = r.university_id AND e.epoch = r.epoch
         WHERE r.university_id = ?
         ORDER BY e.epoch DESC, r.created_at DESC, r.rowid DESC`,
      )
      .all(input.universityId) as Array<{
      root: string;
      created_at: string;
      epoch: number;
      grace_until: string | null;
      is_current: number;
    }>;
    const now = Date.now();
    const validRoots = rows.filter((row) => {
      if (row.epoch === currentEpoch && row.is_current === 1) {
        return row.root === currentRoot || row.created_at >= cutoff;
      }
      return (
        row.is_current === 0 &&
        row.grace_until !== null &&
        Date.parse(row.grace_until) > now
      );
    });

    // The current root is always valid, even when the university has had no
    // new enrollment for longer than the grace window (M037). Without this,
    // every existing student would be locked out after 14 quiet days.
    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const root of [currentRoot, ...validRoots.map((row) => row.root)]) {
      if (!seen.has(root)) {
        seen.add(root);
        deduped.push(root);
      }
    }

    return { currentRoot, roots: deduped };
  }

  // ------------------------------------------------------------------
  // Build membership witness (M099)
  // ------------------------------------------------------------------

  /**
   * Returns the Merkle membership witness for a commitment in the university's
   * current enrolled-student tree: the root, the sibling path from leaf to
   * root, and the leaf index. The commitment must already exist (enrolled).
   * Nothing from the witness is persisted or logged.
   */
  async buildWitness(input: BuildWitnessInput): Promise<BuildWitnessResult> {
    const leaves = this.getLeavesInternal(input.universityId);
    const leafIndex = leaves.indexOf(input.commitment);
    if (leafIndex < 0) {
      throw new Error(`commitment not found in university ${input.universityId}`);
    }

    const zeroNodes = await this.zeroNodesPromise;
    const tree = new MerkleTree(MERKLE_TREE_DEPTH, this.hashAdapter, zeroNodes);
    for (const hex of leaves) {
      await tree.insert(Buffer.from(hex, 'hex'));
    }
    const proof = tree.proof(leafIndex);
    const root = tree.getRoot();

    return {
      root: toHex(root),
      path: proof.map((sibling) => Buffer.from(sibling).toString('hex')),
      leafIndex,
    };
  }

  // ------------------------------------------------------------------
  // Verify membership proof (M038)
  // ------------------------------------------------------------------

  /**
   * Server-side verification of a mock membership proof. Checks that the root
   * is within the grace window, the Merkle path is valid, and the nullifier
   * has not been used before. Does not persist anything from the proof.
   */
  async verifyMembershipMock(proof: MembershipProof): Promise<boolean> {
    const { roots } = await this.getRoots({ universityId: proof.universityId });

    // Cryptographic validity only. Nullifier reuse is action-specific: the
    // request guard must let a duplicate through so fileComplaint /
    // supportComplaint can return the specific "already used" error (the UI
    // treats a duplicate support as a quiet success). Those methods check the
    // relevant kind against ml_nullifiers themselves.
    const usedNullifiers = new Set<string>();

    // Resolve the leaf index inside the epoch that owns the claimed root. The
    // client never sends it (M053), and old roots stay tied to old leaf sets.
    let data: MockProofData;
    try {
      data = JSON.parse(proof.data) as MockProofData;
    } catch {
      return false;
    }

    if (typeof data.commitment !== "string") {
      return false;
    }
    const now = new Date().toISOString();
    const epochs = this.db
      .prepare(
        `SELECT DISTINCT e.epoch
         FROM ml_roots r
         JOIN ml_epochs e ON e.university_id = r.university_id AND e.epoch = r.epoch
         WHERE r.university_id = ? AND r.root = ?
           AND (e.is_current = 1 OR e.grace_until > ?)
         ORDER BY e.epoch DESC`,
      )
      .all(proof.universityId, proof.root, now) as Array<{ epoch: number }>;

    for (const { epoch } of epochs) {
      const leaves = this.getLeavesForEpoch(proof.universityId, epoch);
      const leafIndex = leaves.indexOf(data.commitment);
      if (
        leafIndex >= 0 &&
        (await verifyMembershipMock(proof, {
          roots,
          usedNullifiers,
          leafIndex,
        }))
      ) {
        return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------
  // File a complaint (M039)
  // ------------------------------------------------------------------

  async fileComplaint(input: FileComplaintInput): Promise<FileComplaintResult> {
    // 0. The proof must belong to the same university the complaint is filed
    //    against; the commitment is looked up in that university's leaves.
    if (input.proof.universityId !== input.universityId) {
      throw new Error("proof university does not match complaint university");
    }

    // 1. Reject a reused filing nullifier first, so the client can tell a
    //    used monthly slot (and try the other one) from a forged proof.
    const existing = this.db
      .prepare(
        `SELECT value FROM ml_nullifiers WHERE kind = 'filing' AND value = ?`,
      )
      .get(input.proof.nullifier) as { value: string } | undefined;
    if (existing !== undefined) {
      throw new Error("filing nullifier already used");
    }

    // 2. Verify the membership proof (root in grace window, valid Merkle path,
    //    nullifier bound to the commitment and context, not already used).
    const proofValid = await this.verifyMembershipMock(input.proof);
    if (!proofValid) {
      throw new Error("invalid membership proof");
    }

    // M075: a suspended university cannot accept new complaints.
    const university = this.getUniversity(input.universityId);
    if (university === null) {
      throw new Error("unknown university");
    }
    if (university.status !== "active") {
      throw new Error("university is suspended");
    }

    // 3. Parse the proof data to extract the filing context.
    const data = JSON.parse(input.proof.data) as MockProofData;
    const contextParts = data.context.split("|");
    if (contextParts[0] !== "file" || contextParts.length !== 3) {
      throw new Error(
        "proof context must be a filing context: file|<yearMonth>|<slot>",
      );
    }
    const slot = Number(contextParts[2]);
    if (slot !== 0 && slot !== 1) {
      throw new Error("filing slot must be 0 or 1");
    }

    // The month is part of the nullifier input, so the server must enforce it
    // rather than trusting the client. Without this check a caller could file
    // against arbitrary historical/future months and bypass the monthly limit.
    const yearMonth = contextParts[1];
    const currentYearMonth = new Date().toISOString().slice(0, 7);
    if (yearMonth === undefined || yearMonth !== currentYearMonth) {
      throw new Error("filing context month is not the current month");
    }

    // 4. With only two slots (0 and 1) per year-month, a third filing would
    //    have to reuse one of them, so nullifier uniqueness enforces the
    //    per-student monthly filing limit.

    // 5. Set deadlineAt from urgency (DEMO_SLA_SECONDS override for demos).
    const now = Date.now();
    let deadlineSeconds: number;
    if (DEMO_SLA_SECONDS !== undefined && DEMO_SLA_SECONDS !== null) {
      deadlineSeconds = DEMO_SLA_SECONDS;
    } else if (input.urgency === "urgent") {
      deadlineSeconds = URGENT_DEADLINE_SECONDS;
    } else {
      deadlineSeconds = NORMAL_DEADLINE_SECONDS;
    }
    const createdAt = new Date(now).toISOString();
    const deadlineAt = new Date(now + deadlineSeconds * 1000).toISOString();

    // 6. Determine owner role: staff-involved complaints are owned by the UGC.
    const ownerRole = input.staffInvolved ? "ugc" : "university";

    // 7. Store the complaint record, the first history row, and the nullifier
    //    in a single transaction.
    const insertComplaint = this.db.prepare(`
      INSERT INTO ml_complaints (
        id, university_id, category, urgency, staff_involved, owner_role,
        payload_hash, payload_locator, created_at, deadline_at, status,
        escalated, reopened, support_count, outcome_hash, last_updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_started', 0, 0, 0, NULL, ?)
    `);
    const insertHistory = this.db.prepare(`
      INSERT INTO ml_history (complaint_id, status, at, actor_role, note_hash)
      VALUES (?, 'not_started', ?, 'student', NULL)
    `);
    const insertNullifier = this.db.prepare(`
      INSERT INTO ml_nullifiers (kind, value) VALUES ('filing', ?)
    `);

    let id = "";
    const transaction = this.db.transaction(() => {
      // Assign a sequential id from a dedicated sequence row inside the same
      // transaction as the insert (M039).
      const sequence = this.db
        .prepare("SELECT next_value FROM ml_complaint_sequence WHERE id = 1")
        .get() as { next_value: number } | undefined;
      if (sequence === undefined) {
        throw new Error("complaint id sequence is missing");
      }
      const nextValue = Number(sequence.next_value);
      id = `c-${String(nextValue).padStart(6, "0")}`;
      this.db
        .prepare("UPDATE ml_complaint_sequence SET next_value = ? WHERE id = 1")
        .run(nextValue + 1);

      insertComplaint.run(
        id,
        input.universityId,
        input.category,
        input.urgency,
        input.staffInvolved ? 1 : 0,
        ownerRole,
        input.payloadHash,
        input.payloadLocator ?? null,
        createdAt,
        deadlineAt,
        createdAt,
      );
      insertHistory.run(id, createdAt);
      insertNullifier.run(input.proof.nullifier);
    });
    transaction();

    // Live feeds listen for complaint.created (M054).
    this.publishEvent({ type: "complaint.created", id });

    return { id };
  }

  // ------------------------------------------------------------------
  // Support a complaint (M040)
  // ------------------------------------------------------------------

  async supportComplaint(
    input: SupportComplaintInput,
  ): Promise<SupportComplaintResult> {
    // 1. Reject a reused support nullifier first, with the specific message
    //    the UI treats as a quiet duplicate.
    const existing = this.db
      .prepare(
        `SELECT value FROM ml_nullifiers WHERE kind = 'support' AND value = ?`,
      )
      .get(input.proof.nullifier) as { value: string } | undefined;
    if (existing !== undefined) {
      throw new Error("support nullifier already used");
    }

    // 2. Verify the membership proof (root in grace window, valid Merkle path,
    //    nullifier bound to commitment + context, not already used).
    const proofValid = await this.verifyMembershipMock(input.proof);
    if (!proofValid) {
      throw new Error("invalid membership proof");
    }

    // 3. Parse the proof data to extract the support context.
    const data = JSON.parse(input.proof.data) as MockProofData;
    const contextParts = data.context.split("|");
    if (contextParts[0] !== "support" || contextParts.length !== 2) {
      throw new Error(
        "proof context must be a support context: support|<complaintId>",
      );
    }
    const complaintId = contextParts[1];
    if (complaintId === undefined || complaintId !== input.complaintId) {
      throw new Error(
        "proof context must be a support context: support|<complaintId>",
      );
    }

    // 3. Look up the complaint.
    const complaint = this.db
      .prepare("SELECT * FROM ml_complaints WHERE id = ?")
      .get(complaintId) as Record<string, unknown> | undefined;
    if (complaint === undefined) {
      throw new Error("complaint not found");
    }

    // 4. Verify that the proof's university matches the complaint's university.
    if (input.proof.universityId !== complaint.university_id) {
      throw new Error("proof university does not match complaint university");
    }

    // 6. Increment supportCount atomically and record the nullifier.
    const now = new Date().toISOString();
    const insertNullifier = this.db.prepare(
      `INSERT INTO ml_nullifiers (kind, value) VALUES ('support', ?)`,
    );

    const transaction = this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE ml_complaints
           SET support_count = support_count + 1, last_updated_at = ?
           WHERE id = ?`,
        )
        .run(now, complaintId);
      insertNullifier.run(input.proof.nullifier);
    });
    transaction();

    // 7. Read back the new support count and publish an event.
    const updated = this.db
      .prepare("SELECT support_count FROM ml_complaints WHERE id = ?")
      .get(complaintId) as { support_count: number };
    this.publishEvent({ type: "complaint.supported", id: complaintId });

    return { supportCount: updated.support_count };
  }

  // ------------------------------------------------------------------
  // Update status (M041)
  // ------------------------------------------------------------------

  async updateStatus(input: UpdateStatusInput): Promise<UpdateStatusResult> {
    await Promise.resolve();
    // 1. Look up the complaint.
    const complaint = this.db
      .prepare("SELECT * FROM ml_complaints WHERE id = ?")
      .get(input.complaintId) as Record<string, unknown> | undefined;
    if (complaint === undefined) {
      throw new Error("complaint not found");
    }

    // 2. Only the owner role may change the status. The caller's role must
    //    match the complaint's stored owner_role, so a university cannot
    //    touch a UGC-owned complaint and vice versa.
    if (input.ownerRole !== complaint.owner_role) {
      throw new LedgerAuthorizationError(
        "insufficient role to update this complaint",
      );
    }

    // 3. Transitions only go forward.
    const order: Record<string, number> = {
      not_started: 0,
      pending_investigation: 1,
      finished: 2,
    };
    const current = String(complaint.status);
    const next = input.newStatus;
    if (!(current in order) || !(next in order)) {
      throw new Error("invalid status");
    }
    if (order[next]! !== order[current]! + 1) {
      throw new Error("status can only move forward");
    }

    // 4. Finished requires a non-empty outcomeHash.
    if (
      next === "finished" &&
      (!input.outcomeHash || input.outcomeHash === "")
    ) {
      throw new Error("finished requires a non-empty outcomeHash");
    }

    // 5. Store the status change and append a history row. When finishing,
    //    the outcome hash is recorded and, when the portal uploaded one
    //    (M068/M080), the sealed outcome blob locators go into ml_notes; the
    //    outcome text itself never touches the ledger.
    const now = new Date().toISOString();
    const outcomeHash = next === "finished" ? input.outcomeHash : null;
    const outcomeLocator =
      next === "finished" ? (input.outcomeLocator ?? null) : null;
    const outcomeLocatorUgc =
      next === "finished" ? (input.outcomeLocatorUgc ?? null) : null;
    const transaction = this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE ml_complaints
           SET status = ?, outcome_hash = ?, outcome_locator = ?,
               outcome_locator_ugc = ?, last_updated_at = ?
           WHERE id = ?`,
        )
        .run(
          next,
          outcomeHash,
          outcomeLocator,
          outcomeLocatorUgc,
          now,
          input.complaintId,
        );
      this.db
        .prepare(
          `INSERT INTO ml_history (complaint_id, status, at, actor_role, note_hash)
           VALUES (?, ?, ?, ?, NULL)`,
        )
        .run(input.complaintId, next, now, input.ownerRole);
      for (const locator of [outcomeLocator, outcomeLocatorUgc].filter(
        (l): l is string => l !== null,
      )) {
        this.db
          .prepare(
            `INSERT INTO ml_notes (complaint_id, sealed_blob_hash, at)
             VALUES (?, ?, ?)`,
          )
          .run(input.complaintId, locator, now);
      }
    });
    transaction();

    // 6. Publish an event.
    this.publishEvent({ type: "complaint.status", id: input.complaintId });

    return { complaintId: input.complaintId, status: next };
  }

  // ------------------------------------------------------------------
  // Not yet implemented (M043-M047)
  // ------------------------------------------------------------------
  async markEscalated(input: MarkEscalatedInput): Promise<MarkEscalatedResult> {
    await Promise.resolve();
    // 1. Look up the complaint.
    const complaint = this.db
      .prepare("SELECT * FROM ml_complaints WHERE id = ?")
      .get(input.complaintId) as Record<string, unknown> | undefined;
    if (complaint === undefined) {
      throw new Error("complaint not found");
    }

    const status = String(complaint.status);
    const alreadyEscalated = Number(complaint.escalated) === 1;
    const deadlineAt = String(complaint.deadline_at);
    const now = new Date().toISOString();

    // 2. Already escalated: idempotent, no-op.
    if (alreadyEscalated) {
      return { complaintId: input.complaintId, escalated: true };
    }

    // 3. Only escalate complaints that are still not_started and past their deadline.
    if (status !== "not_started" || deadlineAt > now) {
      return { complaintId: input.complaintId, escalated: false };
    }

    // 4. Set escalated=true, append a history row (actor 'system'), publish event.
    const transaction = this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE ml_complaints SET escalated = 1, last_updated_at = ? WHERE id = ?`,
        )
        .run(now, input.complaintId);
      this.db
        .prepare(
          `INSERT INTO ml_history (complaint_id, status, at, actor_role, note_hash)
           VALUES (?, ?, ?, 'system', NULL)`,
        )
        .run(input.complaintId, status, now);
    });
    transaction();

    this.publishEvent({ type: "complaint.escalated", id: input.complaintId });

    return { complaintId: input.complaintId, escalated: true };
  }
  async reopenComplaint(
    input: ReopenComplaintInput,
  ): Promise<ReopenComplaintResult> {
    await Promise.resolve();
    const complaint = this.getComplaintRow(input.complaintId);
    if (complaint === undefined) {
      throw new Error("complaint not found");
    }

    // A second click after a successful reopen must not append another
    // history row. A later finish can be reopened again.
    if (
      complaint.reopened === 1 &&
      complaint.status === "pending_investigation"
    ) {
      return { complaintId: input.complaintId, reopened: true };
    }
    if (complaint.status !== "finished") {
      throw new Error("only a finished complaint can be reopened");
    }

    const now = new Date().toISOString();
    const transaction = this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE ml_complaints
           SET reopened = 1, status = 'pending_investigation', last_updated_at = ?
           WHERE id = ?`,
        )
        .run(now, input.complaintId);
      this.db
        .prepare(
          `INSERT INTO ml_history (complaint_id, status, at, actor_role, note_hash)
           VALUES (?, 'pending_investigation', ?, 'ugc', NULL)`,
        )
        .run(input.complaintId, now);
    });
    transaction();

    this.publishEvent({ type: "complaint.status", id: input.complaintId });
    return { complaintId: input.complaintId, reopened: true };
  }

  async addNote(input: AddComplaintNoteInput): Promise<AddComplaintNoteResult> {
    await Promise.resolve();
    const complaint = this.getComplaintRow(input.complaintId);
    if (complaint === undefined) {
      throw new Error("complaint not found");
    }
    const sealedBlobHash = input.sealedBlobHash.toLowerCase();
    for (const locator of [
      complaint.outcome_locator,
      complaint.outcome_locator_ugc,
    ]) {
      if (locator !== null && locator.toLowerCase() === sealedBlobHash) {
        throw new Error("sealed blob is the outcome, not a note");
      }
    }
    const existing = this.db
      .prepare(
        `SELECT 1 AS found FROM ml_notes
         WHERE complaint_id = ? AND sealed_blob_hash = ?`,
      )
      .get(input.complaintId, sealedBlobHash) as { found: number } | undefined;
    if (existing !== undefined) {
      throw new Error("note already recorded");
    }

    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO ml_notes (complaint_id, sealed_blob_hash, at)
         VALUES (?, ?, ?)`,
      )
      .run(input.complaintId, sealedBlobHash, now);
    this.publishEvent({ type: "complaint.noted", id: input.complaintId });
    return {
      complaintId: input.complaintId,
      sealedBlobHash,
      at: now,
    };
  }

  listNotes(input: ListComplaintNotesInput): Promise<ListComplaintNotesResult> {
    const universityId = this.resolveViewerUniversity(
      input.viewerRole,
      input.universityId,
    );
    const complaint = this.getComplaintRow(input.complaintId);
    if (complaint === undefined) {
      return Promise.reject(new Error("complaint not found"));
    }
    if (universityId !== null && complaint.university_id !== universityId) {
      return Promise.reject(
        new LedgerAuthorizationError("viewer cannot access this complaint"),
      );
    }

    const outcomeLocators = [
      complaint.outcome_locator?.toLowerCase(),
      complaint.outcome_locator_ugc?.toLowerCase(),
    ].filter((l): l is string => l !== null);
    const rows = this.db
      .prepare(
        `SELECT complaint_id, sealed_blob_hash, at
         FROM ml_notes WHERE complaint_id = ? ORDER BY at ASC, sealed_blob_hash ASC`,
      )
      .all(input.complaintId) as Array<{
      complaint_id: string;
      sealed_blob_hash: string;
      at: string;
    }>;

    return Promise.resolve({
      notes: rows
        .filter(
          (row) =>
            !outcomeLocators.includes(row.sealed_blob_hash.toLowerCase()),
        )
        .map((row) => ({
          complaintId: row.complaint_id,
          sealedBlobHash: row.sealed_blob_hash,
          at: row.at,
        })),
    });
  }
  listComplaints(filter: ListComplaintsFilter): Promise<ListComplaintsResult> {
    const universityId = this.resolveViewerUniversity(
      filter.viewerRole,
      filter.universityId,
    );
    const clauses: string[] = [];
    const parameters: Array<string | number> = [];

    if (universityId !== null) {
      clauses.push("university_id = ?");
      parameters.push(universityId);
    }
    if (filter.status !== undefined) {
      clauses.push("status = ?");
      parameters.push(filter.status);
    }
    if (filter.category !== undefined) {
      clauses.push("category = ?");
      parameters.push(filter.category);
    }
    if (filter.ownerRole !== undefined) {
      clauses.push("owner_role = ?");
      parameters.push(filter.ownerRole);
    }
    if (filter.escalated !== undefined) {
      clauses.push("escalated = ?");
      parameters.push(filter.escalated ? 1 : 0);
    }

    const rows = this.db
      .prepare(
        `SELECT id, university_id, category, urgency, staff_involved, owner_role,
                payload_hash, payload_locator, outcome_locator, outcome_locator_ugc,
                created_at, deadline_at, status, escalated, reopened,
                support_count, outcome_hash, last_updated_at
         FROM ml_complaints
         ${clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : ""}
         ORDER BY created_at DESC, id DESC`,
      )
      .all(...parameters) as ComplaintRow[];

    const complaints: ComplaintListItem[] = rows.map((row) =>
      this.complaintForViewer(filter.viewerRole, row),
    );

    return Promise.resolve({ complaints });
  }
  getComplaint(input: GetComplaintInput): Promise<GetComplaintResult> {
    const universityId = this.resolveViewerUniversity(
      input.viewerRole,
      input.universityId,
    );
    const row = this.getComplaintRow(input.complaintId);
    if (row === undefined) {
      return Promise.reject(new Error("complaint not found"));
    }
    if (universityId !== null && row.university_id !== universityId) {
      return Promise.reject(
        new LedgerAuthorizationError("viewer cannot access this complaint"),
      );
    }

    return Promise.resolve({
      complaint: this.complaintForViewer(input.viewerRole, row),
    });
  }
  getHistory(input: GetHistoryInput): Promise<GetHistoryResult> {
    const universityId = this.resolveViewerUniversity(
      input.viewerRole,
      input.universityId,
    );
    const complaint = this.getComplaintRow(input.complaintId);
    if (complaint === undefined) {
      return Promise.reject(new Error("complaint not found"));
    }
    if (universityId !== null && complaint.university_id !== universityId) {
      return Promise.reject(
        new LedgerAuthorizationError("viewer cannot access this complaint"),
      );
    }

    const rows = this.db
      .prepare(
        `SELECT complaint_id, status, at, actor_role, note_hash
         FROM ml_history WHERE complaint_id = ? ORDER BY at ASC`,
      )
      .all(input.complaintId) as Array<{
      complaint_id: string;
      status: string;
      at: string;
      actor_role: string;
      note_hash: string | null;
    }>;

    return Promise.resolve({
      entries: rows.map((row) => ({
        complaintId: row.complaint_id,
        status: row.status as Status,
        at: row.at,
        actorRole: row.actor_role as HistoryActorRole,
        noteHash: row.note_hash,
      })),
    });
  }
  getStats(input: GetStatsInput): Promise<GetStatsResult> {
    const universityId = this.resolveViewerUniversity(
      input.viewerRole,
      input.universityId,
    );
    const rows = this.db
      .prepare(
        `SELECT university_id, category, urgency, status, deadline_at, staff_involved
         FROM ml_complaints
         ${universityId === null ? "" : "WHERE university_id = ?"}`,
      )
      .all(...(universityId === null ? [] : [universityId])) as Array<{
      university_id: string;
      category: string;
      urgency: string;
      status: string;
      deadline_at: string;
      staff_involved: number;
    }>;

    const byCategory = Object.fromEntries(
      CATEGORIES.map((category) => [category, 0]),
    ) as Record<Category, number>;
    const byUrgency = Object.fromEntries(
      URGENCIES.map((urgency) => [urgency, 0]),
    ) as Record<Urgency, number>;
    const byStatus = Object.fromEntries(
      STATUSES.map((status) => [status, 0]),
    ) as Record<Status, number>;
    const byUniversity: Record<string, number> = {};
    const now = new Date().toISOString();
    let overdue = 0;
    let staffInvolved = 0;

    for (const row of rows) {
      byCategory[row.category as Category] += 1;
      byUrgency[row.urgency as Urgency] += 1;
      byStatus[row.status as Status] += 1;
      byUniversity[row.university_id] =
        (byUniversity[row.university_id] ?? 0) + 1;
      if (row.deadline_at <= now && row.status !== "finished") {
        overdue += 1;
      }
      if (row.staff_involved === 1) {
        staffInvolved += 1;
      }
    }

    const isUgc = input.viewerRole === "ugc";
    return Promise.resolve({
      totalComplaints: isUgc
        ? rows.length
        : bucketCount(rows.length, MIN_GROUP_SIZE),
      byCategory: this.protectBreakdown(byCategory),
      byUrgency: this.protectBreakdown(byUrgency),
      byStatus: this.protectBreakdown(byStatus),
      overdue: isUgc ? overdue : bucketCount(overdue, MIN_GROUP_SIZE),
      staffInvolved: isUgc
        ? staffInvolved
        : bucketCount(staffInvolved, MIN_GROUP_SIZE),
      ...(isUgc ? { byUniversity } : {}),
    });
  }

  /**
   * National summary for the UGC dashboard (M076).
   *
   * UGC-only: the server route refuses every other caller. Exact figures are
   * fine here because UGC viewers already receive exact per-university totals
   * from `getStats` (M046); category breakdowns stay bucketed.
   */
  getNationalSummary(): Promise<GetNationalSummaryResult> {
    const universityRows = this.db
      .prepare("SELECT id, name, status FROM universities ORDER BY name ASC")
      .all() as Array<{ id: string; name: string; status: string }>;

    const complaintRows = this.db
      .prepare(
        `SELECT id, university_id, category, status, deadline_at, staff_involved,
                support_count, created_at
         FROM ml_complaints`,
      )
      .all() as Array<{
      id: string;
      university_id: string;
      category: string;
      status: string;
      deadline_at: string;
      staff_involved: number;
      support_count: number;
      created_at: string;
    }>;

    // First action = earliest status change by the case owner (university or
    // UGC staff). Filing (student) and escalation (system) rows never count.
    const firstActionRows = this.db
      .prepare(
        `SELECT complaint_id, MIN(at) AS first_at
         FROM ml_history
         WHERE actor_role IN ('university', 'ugc')
         GROUP BY complaint_id`,
      )
      .all() as Array<{ complaint_id: string; first_at: string }>;
    const firstActionAt = new Map(
      firstActionRows.map((row) => [row.complaint_id, row.first_at]),
    );

    const byCategory = Object.fromEntries(
      CATEGORIES.map((category) => [category, 0]),
    ) as Record<Category, number>;
    const statusCounts = {
      notStarted: 0,
      pendingInvestigation: 0,
      finished: 0,
    };
    const perUniversity = new Map<
      string,
      {
        complaints: number;
        pendingInvestigation: number;
        finished: number;
        overdue: number;
        supportersTotal: number;
      }
    >();
    const now = new Date().toISOString();
    let overdue = 0;
    let staffInvolved = 0;
    let firstActionSecondsTotal = 0;
    let firstActionCount = 0;

    for (const university of universityRows) {
      perUniversity.set(university.id, {
        complaints: 0,
        pendingInvestigation: 0,
        finished: 0,
        overdue: 0,
        supportersTotal: 0,
      });
    }

    for (const row of complaintRows) {
      byCategory[row.category as Category] += 1;
      if (row.status === "pending_investigation") {
        statusCounts.pendingInvestigation += 1;
      } else if (row.status === "finished") {
        statusCounts.finished += 1;
      } else {
        statusCounts.notStarted += 1;
      }
      if (row.staff_involved === 1) {
        staffInvolved += 1;
      }
      if (row.deadline_at <= now && row.status !== "finished") {
        overdue += 1;
      }

      const universityTotals = perUniversity.get(row.university_id);
      if (universityTotals !== undefined) {
        universityTotals.complaints += 1;
        if (row.status === "pending_investigation") {
          universityTotals.pendingInvestigation += 1;
        } else if (row.status === "finished") {
          universityTotals.finished += 1;
        }
        if (row.deadline_at <= now && row.status !== "finished") {
          universityTotals.overdue += 1;
        }
        universityTotals.supportersTotal += Number(row.support_count);
      }

      const firstAt = firstActionAt.get(row.id);
      if (firstAt !== undefined) {
        const seconds =
          (Date.parse(firstAt) - Date.parse(row.created_at)) / 1000;
        if (seconds >= 0) {
          firstActionSecondsTotal += seconds;
          firstActionCount += 1;
        }
      }
    }

    return Promise.resolve({
      totalComplaints: complaintRows.length,
      activeUniversities: universityRows.filter(
        (university) => university.status === "active",
      ).length,
      statusCounts,
      averageTimeToFirstActionSeconds:
        firstActionCount === 0
          ? null
          : Math.round(firstActionSecondsTotal / firstActionCount),
      overdue,
      staffInvolved,
      byCategory: this.protectBreakdown(byCategory),
      universities: universityRows.map((university) => ({
        universityId: university.id,
        name: university.name,
        status: university.status,
        ...(perUniversity.get(university.id) ?? {
          complaints: 0,
          pendingInvestigation: 0,
          finished: 0,
          overdue: 0,
          supportersTotal: 0,
        }),
      })) satisfies UniversitySummaryRow[],
    });
  }

  // ------------------------------------------------------------------
  // Not yet implemented (M041-M047)
  // ------------------------------------------------------------------

  // ------------------------------------------------------------------
  // Private helpers
  // ------------------------------------------------------------------

  private protectBreakdown<K extends string>(
    counts: Record<K, number>,
  ): StatsBreakdown<K> {
    const protectedCounts: Record<string, number | null> = {};
    let other = 0;

    for (const [key, value] of Object.entries(counts) as Array<[K, number]>) {
      if (key === "other") {
        other += value;
        continue;
      }
      const protectedCount = bucketCount(value, MIN_GROUP_SIZE);
      protectedCounts[key] = protectedCount;
      if (protectedCount === null) {
        other += value;
      }
    }

    protectedCounts.other = bucketCount(other, MIN_GROUP_SIZE);
    return protectedCounts as StatsBreakdown<K>;
  }

  private resolveViewerUniversity(
    viewerRole: ComplaintViewerRole,
    universityId: string | undefined,
  ): string | null {
    if (viewerRole === "ugc") {
      return universityId ?? null;
    }
    if (universityId === undefined || universityId.length === 0) {
      throw new Error("universityId is required for this viewer role");
    }
    return universityId;
  }

  private getComplaintRow(complaintId: string): ComplaintRow | undefined {
    return this.db
      .prepare(
        `SELECT id, university_id, category, urgency, staff_involved, owner_role,
                payload_hash, payload_locator, outcome_locator, outcome_locator_ugc,
                created_at, deadline_at, status, escalated, reopened,
                support_count, outcome_hash, last_updated_at
         FROM ml_complaints WHERE id = ?`,
      )
      .get(complaintId) as ComplaintRow | undefined;
  }

  private rowToComplaint(row: ComplaintRow): ComplaintRecord {
    return {
      id: row.id,
      universityId: row.university_id,
      category: row.category as Category,
      urgency: row.urgency as Urgency,
      staffInvolved: row.staff_involved === 1,
      ownerRole: row.owner_role as OwnerRole,
      payloadHash: row.payload_hash,
      payloadLocator: row.payload_locator,
      outcomeLocator: row.outcome_locator,
      outcomeLocatorUgc: row.outcome_locator_ugc,
      createdAt: row.created_at,
      deadlineAt: row.deadline_at,
      status: row.status as Status,
      escalated: row.escalated === 1,
      reopened: row.reopened === 1,
      supportCount: row.support_count,
      outcomeHash: row.outcome_hash,
      lastUpdatedAt: row.last_updated_at,
    };
  }

  private rowToRedactedComplaint(row: ComplaintRow): RedactedComplaintRecord {
    return {
      id: row.id,
      createdAt: row.created_at,
      category: row.category as Category,
      supportCount: row.support_count,
      status: row.status as Status,
    };
  }

  private complaintForViewer(
    viewerRole: ComplaintViewerRole,
    row: ComplaintRow,
  ): ComplaintListItem {
    if (viewerRole === "university" && row.staff_involved === 1) {
      return this.rowToRedactedComplaint(row);
    }
    return this.rowToComplaint(row);
  }

  private getUniversity(universityId: string): {
    id: string;
    enrollmentCeiling: number;
    status: string;
  } | null {
    const row = this.db
      .prepare(
        "SELECT id, enrollment_ceiling, status FROM universities WHERE id = ?",
      )
      .get(universityId) as
      { id: string; enrollment_ceiling: number; status: string } | undefined;
    if (row === undefined) {
      return null;
    }
    return {
      id: row.id,
      enrollmentCeiling: Number(row.enrollment_ceiling),
      status: row.status,
    };
  }

  private currentEpochNumber(universityId: string): number | null {
    if (this.getUniversity(universityId) === null) {
      return null;
    }
    const current = this.db
      .prepare(
        "SELECT epoch FROM ml_epochs WHERE university_id = ? AND is_current = 1",
      )
      .get(universityId) as { epoch: number } | undefined;
    if (current !== undefined) {
      return Number(current.epoch);
    }

    const latest = this.db
      .prepare(
        "SELECT MAX(epoch) AS epoch FROM ml_epochs WHERE university_id = ?",
      )
      .get(universityId) as { epoch: number | null };
    const epoch = (latest.epoch ?? 0) + 1;
    this.db
      .prepare(
        `INSERT INTO ml_epochs (university_id, epoch, created_at, grace_until, is_current)
         VALUES (?, ?, ?, NULL, 1)`,
      )
      .run(universityId, epoch, new Date().toISOString());
    return epoch;
  }

  private getLeavesForEpoch(universityId: string, epoch: number): string[] {
    const rows = this.db
      .prepare(
        `SELECT commitment FROM ml_leaves
         WHERE university_id = ? AND epoch = ?
         ORDER BY leaf_index ASC`,
      )
      .all(universityId, epoch) as Array<{ commitment: string }>;
    return rows.map((row) => row.commitment);
  }

  private getLeavesInternal(universityId: string): string[] {
    const epoch = this.currentEpochNumber(universityId);
    return epoch === null ? [] : this.getLeavesForEpoch(universityId, epoch);
  }
}

export type { MembershipProof };
