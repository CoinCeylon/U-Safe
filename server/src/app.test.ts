import { MockLedger } from "@usafe/chain";
import {
  DOMAIN_TAG_COMMITMENT,
  hash,
  proveMembershipMock,
} from "@usafe/crypto";
import Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { Config } from "./config.js";
import { runMigrations } from "./db/migrate.js";
import { emailHash } from "./services/roster.js";
import { saveBlob } from "./services/blobs.js";
import { issueSession } from "./services/staffAuth.js";
import { TicketService } from "./services/tickets.js";

const migrationsDir = fileURLToPath(new URL("../migrations", import.meta.url));

const config: Config = {
  NODE_ENV: "test",
  PORT: 3000,
  HOST: "127.0.0.1",
  CHAIN_MODE: "mock",
  WEB_ORIGIN: "http://localhost:5173",
  DATABASE_PATH: ":memory:",
  EMAIL_HASH_SALT: "test-salt",
  COMMUNITY_DELIVERY_SECRET: "delivery-secret",
  MAIL_MODE: "dev",
  SMTP_HOST: "",
  SMTP_PORT: 587,
  SMTP_USER: "",
  SMTP_PASS: "",
  MAIL_FROM: "noreply@usafe.local",
};

describe("POST /api/complaints/:id/status", () => {
  let db: Database.Database;
  let app: FastifyInstance | undefined;

  beforeEach(() => {
    db = new Database(":memory:");
    runMigrations(db, migrationsDir);
    db.prepare(
      `INSERT INTO universities
         (id, name, domain, enrollment_ceiling, status)
       VALUES ('uni-1', 'University One', 'one.edu', 10, 'active')`,
    ).run();
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    db.close();
  });

  it("returns 403 when university staff update a UGC-owned complaint", async () => {
    const now = new Date().toISOString();
    db.prepare(
      `
      INSERT INTO ml_complaints (
        id, university_id, category, urgency, staff_involved, owner_role,
        payload_hash, payload_locator, created_at, deadline_at, status,
        escalated, reopened, support_count, outcome_hash, last_updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 0, 0, 0, NULL, ?)
    `,
    ).run(
      "complaint-1",
      "uni-1",
      "sexual",
      "urgent",
      1,
      "ugc",
      "payload-hash",
      now,
      now,
      "not_started",
      now,
    );

    const staffId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES ('uni-1', 'investigator', 'staff-1', NULL)`,
      )
      .run().lastInsertRowid;
    const token = issueSession(db, Number(staffId));
    const ledger = new MockLedger(db);
    app = await buildApp(config, db, undefined, undefined, undefined, ledger);

    const response = await app.inject({
      method: "POST",
      url: "/api/complaints/complaint-1/status",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        newStatus: "pending_investigation",
        outcomeHash: null,
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json<{ error: string }>()).toEqual({ error: "forbidden" });

    const history = db
      .prepare(
        "SELECT COUNT(*) AS count FROM ml_history WHERE complaint_id = ?",
      )
      .get("complaint-1") as { count: number };
    expect(history.count).toBe(0);
  });

  it("rejects a registrar status change", async () => {
    const registrarId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES ('uni-1', 'registrar', 'staff-registrar', NULL)`,
      )
      .run().lastInsertRowid;
    const token = issueSession(db, Number(registrarId));
    const ledger = new MockLedger(db);
    app = await buildApp(config, db, undefined, undefined, undefined, ledger);

    const response = await app.inject({
      method: "POST",
      url: "/api/complaints/complaint-1/status",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        newStatus: "pending_investigation",
        outcomeHash: null,
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json<{ error: string }>()).toEqual({ error: "forbidden" });
  });
});

describe("M047 complaint routes", () => {
  let db: Database.Database;
  let app: FastifyInstance | undefined;

  beforeEach(() => {
    db = new Database(":memory:");
    runMigrations(db, migrationsDir);
    db.prepare(
      `INSERT INTO universities
         (id, name, domain, enrollment_ceiling, status)
       VALUES ('uni-1', 'University One', 'one.edu', 100, 'active')`,
    ).run();
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    db.close();
  });

  it("files, supports, updates, lists, reads and aggregates complaints", async () => {
    const ledger = new MockLedger(db);
    app = await buildApp(config, db, undefined, undefined, undefined, ledger);

    const secret = randomBytes(32);
    const commitmentBytes = await hash(DOMAIN_TAG_COMMITMENT, secret);
    const commitment = Buffer.from(commitmentBytes).toString("hex");
    await ledger.enrollCommitment({ universityId: "uni-1", commitment });
    const leaves = await ledger.getLeaves({ universityId: "uni-1" });
    const yearMonth = new Date().toISOString().slice(0, 7);
    const proof = await proveMembershipMock(
      secret,
      leaves.commitments,
      0,
      `file|${yearMonth}|0`,
    );
    proof.universityId = "uni-1";

    const missingProof = await app.inject({
      method: "POST",
      url: "/api/complaints",
      payload: {},
    });
    expect(missingProof.statusCode).toBe(401);

    const forgedProof = { ...proof, root: "0".repeat(64) };
    const forged = await app.inject({
      method: "POST",
      url: "/api/complaints",
      payload: {
        universityId: "uni-1",
        category: "verbal",
        urgency: "normal",
        staffInvolved: false,
        payloadHash: "a".repeat(64),
        payloadLocator: null,
        proof: forgedProof,
      },
    });
    expect(forged.statusCode).toBe(401);

    const filed = await app.inject({
      method: "POST",
      url: "/api/complaints",
      payload: {
        universityId: "uni-1",
        category: "verbal",
        urgency: "normal",
        staffInvolved: false,
        payloadHash: "a".repeat(64),
        payloadLocator: null,
        proof,
      },
    });
    expect(filed.statusCode).toBe(200);
    const complaint = filed.json<{ id: string }>();

    const supportProof = await proveMembershipMock(
      secret,
      leaves.commitments,
      0,
      `support|${complaint.id}`,
    );
    supportProof.universityId = "uni-1";
    const supported = await app.inject({
      method: "POST",
      url: `/api/complaints/${complaint.id}/support`,
      payload: { complaintId: complaint.id, proof: supportProof },
    });
    expect(supported.statusCode).toBe(200);
    expect(supported.json<{ supportCount: number }>()).toEqual({
      supportCount: 1,
    });

    const staffId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES ('uni-1', 'investigator', 'staff-1', NULL)`,
      )
      .run().lastInsertRowid;
    const token = issueSession(db, Number(staffId));
    const status = await app.inject({
      method: "POST",
      url: `/api/complaints/${complaint.id}/status`,
      headers: { authorization: `Bearer ${token}` },
      payload: { newStatus: "pending_investigation", outcomeHash: null },
    });
    expect(status.statusCode).toBe(200);
    expect(status.json<{ status: string }>()).toEqual({
      complaintId: complaint.id,
      status: "pending_investigation",
    });

    const list = await app.inject({
      method: "GET",
      url: "/api/complaints?university=uni-1",
    });
    expect(list.statusCode).toBe(200);
    const listBody = list.json<{ complaints: Array<{ id: string }> }>();
    expect(listBody.complaints.map((item) => item.id)).toEqual([complaint.id]);

    const detail = await app.inject({
      method: "GET",
      url: `/api/complaints/${complaint.id}?university=uni-1`,
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json<{ complaint: { id: string } }>().complaint.id).toBe(
      complaint.id,
    );

    const stats = await app.inject({
      method: "GET",
      url: "/api/stats?university=uni-1",
    });
    expect(stats.statusCode).toBe(200);
    expect(
      stats.json<{ totalComplaints: number | null }>().totalComplaints,
    ).toBeNull();

    const leafList = await app.inject({
      method: "GET",
      url: "/api/universities/uni-1/leaves",
    });
    expect(leafList.statusCode).toBe(200);
    expect(leafList.json<{ commitments: string[] }>().commitments).toEqual([
      commitment,
    ]);

    const roots = await app.inject({
      method: "GET",
      url: "/api/universities/uni-1/roots",
    });
    expect(roots.statusCode).toBe(200);
    expect(roots.json<{ roots: string[] }>().roots).toHaveLength(1);
  });

  it("uses the mock ledger for HTTP enrollment", async () => {
    const ledger = new MockLedger(db);
    app = await buildApp(config, db, undefined, ledger, undefined, ledger);
    db.prepare(
      "INSERT INTO roster (university_id, email_hash) VALUES (?, ?)",
    ).run("uni-1", emailHash(config.EMAIL_HASH_SALT, "student@one.edu"));
    const tickets = new TicketService(db, config.EMAIL_HASH_SALT);
    const issued = tickets.issue("student@one.edu");
    expect(issued).not.toBeNull();

    const commitment = "b".repeat(64);
    const enrolled = await app.inject({
      method: "POST",
      url: "/api/enroll",
      payload: { ticket: issued?.ticket, commitment },
    });
    expect(enrolled.statusCode).toBe(200);

    const leaves = await app.inject({
      method: "GET",
      url: "/api/universities/uni-1/leaves",
    });
    expect(leaves.statusCode).toBe(200);
    expect(leaves.json<{ commitments: string[] }>().commitments).toEqual([
      commitment,
    ]);
  });

  it("reopens a finished complaint for UGC staff and refuses the university (M079)", async () => {
    const ledger = new MockLedger(db);
    app = await buildApp(config, db, undefined, undefined, undefined, ledger);
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO ml_complaints (
        id, university_id, category, urgency, staff_involved, owner_role,
        payload_hash, payload_locator, created_at, deadline_at, status,
        escalated, reopened, support_count, outcome_hash, last_updated_at
      ) VALUES ('complaint-1', 'uni-1', 'verbal', 'normal', 0, 'university',
        'payload-hash', NULL, ?, ?, 'finished', 0, 0, 0, 'outcome', ?)`,
    ).run(now, now, now);
    const ugcStaffId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES (NULL, 'ugc_officer', 'ugc-1', NULL)`,
      )
      .run().lastInsertRowid;
    const token = issueSession(db, Number(ugcStaffId));
    const universityStaffId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES ('uni-1', 'investigator', 'inv-1', NULL)`,
      )
      .run().lastInsertRowid;
    const universityToken = issueSession(db, Number(universityStaffId));

    const forbidden = await app.inject({
      method: "POST",
      url: "/api/complaints/complaint-1/reopen",
      headers: { authorization: `Bearer ${universityToken}` },
    });
    expect(forbidden.statusCode).toBe(403);

    const response = await app.inject({
      method: "POST",
      url: "/api/complaints/complaint-1/reopen",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      complaintId: "complaint-1",
      reopened: true,
    });

    const detail = await app.inject({
      method: "GET",
      url: "/api/complaints/complaint-1?university=uni-1",
    });
    expect(
      detail.json<{ complaint: { reopened: boolean; status: string } }>()
        .complaint,
    ).toMatchObject({ reopened: true, status: "pending_investigation" });
  });

  it("records a sealed UGC note and lists it without the outcome blob (M079)", async () => {
    const ledger = new MockLedger(db);
    const blobDir = mkdtempSync(`${tmpdir()}/usafe-notes-`);
    app = await buildApp(config, db, undefined, undefined, blobDir, ledger);
    const now = new Date().toISOString();
    const outcome = "d".repeat(64);
    db.prepare(
      `INSERT INTO ml_complaints (
        id, university_id, category, urgency, staff_involved, owner_role,
        payload_hash, payload_locator, created_at, deadline_at, status,
        escalated, reopened, support_count, outcome_hash, outcome_locator, last_updated_at
      ) VALUES ('complaint-1', 'uni-1', 'verbal', 'normal', 0, 'university',
        'payload-hash', NULL, ?, ?, 'finished', 0, 0, 0, 'outcome', ?, ?)`,
    ).run(now, now, outcome, now);
    db.prepare(
      `INSERT INTO ml_notes (complaint_id, sealed_blob_hash, at) VALUES ('complaint-1', ?, ?)`,
    ).run(outcome, now);
    const noteBytes = Buffer.from("sealed-note");
    const noteHash = createHash("sha256").update(noteBytes).digest("hex");
    saveBlob(db, blobDir, noteHash, noteBytes);
    const ugcStaffId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES (NULL, 'ugc_officer', 'ugc-1', NULL)`,
      )
      .run().lastInsertRowid;
    const token = issueSession(db, Number(ugcStaffId));

    const created = await app.inject({
      method: "POST",
      url: "/api/complaints/complaint-1/notes",
      headers: { authorization: `Bearer ${token}` },
      payload: { sealedBlobHash: noteHash },
    });
    expect(created.statusCode).toBe(200);

    const listed = await app.inject({
      method: "GET",
      url: "/api/complaints/complaint-1/notes?university=uni-1",
    });
    expect(listed.statusCode).toBe(200);
    expect(
      listed
        .json<{ notes: Array<{ sealedBlobHash: string }> }>()
        .notes.map((note) => note.sealedBlobHash),
    ).toEqual([noteHash]);
  });

  it("UGC staff updates status of a UGC-owned complaint with dual outcome locators (M080)", async () => {
    const ledger = new MockLedger(db);
    const blobDir = mkdtempSync(`${tmpdir()}/usafe-m080-`);
    app = await buildApp(config, db, undefined, undefined, blobDir, ledger);
    const now = new Date().toISOString();
    const communityBlob = Buffer.from("sealed-community-outcome");
    const ugcBlob = Buffer.from("sealed-ugc-outcome");
    const communityHash = createHash("sha256")
      .update(communityBlob)
      .digest("hex");
    const ugcHash = createHash("sha256").update(ugcBlob).digest("hex");
    saveBlob(db, blobDir, communityHash, communityBlob);
    saveBlob(db, blobDir, ugcHash, ugcBlob);

    db.prepare(
      `INSERT INTO ml_complaints (
        id, university_id, category, urgency, staff_involved, owner_role,
        payload_hash, payload_locator, created_at, deadline_at, status,
        escalated, reopened, support_count, outcome_hash, last_updated_at
      ) VALUES ('complaint-1', 'uni-1', 'sexual', 'urgent', 1, 'ugc',
        'payload-hash', NULL, ?, ?, 'not_started', 0, 0, 0, NULL, ?)`,
    ).run(now, now, now);

    const ugcStaffId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES (NULL, 'ugc_officer', 'ugc-1', NULL)`,
      )
      .run().lastInsertRowid;
    const token = issueSession(db, Number(ugcStaffId));
    const universityStaffId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES ('uni-1', 'investigator', 'inv-1', NULL)`,
      )
      .run().lastInsertRowid;
    const universityToken = issueSession(db, Number(universityStaffId));

    // University staff cannot update a UGC-owned complaint.
    const forbidden = await app.inject({
      method: "POST",
      url: "/api/complaints/complaint-1/status",
      headers: { authorization: `Bearer ${universityToken}` },
      payload: {
        newStatus: "pending_investigation",
        outcomeHash: null,
        outcomeLocator: null,
        outcomeLocatorUgc: null,
      },
    });
    expect(forbidden.statusCode).toBe(403);

    // UGC moves to pending_investigation.
    const pending = await app.inject({
      method: "POST",
      url: "/api/complaints/complaint-1/status",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        newStatus: "pending_investigation",
        outcomeHash: null,
        outcomeLocator: null,
        outcomeLocatorUgc: null,
      },
    });
    expect(pending.statusCode).toBe(200);
    expect(pending.json()).toEqual({
      complaintId: "complaint-1",
      status: "pending_investigation",
    });

    // UGC finishes with both outcome locators.
    const finished = await app.inject({
      method: "POST",
      url: "/api/complaints/complaint-1/status",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        newStatus: "finished",
        outcomeHash: "a".repeat(64),
        outcomeLocator: communityHash,
        outcomeLocatorUgc: ugcHash,
      },
    });
    expect(finished.statusCode).toBe(200);
    expect(finished.json()).toEqual({
      complaintId: "complaint-1",
      status: "finished",
    });

    // Verify both locators are stored.
    const detail = await app.inject({
      method: "GET",
      url: "/api/complaints/complaint-1?university=uni-1",
    });
    const complaint = detail.json<{
      complaint: {
        outcomeLocator: string | null;
        outcomeLocatorUgc: string | null;
      };
    }>().complaint;
    expect(complaint.outcomeLocator).toBe(communityHash);
    expect(complaint.outcomeLocatorUgc).toBe(ugcHash);
  });
});

describe("M025 roster import route", () => {
  let db: Database.Database;
  let app: FastifyInstance | undefined;
  let registrarToken: string;

  beforeEach(async () => {
    db = new Database(":memory:");
    runMigrations(db, migrationsDir);
    db.prepare(
      `INSERT INTO universities
         (id, name, domain, enrollment_ceiling, status)
       VALUES ('uni-1', 'University One', 'one.edu', 500, 'active')`,
    ).run();
    const staffId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES ('uni-1', 'registrar', 'registrar-1', NULL)`,
      )
      .run().lastInsertRowid;
    registrarToken = issueSession(db, Number(staffId));
    const ledger = new MockLedger(db);
    app = await buildApp(config, db, undefined, ledger, undefined, ledger);
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    db.close();
  });

  it("rejects an unauthenticated import", async () => {
    const response = await app!.inject({
      method: "POST",
      url: "/api/university/uni-1/roster",
      headers: { "content-type": "text/csv" },
      payload: "email,index_number\nstudent@one.edu,1\n",
    });
    expect(response.statusCode).toBe(401);
  });

  it("imports 100 rows and reports a bad row by line number", async () => {
    const rows = ["email,index_number"];
    for (let i = 0; i < 100; i += 1) {
      rows.push(`student${i}@one.edu,${i}`);
    }
    const ok = await app!.inject({
      method: "POST",
      url: "/api/university/uni-1/roster",
      headers: {
        authorization: `Bearer ${registrarToken}`,
        "content-type": "text/csv",
      },
      payload: rows.join("\n"),
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json<{ accepted: number; rejected: number }>()).toMatchObject({
      accepted: 100,
      rejected: 0,
    });

    const bad = await app!.inject({
      method: "POST",
      url: "/api/university/uni-1/roster",
      headers: {
        authorization: `Bearer ${registrarToken}`,
        "content-type": "text/csv",
      },
      payload:
        "email,index_number\nnew@one.edu,1\nnot-an-email,2\noutsider@other.edu,3\n",
    });
    expect(bad.statusCode).toBe(200);
    expect(
      bad.json<{ accepted: number; errors: Array<{ row: number }> }>(),
    ).toMatchObject({
      accepted: 1,
      rejected: 2,
    });
    const errors = bad.json<{ errors: Array<{ row: number }> }>().errors;
    expect(errors.map((entry) => entry.row)).toEqual([3, 4]);
  });

  it("returns aggregate enrollment counts only and scopes them to the staff university", async () => {
    db.prepare(
      `INSERT INTO universities (id, name, domain, enrollment_ceiling, status)
       VALUES ('uni-2', 'University Two', 'two.edu', 50, 'active')`,
    ).run();
    db.prepare(
      "INSERT INTO roster (university_id, email_hash) VALUES (?, ?)",
    ).run("uni-1", "hash-1");
    db.prepare(
      "INSERT INTO roster (university_id, email_hash) VALUES (?, ?)",
    ).run("uni-1", "hash-2");

    const response = await app!.inject({
      method: "GET",
      url: "/api/university/uni-1/roster/stats",
      headers: { authorization: `Bearer ${registrarToken}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      rosterCount: 2,
      enrolledCount: 0,
      notEnrolledCount: 2,
      enrollmentCeiling: 500,
    });

    db.prepare("UPDATE roster SET enrolled_at = ? WHERE email_hash = ?").run(
      new Date().toISOString(),
      "hash-1",
    );
    const refreshed = await app!.inject({
      method: "GET",
      url: "/api/university/uni-1/roster/stats",
      headers: { authorization: `Bearer ${registrarToken}` },
    });
    expect(refreshed.json()).toEqual({
      rosterCount: 2,
      enrolledCount: 1,
      notEnrolledCount: 1,
      enrollmentCeiling: 500,
    });
    expect(refreshed.body).not.toContain("hash-1");
    expect(refreshed.body).not.toContain("email");

    const forbidden = await app!.inject({
      method: "GET",
      url: "/api/university/uni-2/roster/stats",
      headers: { authorization: `Bearer ${registrarToken}` },
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it("rolls over to a new epoch using only validated continuing roster entries", async () => {
    const continuingEmail = "continuing@one.edu";
    const graduateEmail = "graduate@one.edu";
    const continuingHash = emailHash(config.EMAIL_HASH_SALT, continuingEmail);
    const graduateHash = emailHash(config.EMAIL_HASH_SALT, graduateEmail);
    db.prepare(
      "INSERT INTO roster (university_id, email_hash) VALUES (?, ?)",
    ).run("uni-1", continuingHash);
    db.prepare(
      "INSERT INTO roster (university_id, email_hash) VALUES (?, ?)",
    ).run("uni-1", graduateHash);
    db.prepare("UPDATE roster SET enrolled_at = ? WHERE email_hash = ?").run(
      new Date().toISOString(),
      continuingHash,
    );
    db.prepare("UPDATE roster SET enrolled_at = ? WHERE email_hash = ?").run(
      new Date().toISOString(),
      graduateHash,
    );

    const rollover = await app!.inject({
      method: "POST",
      url: "/api/university/uni-1/roster/rollover",
      headers: {
        authorization: `Bearer ${registrarToken}`,
        "content-type": "text/csv",
      },
      payload: `email,index_number\n${continuingEmail},1\n`,
    });
    expect(rollover.statusCode).toBe(200);
    expect(rollover.json()).toMatchObject({
      accepted: 1,
      rejected: 0,
      epoch: 2,
    });
    expect(rollover.body).not.toContain(continuingEmail);
    expect(rollover.body).not.toContain(continuingHash);

    const rosterRows = db
      .prepare(
        "SELECT email_hash, eligible, enrolled_at FROM roster ORDER BY id",
      )
      .all() as Array<{
      email_hash: string;
      eligible: number;
      enrolled_at: string | null;
    }>;
    expect(rosterRows).toEqual([
      { email_hash: continuingHash, eligible: 1, enrolled_at: null },
      { email_hash: graduateHash, eligible: 0, enrolled_at: null },
    ]);

    const invalid = await app!.inject({
      method: "POST",
      url: "/api/university/uni-1/roster/rollover",
      headers: {
        authorization: `Bearer ${registrarToken}`,
        "content-type": "text/csv",
      },
      payload: "email,index_number\nmissing@one.edu,2\n",
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({
      accepted: 0,
      rejected: 1,
      errors: [{ row: 2, reason: "not in roster" }],
    });
    expect(
      db
        .prepare(
          "SELECT MAX(epoch) AS epoch FROM ml_epochs WHERE university_id = ?",
        )
        .get("uni-1"),
    ).toMatchObject({ epoch: 2 });
  });

  it("allows wallet-loss re-enrollment once per semester without revoking the old leaf", async () => {
    const email = "wallet-loss@one.edu";
    const hash = emailHash(config.EMAIL_HASH_SALT, email);
    db.prepare(
      "INSERT INTO roster (university_id, email_hash, enrolled_at) VALUES (?, ?, ?)",
    ).run("uni-1", hash, new Date().toISOString());
    const ledger = new MockLedger(db);
    await ledger.enrollCommitment({
      universityId: "uni-1",
      commitment: "a".repeat(64),
    });

    const request = () =>
      app!.inject({
        method: "POST",
        url: "/api/university/uni-1/roster/reissue",
        headers: {
          authorization: `Bearer ${registrarToken}`,
          "content-type": "application/json",
        },
        payload: { email },
      });
    const first = await request();
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ ok: true });
    expect(first.body).not.toContain(email);
    expect(
      db
        .prepare(
          "SELECT enrolled_at, reissued_at FROM roster WHERE email_hash = ?",
        )
        .get(hash),
    ).toMatchObject({ enrolled_at: null });
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS count FROM ml_leaves WHERE university_id = ?",
        )
        .get("uni-1"),
    ).toMatchObject({ count: 1 });

    const second = await request();
    expect(second.statusCode).toBe(409);
    expect(second.body).not.toContain(email);
  });
});

describe("M032 staff authentication", () => {
  let db: Database.Database;
  let app: FastifyInstance | undefined;

  beforeEach(async () => {
    db = new Database(":memory:");
    runMigrations(db, migrationsDir);
    db.prepare(
      `INSERT INTO staff (university_id, role, address, public_key_jwk)
       VALUES (NULL, 'investigator', 'addr_test1staff', NULL)`,
    ).run();
    const ledger = new MockLedger(db);
    app = await buildApp(config, db, undefined, ledger, undefined, ledger);
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    db.close();
  });

  it("returns a challenge from POST and rejects a wrong signature", async () => {
    const challenge = await app!.inject({
      method: "POST",
      url: "/api/auth/challenge",
    });
    expect(challenge.statusCode).toBe(200);
    const nonce = challenge.json<{ nonce: string }>().nonce;
    expect(nonce).toMatch(/^[a-f0-9]{32}$/);

    const login = await app!.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        address: "addr_test1staff",
        key: "ab".repeat(32),
        signature: "cd".repeat(64),
        nonce,
      },
    });
    expect(login.statusCode).toBe(401);

    // A used nonce cannot be replayed even with a different body.
    const replay = await app!.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        address: "addr_test1staff",
        key: "ab".repeat(32),
        signature: "cd".repeat(64),
        nonce,
      },
    });
    expect(replay.statusCode).toBe(401);
  });

  it("does not expose the old GET challenge route", async () => {
    const response = await app!.inject({
      method: "GET",
      url: "/api/auth/challenge",
    });
    expect(response.statusCode).toBe(404);
  });

  it("requireStaff rejects a missing token", async () => {
    const response = await app!.inject({ method: "GET", url: "/api/staff/me" });
    expect(response.statusCode).toBe(401);
  });
});
