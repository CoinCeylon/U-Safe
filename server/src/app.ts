import Fastify, {
  LogController,
  type FastifyInstance,
  type FastifyReply,
} from "fastify";
import cors from "@fastify/cors";
import { LedgerAuthorizationError, MockLedger } from "@usafe/chain";
import type Database from "better-sqlite3";
import {
  fileComplaintInputSchema,
  supportComplaintInputSchema,
  type ComplaintViewerRole,
} from "@usafe/shared";
import { z } from "zod";
import type { Config } from "./config.js";
import { getUniversity, listUniversities } from "./services/universities.js";
import {
  academicYearFor,
  getUgcPublicKeyJwk,
  isValidCommunityKey,
  isValidWrappedKey,
  wrapForDelivery,
} from "./services/communityKeys.js";
import {
  allowRosterReenrollment,
  findContinuingRoster,
  getRosterStats,
  importRoster,
  RosterReissueError,
} from "./services/roster.js";
import { createMailer, type Mailer } from "./services/mailer.js";
import { OtpService } from "./services/otp.js";
import { TicketService } from "./services/tickets.js";
import { EnrollmentError, EnrollmentService } from "./services/enrollment.js";
import {
  StubLedger,
  type ComplaintLedger,
  type EnrollmentLedger,
} from "./services/ledger.js";
import { clientIp } from "./services/clientIp.js";
import { addClient, publish, removeClient } from "./services/events.js";
import {
  CommunityKeyError,
  deliverCommunityKey,
} from "./services/communityKey.js";
import { requireEnrollmentProof } from "./hooks/requireEnrollmentProof.js";
import {
  devLogin,
  issueChallenge,
  devLoginByStaffId,
  listDevAccounts,
  loginWithSignature,
  requireStaff,
  staffOwnerRole,
  verifySession,
} from "./services/staffAuth.js";
import {
  MAX_BLOB_SIZE,
  baseContentType,
  blobExists,
  blobFileSize,
  createBlobReadStream,
  isOctetStreamContentType,
  isValidBlobHash,
  normalizeBlobHash,
  resolveBlobDir,
  saveBlob,
  sha256Buffer,
} from "./services/blobs.js";
import {
  UGC_ACTION_KINDS,
  UgcActionError,
  approveUgcAction,
  getUgcAction,
  listUgcActions,
  proposeUgcAction,
  rejectUgcAction,
  submitUgcTxSignature,
} from "./services/ugcActions.js";
import { addVKeyWitnessSetToTransaction } from "@meshsdk/core-cst";
import {
  MidnightRelayService,
  RelayInputError,
  RelayNotConfiguredError,
} from "./services/relay.js";
import {
  createSponsorService,
  type SponsorService,
} from "./cardano/sponsor.js";
import { formatAda } from "../../scripts/cardano-ping";
import { createAnchorHooks, type AnchorHooks } from "./cardano/anchorHooks.js";
import { reconcileAnchors } from "./cardano/reconcile.js";
import { createProofServerStatusChecker } from "./services/proofServerStatus.js";

const otpRequestSchema = z.object({ email: z.string().email() });
const otpVerifySchema = z.object({
  email: z.string().email(),
  code: z.string().min(1),
});
const enrollSchema = z.object({
  ticket: z.string().min(1),
  commitment: z.string().regex(/^[0-9a-fA-F]{64}$/),
});
const complaintStatusSchema = z.object({
  newStatus: z.enum(["not_started", "pending_investigation", "finished"]),
  outcomeHash: z.string().min(1).nullable().default(null),
  outcomeLocator: z.string().min(1).nullable().optional(),
  outcomeLocatorUgc: z.string().min(1).nullable().optional(),
});
const complaintNoteSchema = z
  .object({
    sealedBlobHash: z.string().regex(/^[0-9a-fA-F]{64}$/),
  })
  .strict();
const communityKeySchema = z
  .object({
    wrappedForUgc: z.string().min(1),
    communityKey: z.string().min(1),
  })
  .strict();
const complaintListQuerySchema = z
  .object({
    university: z.string().min(1).optional(),
    status: z
      .enum(["not_started", "pending_investigation", "finished"])
      .optional(),
    category: z
      .enum(["verbal", "physical", "sexual", "cyber", "financial", "other"])
      .optional(),
    ownerRole: z.enum(["university", "ugc"]).optional(),
    escalated: z
      .enum(["true", "false"])
      .optional()
      .transform((value) =>
        value === undefined ? undefined : value === "true",
      ),
  })
  .strict();
const universityQuerySchema = z
  .object({ university: z.string().min(1).optional() })
  .strict();
const ugcActionCreateSchema = z.object({
  kind: z.enum(UGC_ACTION_KINDS),
  payload: z.unknown(),
  expiresAt: z.string().optional(),
  approvalSignature: z.object({ signature: z.string().min(1), key: z.string().min(1) }),
});
const ugcApprovalSchema = z.object({
  approvalSignature: z.object({ signature: z.string().min(1), key: z.string().min(1) }),
});

interface ComplaintViewer {
  viewerRole: ComplaintViewerRole;
  universityId?: string;
}

const ledgerErrorReply = (
  reply: FastifyReply,
  error: unknown,
): FastifyReply => {
  if (error instanceof LedgerAuthorizationError) {
    return reply.code(403).send({ error: "forbidden" });
  }
  if (error instanceof Error && error.message === "complaint not found") {
    return reply.code(404).send({ error: "not found" });
  }
  if (error instanceof Error && error.message.includes("not yet implemented")) {
    return reply.code(501).send({ error: error.message });
  }
  if (error instanceof Error) {
    return reply.code(400).send({ error: error.message });
  }
  throw error;
};

const ugcActionErrorReply = (
  reply: FastifyReply,
  error: unknown,
): FastifyReply => {
  if (!(error instanceof UgcActionError)) {
    throw error;
  }
  if (error.reason === "not_found" || error.reason === "university_not_found") {
    return reply.code(404).send({ error: error.message });
  }
  if (error.reason === "duplicate_domain") {
    return reply.code(409).send({ error: error.message });
  }
  return reply.code(400).send({ error: error.message });
};

const resolveViewer = (
  db: Database.Database,
  request: { headers: { authorization?: string } },
  university: string | undefined,
  reply: FastifyReply,
): ComplaintViewer | null => {
  const authorization = request.headers.authorization;
  if (authorization === undefined) {
    if (university === undefined) {
      reply.code(400).send({ error: "university is required" });
      return null;
    }
    return { viewerRole: "student", universityId: university };
  }

  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  const staff = verifySession(db, match?.[1] ?? "");
  if (staff === null) {
    reply.code(401).send({ error: "invalid token" });
    return null;
  }

  if (staff.university_id === null) {
    return { viewerRole: "ugc", universityId: university };
  }
  if (university !== undefined && university !== staff.university_id) {
    reply.code(403).send({ error: "forbidden" });
    return null;
  }
  return { viewerRole: "university", universityId: staff.university_id };
};

export const buildApp = async (
  config: Config,
  db: Database.Database,
  mailerOrBlobDir?: Mailer | string,
  ledger: EnrollmentLedger = new StubLedger(),
  blobDir?: string,
  complaintLedger?: ComplaintLedger,
  sponsorService?: SponsorService,
  anchorHooks?: AnchorHooks,
): Promise<FastifyInstance> => {
  let mailer: Mailer = createMailer(config);
  let resolvedBlobDir = resolveBlobDir(blobDir);
  if (typeof mailerOrBlobDir === "string") {
    resolvedBlobDir = resolveBlobDir(mailerOrBlobDir);
  } else if (mailerOrBlobDir !== undefined) {
    mailer = mailerOrBlobDir;
    resolvedBlobDir = resolveBlobDir(blobDir);
  }
  const app = Fastify({
    logger: {
      level: "info",
      // Drop pino's default pid/hostname fields: AGENT.md section 4 allows
      // only path, status and duration in logs.
      base: null,
    },
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: MAX_BLOB_SIZE,
  });

  const otp = new OtpService(db, mailer, config.EMAIL_HASH_SALT);
  const tickets = new TicketService(db, config.EMAIL_HASH_SALT);
  (app as { decorate: (k: string, v: unknown) => void }).decorate("db", db);
  const enrollment = new EnrollmentService(
    db,
    tickets,
    ledger,
    config.COMMUNITY_DELIVERY_SECRET,
  );
  const complaints = complaintLedger ?? new MockLedger(db, { publish });
  const enrollmentProof = requireEnrollmentProof(complaints);
  const anchors = anchorHooks ?? createAnchorHooks(null);
  // Midnight relay (M109): balances fees with the sponsor wallet and submits
  // student-proven transactions. Reports 503 until the testnet is configured.
  const relay = new MidnightRelayService({
    nodeUrl: config.MIDNIGHT_NODE_URL,
    indexerUrl: config.MIDNIGHT_INDEXER_URL,
    proofServerUrl: config.PROOF_SERVER_URL,
    sponsorSeed: config.MIDNIGHT_SPONSOR_SEED,
    contractAddress: config.MIDNIGHT_CONTRACT_ADDRESS,
  });
  // Sponsor wallet service (M092). The route /api/admin/sponsor reports 503
  // when no SPONSOR_MNEMONIC is configured.
  let sponsor: SponsorService | null = sponsorService ?? null;
  if (sponsor === null && config.SPONSOR_MNEMONIC) {
    sponsor = await createSponsorService({
      mnemonic: config.SPONSOR_MNEMONIC,
    });
  }

  await app.register(cors, {
    origin: config.WEB_ORIGIN,
    credentials: false,
  });

  app.addContentTypeParser(
    "text/plain",
    { parseAs: "string" },
    (_req, body, done) => {
      done(null, body);
    },
  );
  app.addContentTypeParser(
    "text/csv",
    { parseAs: "string" },
    (_req, body, done) => {
      done(null, body);
    },
  );

  app.addContentTypeParser(
    /^application\/octet-?stream/i,
    { parseAs: "buffer" },
    (_req, body, done) => {
      done(null, body);
    },
  );

  app.addHook("onRequest", (request, reply, done) => {
    if (
      request.method === "POST" &&
      request.url.split("?")[0] === "/api/blobs"
    ) {
      if (
        !isOctetStreamContentType(
          baseContentType(request.headers["content-type"]),
        )
      ) {
        reply.code(415).send({ error: "unsupported media type" });
        return;
      }
    }
    done();
  });

  app.addHook("onResponse", (request, reply, done) => {
    // Only the pathname is logged. Query strings can carry blob hashes and
    // other identifiers, so they are stripped. `app.log` is used instead of
    // `request.log` so Fastify does not add a per-request id field
    // (AGENT.md section 4).
    app.log.info(
      {
        path: new URL(request.url, "http://localhost").pathname,
        statusCode: reply.statusCode,
        durationMs: reply.elapsedTime,
      },
      "request",
    );
    done();
  });

  const midnightConfigured =
    config.CHAIN_MODE === 'testnet' &&
    typeof config.MIDNIGHT_INDEXER_URL === 'string' &&
    config.MIDNIGHT_INDEXER_URL.trim() !== '' &&
    typeof config.MIDNIGHT_NODE_URL === 'string' &&
    config.MIDNIGHT_NODE_URL.trim() !== '' &&
    typeof config.MIDNIGHT_CONTRACT_ADDRESS === 'string' &&
    config.MIDNIGHT_CONTRACT_ADDRESS.trim() !== '';

  const checkMidnightIndexer = async (): Promise<{ status: string }> => {
    if (config.CHAIN_MODE !== 'testnet') {
      return { status: 'disabled' };
    }
    const url = config.MIDNIGHT_INDEXER_URL?.trim();
    if (!url) return { status: 'unconfigured' };
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: '{ __typename }' }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      return { status: res.ok ? 'ok' : 'error' };
    } catch {
      return { status: 'error' };
    }
  };

  const checkProofServer = createProofServerStatusChecker({
    getMode: () => config.CHAIN_MODE,
    getUrl: () => config.PROOF_SERVER_URL,
  });

  app.get('/api/health', async () => {
    let cardanoProviderStatus = 'unconfigured';
    let cardanoSponsorBalance: { lovelace: string; ada: string } | null = null;
    if (sponsor) {
      try {
        const lovelace = await sponsor.getBalance();
        cardanoProviderStatus = 'ok';
        cardanoSponsorBalance = { lovelace, ada: formatAda(lovelace) };
      } catch {
        cardanoProviderStatus = 'error';
      }
    }

    const midnightIndexer = await checkMidnightIndexer();
    return {
      ok: true,
      mode: config.CHAIN_MODE,
      devLogin: process.env.DEV_LOGIN === 'true',
      midnight: {
        mode: config.CHAIN_MODE,
        configured: midnightConfigured,
        indexer: midnightIndexer,
        node: {
          status:
            config.CHAIN_MODE !== 'testnet'
              ? 'disabled'
              : config.MIDNIGHT_NODE_URL?.trim()
                ? 'configured'
                : 'unconfigured',
        },
        proofServer: await checkProofServer(),
        contractAddress:
          typeof config.MIDNIGHT_CONTRACT_ADDRESS === 'string' &&
          config.MIDNIGHT_CONTRACT_ADDRESS.trim() !== ''
            ? config.MIDNIGHT_CONTRACT_ADDRESS.trim()
            : null,
        sponsor: {
          status:
            config.MIDNIGHT_SPONSOR_SEED?.trim()
              ? 'configured'
              : 'unconfigured',
          // Balance is not queried here (no live Midnight wallet wiring in M111).
          balance: null,
        },
      },
      cardano: {
        provider: {
          status: cardanoProviderStatus,
          network: config.CARDANO_NETWORK ?? null,
        },
        sponsor: {
          configured: sponsor !== null,
          address: sponsor?.address ?? null,
          balance: cardanoSponsorBalance,
        },
      },
      sponsorBalances: {
        cardano: cardanoSponsorBalance,
        midnight: null,
      },
    };
  });

  app.get("/api/universities", () => {
    return listUniversities(db).map((u) => ({
      id: u.id,
      name: u.name,
      status: u.status,
    }));
  });

  app.get<{ Params: { id: string } }>(
    "/api/universities/:id",
    (request, reply) => {
      const university = getUniversity(db, request.params.id);
      if (university === null) {
        reply.code(404);
        return { error: "not found" };
      }
      return university;
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/university/:id/roster",
    { preHandler: requireStaff(["registrar", "admin"]) },
    (request, reply) => {
      if (
        request.staff === undefined ||
        request.staff.university_id !== request.params.id
      ) {
        reply.code(403);
        return { error: "forbidden" };
      }
      const university = getUniversity(db, request.params.id);
      if (university === null) {
        reply.code(404);
        return { error: "not found" };
      }

      let csvText = "";
      const body = request.body;
      if (typeof body === "string") {
        csvText = body;
      } else if (
        body !== null &&
        typeof body === "object" &&
        "csv" in (body as Record<string, unknown>)
      ) {
        const csvValue = (body as Record<string, unknown>).csv;
        csvText =
          typeof csvValue === "string"
            ? csvValue
            : csvValue === null || csvValue === undefined
              ? ""
              : JSON.stringify(csvValue);
      }

      try {
        const result = importRoster(
          db,
          request.params.id,
          csvText,
          config.EMAIL_HASH_SALT,
        );
        return result;
      } catch (error) {
        reply.code(400);
        return { error: (error as Error).message };
      }
    },
  );

  // M069: the registrar receives aggregate enrollment counts only. In
  // particular, no roster row or per-student enrollment state is returned.
  app.get<{ Params: { id: string } }>(
    "/api/university/:id/roster/stats",
    { preHandler: requireStaff(["registrar", "admin"]) },
    (request, reply) => {
      if (
        request.staff === undefined ||
        request.staff.university_id !== request.params.id
      ) {
        reply.code(403);
        return { error: "forbidden" };
      }
      const stats = getRosterStats(db, request.params.id);
      if (stats === null) {
        reply.code(404);
        return { error: "not found" };
      }
      return stats;
    },
  );

  // M070: start a new tree epoch for only the continuing roster entries. The
  // input and response never expose stored email hashes or individual status.
  app.post<{ Params: { id: string } }>(
    "/api/university/:id/roster/rollover",
    { preHandler: requireStaff(["registrar", "admin"]) },
    async (request, reply) => {
      if (
        request.staff === undefined ||
        request.staff.university_id !== request.params.id
      ) {
        reply.code(403);
        return { error: "forbidden" };
      }
      if (complaints.startNewEpoch === undefined) {
        reply.code(501);
        return {
          error: "academic-year rollover is not available for this ledger",
        };
      }

      const csvText = typeof request.body === "string" ? request.body : "";
      let continuing;
      try {
        continuing = findContinuingRoster(
          db,
          request.params.id,
          csvText,
          config.EMAIL_HASH_SALT,
        );
      } catch (error) {
        reply.code(400);
        return {
          error: error instanceof Error ? error.message : "invalid roster",
        };
      }
      if (continuing.errors.length > 0) {
        reply.code(400);
        return {
          accepted: continuing.accepted,
          rejected: continuing.rejected,
          errors: continuing.errors,
        };
      }

      try {
        const epoch = await complaints.startNewEpoch(request.params.id);
        const resetRoster = db.transaction(() => {
          db.prepare(
            "UPDATE roster SET eligible = 0, enrolled_at = NULL WHERE university_id = ?",
          ).run(request.params.id);
          const setContinuing = db.prepare(
            "UPDATE roster SET eligible = 1, enrolled_at = NULL WHERE university_id = ? AND id = ?",
          );
          for (const rosterId of continuing.rosterIds) {
            setContinuing.run(request.params.id, rosterId);
          }
        });
        resetRoster();
        return {
          accepted: continuing.accepted,
          rejected: 0,
          errors: [],
          epoch: epoch.epoch,
          root: epoch.root,
        };
      } catch (error) {
        reply.code(400);
        return {
          error: error instanceof Error ? error.message : "rollover failed",
        };
      }
    },
  );

  // M071: a registrar can clear one enrolled roster entry after wallet loss.
  // The email is immediately hashed for lookup and is never persisted or
  // echoed; the old anonymous commitment remains in its current tree epoch.
  app.post<{ Params: { id: string }; Body: { email?: string } }>(
    "/api/university/:id/roster/reissue",
    { preHandler: requireStaff(["registrar", "admin"]) },
    (request, reply) => {
      if (
        request.staff === undefined ||
        request.staff.university_id !== request.params.id
      ) {
        reply.code(403);
        return { error: "forbidden" };
      }
      const parsed = z
        .object({ email: z.string().email() })
        .safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { error: "invalid request" };
      }
      try {
        allowRosterReenrollment(
          db,
          request.params.id,
          parsed.data.email,
          config.EMAIL_HASH_SALT,
        );
        return { ok: true };
      } catch (error) {
        reply.code(error instanceof RosterReissueError ? 409 : 400);
        return {
          error: "Could not allow re-enrollment for this roster entry.",
        };
      }
    },
  );

  // M064: staff registers the university RSA public key after the role key
  // setup flow. Only staff of that university may set it; the JWK must be a
  // public RSA key (no private components).
  const publicKeySchema = z.object({ publicKeyJwk: z.string().min(1) });

  app.put<{ Params: { id: string } }>(
    "/api/university/:id/public-key",
    { preHandler: requireStaff(["admin"]) },
    (request, reply) => {
      const staff = request.staff;
      if (
        staff === undefined ||
        staff.university_id === null ||
        staff.university_id !== request.params.id
      ) {
        reply.code(403);
        return { error: "forbidden" };
      }

      const parsed = publicKeySchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { error: "invalid request" };
      }

      let jwk: JsonWebKey;
      try {
        jwk = JSON.parse(parsed.data.publicKeyJwk) as JsonWebKey;
      } catch {
        reply.code(400);
        return { error: "invalid public key" };
      }
      if (
        jwk.kty !== "RSA" ||
        typeof jwk.n !== "string" ||
        typeof jwk.e !== "string" ||
        "d" in jwk
      ) {
        reply.code(400);
        return { error: "invalid public key" };
      }

      db.prepare("UPDATE universities SET public_key_jwk = ? WHERE id = ?").run(
        parsed.data.publicKeyJwk,
        request.params.id,
      );
      return { ok: true };
    },
  );

  // M065: the community key admin screen reads the current key metadata and
  // the UGC public key used to wrap the new key. Admin staff only, and only
  // for their own university.
  app.get<{ Params: { id: string } }>(
    "/api/university/:id/community-key",
    { preHandler: requireStaff() },
    (request, reply) => {
      const staff = request.staff;
      if (
        staff === undefined ||
        staff.university_id === null ||
        staff.university_id !== request.params.id ||
        staff.role !== "admin"
      ) {
        reply.code(403);
        return { error: "forbidden" };
      }
      const university = getUniversity(db, request.params.id);
      if (university === null) {
        reply.code(404);
        return { error: "not found" };
      }
      return {
        hasKey:
          university.community_key_wrapped_for_ugc !== null &&
          university.community_key_wrapped_for_delivery !== null,
        createdAt: university.community_key_created_at,
        academicYear: university.community_key_academic_year,
        ugcPublicKeyJwk: getUgcPublicKeyJwk(db),
      };
    },
  );

  // M065: the admin browser generates the AES-256 community key, wraps it for
  // the UGC public key, and sends both the wrapped copy and the key itself
  // over TLS. The server only stores the delivery copy wrapped under
  // COMMUNITY_DELIVERY_SECRET. Request bodies are never logged.
  app.post<{ Params: { id: string } }>(
    "/api/university/:id/community-key",
    { preHandler: requireStaff() },
    async (request, reply) => {
      const staff = request.staff;
      if (
        staff === undefined ||
        staff.university_id === null ||
        staff.university_id !== request.params.id ||
        staff.role !== "admin"
      ) {
        reply.code(403);
        return { error: "forbidden" };
      }

      const university = getUniversity(db, request.params.id);
      if (university === null) {
        reply.code(404);
        return { error: "not found" };
      }

      const parsed = communityKeySchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { error: "invalid request" };
      }
      if (
        !isValidCommunityKey(parsed.data.communityKey) ||
        !isValidWrappedKey(parsed.data.wrappedForUgc)
      ) {
        reply.code(400);
        return { error: "invalid community key" };
      }

      const deliverySecret = config.COMMUNITY_DELIVERY_SECRET;
      if (deliverySecret === undefined || deliverySecret === "") {
        reply.code(503);
        return { error: "community key delivery is not configured" };
      }

      const createdAt = new Date();
      const academicYear = academicYearFor(createdAt);
      const wrappedForDelivery = await wrapForDelivery(
        parsed.data.communityKey,
        deliverySecret,
      );

      db.prepare(
        `UPDATE universities
         SET community_key_wrapped_for_ugc = ?,
             community_key_wrapped_for_delivery = ?,
             community_key_created_at = ?,
             community_key_academic_year = ?
         WHERE id = ?`,
      ).run(
        parsed.data.wrappedForUgc,
        wrappedForDelivery,
        createdAt.toISOString(),
        academicYear,
        request.params.id,
      );

      return { ok: true, createdAt: createdAt.toISOString(), academicYear };
    },
  );

  app.post("/api/otp/request", async (request, reply) => {
    const parsed = otpRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { error: "invalid request" };
    }

    const outcome = await otp.request(parsed.data.email, clientIp(request));
    if (outcome === "rate_limited") {
      reply.code(429);
      return { error: "too many requests" };
    }
    return { ok: true };
  });

  app.post("/api/otp/verify", (request, reply) => {
    const parsed = otpVerifySchema.safeParse(request.body);
    if (!parsed.success) {
      return { ok: false };
    }

    const outcome = otp.verify(
      parsed.data.email,
      parsed.data.code,
      clientIp(request),
    );
    if (outcome === "rate_limited") {
      reply.code(429);
      return { error: "too many requests" };
    }
    if (outcome !== "ok") {
      return { ok: false };
    }

    const issued = tickets.issue(parsed.data.email);
    if (issued === null) {
      return { ok: false };
    }
    return issued;
  });

  app.post("/api/enroll", async (request, reply) => {
    const parsed = enrollSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { error: "invalid request" };
    }

    try {
      return await enrollment.enroll(
        parsed.data.ticket,
        parsed.data.commitment.toLowerCase(),
      );
    } catch (error) {
      if (error instanceof EnrollmentError) {
        reply.code(400);
        return { error: error.message };
      }
      throw error;
    }
  });

  app.post("/api/blobs", async (request, reply) => {
    const contentType = baseContentType(request.headers["content-type"]);
    if (!isOctetStreamContentType(contentType)) {
      reply.code(415);
      return { error: "unsupported media type" };
    }

    const rawHash =
      (request.query as { hash?: unknown } | undefined)?.hash ??
      request.headers["x-hash"] ??
      request.headers["x-content-hash"] ??
      request.headers["content-hash"] ??
      request.headers["x-blob-hash"];

    if (typeof rawHash !== "string" || !isValidBlobHash(rawHash)) {
      reply.code(400);
      return { error: "missing or invalid hash" };
    }
    const hash = normalizeBlobHash(rawHash);

    const body = request.body;
    const bytes = Buffer.isBuffer(body)
      ? body
      : Buffer.isBuffer(body)
        ? body
        : Buffer.from(
            typeof body === "string"
              ? body
              : body === null || body === undefined
                ? ""
                : JSON.stringify(body),
            "utf8",
          );

    if (bytes.length > MAX_BLOB_SIZE) {
      reply.code(413);
      return { error: "payload too large" };
    }

    const actual = sha256Buffer(bytes);
    if (actual !== hash) {
      reply.code(400);
      return { error: "hash mismatch" };
    }

    saveBlob(db, resolvedBlobDir, hash, bytes);
    return { hash, size: bytes.length };
  });

  app.get<{ Params: { hash: string } }>(
    "/api/blobs/:hash",
    async (request, reply) => {
      const hash = normalizeBlobHash(request.params.hash);
      if (!isValidBlobHash(hash)) {
        reply.code(400);
        return { error: "invalid hash" };
      }
      if (!blobExists(resolvedBlobDir, hash)) {
        reply.code(404);
        return { error: "not found" };
      }

      reply.header("content-type", "application/octet-stream");
      reply.header("content-length", blobFileSize(resolvedBlobDir, hash));
      return reply.send(createBlobReadStream(resolvedBlobDir, hash));
    },
  );

  app.post("/api/auth/challenge", () => {
    const nonce = issueChallenge();
    return { nonce, challenge: nonce };
  });

  const authLoginSchema = z.object({
    address: z.string().min(1),
    signature: z.string().min(1).optional(),
    key: z.string().min(1).optional(),
    nonce: z.string().min(1).optional(),
    challenge: z.string().min(1).optional(),
  });

  app.post("/api/auth/login", async (request, reply) => {
    const parsed = authLoginSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { error: "invalid request" };
    }
    const token = await loginWithSignature(db, {
      address: parsed.data.address,
      signature: parsed.data.signature,
      key: parsed.data.key,
      nonce: parsed.data.nonce ?? parsed.data.challenge,
    });
    if (token === null) {
      reply.code(401);
      return { error: "invalid credentials" };
    }
    return { token, sessionToken: token };
  });

  if (process.env.DEV_LOGIN === "true") {
    // Dev-only dropdown of seeded staff accounts for the M063 login page.
    app.get("/api/auth/dev-accounts", () => ({
      accounts: listDevAccounts(db),
    }));

    const devLoginSchema = z.object({
      staffId: z.number().int().positive().optional(),
      role: z.string().min(1).optional(),
      universityId: z.string().min(1).nullish(),
    });

    app.post("/api/auth/dev-login", (request, reply) => {
      const parsed = devLoginSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { error: "invalid request" };
      }

      // Prefer an explicit staffId from the dropdown; fall back to the
      // older role-based form used by earlier milestones and tests.
      if (parsed.data.staffId !== undefined) {
        const token = devLoginByStaffId(db, parsed.data.staffId);
        if (token === null) {
          reply.code(404);
          return { error: "unknown staff account" };
        }
        return { token, sessionToken: token };
      }

      const token = devLogin(db, {
        role: parsed.data.role,
        universityId: parsed.data.universityId ?? null,
      });
      return { token, sessionToken: token };
    });
  }

  // Example protected route used by tests and portals.
  app.get("/api/staff/me", { preHandler: requireStaff() }, async (request) => {
    const header = request.headers.authorization;
    const auth = typeof header === "string" ? header : "";
    const match = /^Bearer\s+(.+)$/i.exec(auth);
    const token = match?.[1] ?? "";
    // verifySession imported lazily to avoid cycle
    const { verifySession } = await import("./services/staffAuth.js");
    const staff = verifySession(db, token);
    return { staff };
  });

  // M113: register a staff authority public key (admin only). The secret stays
  // in the browser; only the keccak256 public key is stored. In mock mode this
  // records the key for the demo; real Midnight contract registration is wired
  // when the testnet authority flow is available.
  app.put<{ Params: { id: string }; Body: { authorityPublicKey?: string } }>(
    '/api/admin/staff/:id/authority-key',
    { preHandler: requireStaff(['admin']) },
    async (request, reply) => {
      const id = Number(request.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        reply.code(400);
        return { error: 'invalid staff id' };
      }
      const body = request.body as { authorityPublicKey?: unknown } | null;
      const key =
        body && typeof body.authorityPublicKey === 'string'
          ? body.authorityPublicKey.trim().toLowerCase()
          : '';
      if (!/^[0-9a-f]{64}$/.test(key)) {
        reply.code(400);
        return { error: 'authorityPublicKey must be a 32-byte hex string' };
      }
      const result = db
        .prepare('UPDATE staff SET authority_public_key = ? WHERE id = ?')
        .run(key, id);
      if (result.changes === 0) {
        reply.code(404);
        return { error: 'not found' };
      }
      return { ok: true, staffId: id, authorityPublicKey: key };
    },
  );

  app.get(
    '/api/admin/reconcile',
    { preHandler: requireStaff(['admin']) },
    async () => {
      return reconcileAnchors(db, Date.now(), {
        anchoringConfigured: sponsor !== null,
      });
    },
  );

  // M074/M117: UGC multi-signature actions. Any UGC officer can propose; the action
  // executes only after UGC_ACTION_APPROVALS_REQUIRED distinct officers approve.
  // University staff and unauthenticated callers are refused.
  const requireUgcOfficer = requireStaff(["ugc", "ugc_officer"]);

  app.get(
    "/api/ugc/actions",
    { preHandler: requireUgcOfficer },
    (request, reply) => {
      const staff = request.staff;
      if (staff === undefined || staff.university_id !== null) {
        reply.code(403);
        return { error: "forbidden" };
      }
      return listUgcActions(db);
    },
  );

  app.post(
    "/api/ugc/actions",
    { preHandler: requireUgcOfficer },
    async (request, reply) => {
      const staff = request.staff;
      if (staff === undefined || staff.university_id !== null) {
        reply.code(403);
        return { error: "forbidden" };
      }
      const parsed = ugcActionCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { error: "invalid request" };
      }
      try {
        const action = await proposeUgcAction(db, {
          kind: parsed.data.kind,
          payload: parsed.data.payload,
          officer: staff,
          approvalSignature: parsed.data.approvalSignature,
          expiresAt: parsed.data.expiresAt,
          executeOnThreshold: config.CHAIN_MODE === 'mock',
        });
        reply.code(201);
        return action;
      } catch (error) {
        return ugcActionErrorReply(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/ugc/actions/:id/approve",
    { preHandler: requireUgcOfficer },
    async (request, reply) => {
      const staff = request.staff;
      if (staff === undefined || staff.university_id !== null) {
        reply.code(403);
        return { error: "forbidden" };
      }
      const parsed = ugcApprovalSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        reply.code(400);
        return { error: "invalid request" };
      }
      try {
        return await approveUgcAction(db, {
          actionId: request.params.id,
          officer: staff,
          approvalSignature: parsed.data.approvalSignature,
          executeOnThreshold: config.CHAIN_MODE === 'mock',
          buildUnsignedTx: config.CHAIN_MODE === 'mock' ? undefined : async (action) => {
            if (!sponsor) return null;
            try {
              const { buildUnsignedUgcActionTx } = await import('./services/ugcTxBuilder.js');
              return await buildUnsignedUgcActionTx(action, {
                sponsor,
                fetchUtxos: async (address: string) => {
                  if (address === sponsor.address) return sponsor.getUtxos();
                  return [];
                },
                changeAddress: sponsor.address,
              });
            } catch {
              return null;
            }
          },
        });
      } catch (error) {
        return ugcActionErrorReply(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/ugc/actions/:id/reject",
    { preHandler: requireUgcOfficer },
    (request, reply) => {
      const staff = request.staff;
      if (staff === undefined || staff.university_id !== null) {
        reply.code(403);
        return { error: "forbidden" };
      }
      try {
        return rejectUgcAction(db, {
          actionId: request.params.id,
          officer: staff,
        });
      } catch (error) {
        return ugcActionErrorReply(reply, error);
      }
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/ugc/actions/:id",
    { preHandler: requireUgcOfficer },
    (request, reply) => {
      const staff = request.staff;
      if (staff === undefined || staff.university_id !== null) {
        reply.code(403);
        return { error: "forbidden" };
      }
      const action = getUgcAction(db, request.params.id);
      if (action === null) {
        reply.code(404);
        return { error: "not found" };
      }
      return action;
    },
  );

  const ugcTxSignSchema = z.object({
    witnessSet: z.string().min(1),
  });

  app.post<{ Params: { id: string } }>(
    "/api/ugc/actions/:id/sign-tx",
    { preHandler: requireUgcOfficer },
    async (request, reply) => {
      const staff = request.staff;
      if (staff === undefined || staff.university_id !== null) {
        reply.code(403);
        return { error: "forbidden" };
      }
      const parsed = ugcTxSignSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        reply.code(400);
        return { error: "invalid request" };
      }
      try {
        return await submitUgcTxSignature(db, {
          actionId: request.params.id,
          officer: staff,
          witnessSet: parsed.data.witnessSet,
          mergeAndSubmit: async (action, witnessSets) => {
            if (!sponsor) throw new Error('sponsor not configured');
            if (!action.unsignedTx) throw new Error('unsigned tx missing');
            let tx = action.unsignedTx;
            for (const ws of witnessSets) {
              tx = addVKeyWitnessSetToTransaction(tx, ws);
            }
            // sponsor signs (fee payer) and submits
            return await sponsor.submit(tx);
          },
          onSubmitted: (action, txHash) => {
            // mock/local execution of matching ledger effect after on-chain submit
            // (real Midnight circuit call is handled by chain adapter in production wiring)
            void txHash;
            void action;
          },
        });
      } catch (error) {
        return ugcActionErrorReply(reply, error);
      }
    },
  );

  // M076: national summary dashboard. UGC officers only; the figures are
  // aggregates and never include student identity or complaint content.
  app.get(
    "/api/ugc/summary",
    { preHandler: requireUgcOfficer },
    async (request, reply) => {
      const staff = request.staff;
      if (staff === undefined || staff.university_id !== null) {
        reply.code(403);
        return { error: "forbidden" };
      }
      try {
        return await complaints.getNationalSummary();
      } catch (error) {
        return ledgerErrorReply(reply, error);
      }
    },
  );

  // M078: the community key copy wrapped for the UGC public key. UGC officers
  // unwrap it in the browser with the shared UGC private key to read normal
  // complaint payloads. The server itself can never unwrap it.
  app.get<{ Params: { id: string } }>(
    "/api/ugc/universities/:id/community-key",
    { preHandler: requireUgcOfficer },
    (request, reply) => {
      const staff = request.staff;
      if (staff === undefined || staff.university_id !== null) {
        reply.code(403);
        return { error: "forbidden" };
      }
      const university = getUniversity(db, request.params.id);
      if (university === null) {
        reply.code(404);
        return { error: "not found" };
      }
      if (
        university.community_key_wrapped_for_ugc === null ||
        university.community_key_wrapped_for_ugc === ""
      ) {
        reply.code(404);
        return {
          error: "no community key has been created for this university",
        };
      }
      return { wrappedForUgc: university.community_key_wrapped_for_ugc };
    },
  );

  app.post(
    "/api/complaints",
    { preHandler: enrollmentProof },
    async (request, reply) => {
      const parsed = fileComplaintInputSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { error: "invalid request" };
      }

      try {
        const result = await complaints.fileComplaint(parsed.data);
        const row = db
          .prepare('SELECT deadline_at FROM ml_complaints WHERE id = ?')
          .get(result.id) as { deadline_at: string } | undefined;
        void anchors
          .onComplaintFiled({
            complaintId: result.id,
            payloadHash: parsed.data.payloadHash,
            deadlineAt: row?.deadline_at ?? '',
          })
          .catch(() => {});
        return result;
      } catch (error) {
        return ledgerErrorReply(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/complaints/:id/support",
    { preHandler: enrollmentProof },
    async (request, reply) => {
      const parsed = supportComplaintInputSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { error: "invalid request" };
      }
      if (parsed.data.complaintId !== request.params.id) {
        reply.code(400);
        return { error: "complaint id mismatch" };
      }

      try {
        return await complaints.supportComplaint(parsed.data);
      } catch (error) {
        return ledgerErrorReply(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/complaints/:id/status",
    {
      preHandler: requireStaff(["investigator", "admin", "ugc", "ugc_officer"]),
    },
    async (request, reply) => {
      const parsed = complaintStatusSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { error: "invalid request" };
      }

      const staff = request.staff;
      if (staff === undefined) {
        reply.code(401);
        return { error: "missing token" };
      }

      try {
        if (staff.university_id !== null) {
          await complaints.getComplaint({
            viewerRole: "university",
            universityId: staff.university_id,
            complaintId: request.params.id,
          });
        }
        const result = await complaints.updateStatus({
          complaintId: request.params.id,
          newStatus: parsed.data.newStatus,
          outcomeHash: parsed.data.outcomeHash,
          outcomeLocator: parsed.data.outcomeLocator,
          outcomeLocatorUgc: parsed.data.outcomeLocatorUgc,
          ownerRole: staffOwnerRole(staff),
        });
        const history = await complaints.getHistory({
          viewerRole: staffOwnerRole(staff) === 'ugc' ? 'ugc' : 'university',
          universityId: staff.university_id ?? undefined,
          complaintId: request.params.id,
        });
        void anchors
          .onStatusChanged({
            complaintId: request.params.id,
            status: parsed.data.newStatus,
            historyIndex: Math.max(0, history.entries.length - 1),
          })
          .catch(() => {});
        if (parsed.data.newStatus === 'finished') {
          const row = db
            .prepare('SELECT payload_hash FROM ml_complaints WHERE id = ?')
            .get(request.params.id) as { payload_hash: string } | undefined;
          if (row?.payload_hash) {
            void anchors
              .onFinished({
                complaintId: request.params.id,
                payloadHash: row.payload_hash,
              })
              .catch(() => {});
          }
        }
        return result;
      } catch (error) {
        return ledgerErrorReply(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/complaints/:id/reopen",
    { preHandler: requireStaff() },
    async (request, reply) => {
      const staff = request.staff;
      if (staff === undefined) {
        reply.code(401);
        return { error: "missing token" };
      }
      if (staffOwnerRole(staff) !== "ugc") {
        reply.code(403);
        return { error: "forbidden" };
      }

      try {
        return await complaints.reopenComplaint({
          complaintId: request.params.id,
        });
      } catch (error) {
        return ledgerErrorReply(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/complaints/:id/notes",
    { preHandler: requireStaff() },
    async (request, reply) => {
      const staff = request.staff;
      if (staff === undefined) {
        reply.code(401);
        return { error: "missing token" };
      }
      if (staffOwnerRole(staff) !== "ugc") {
        reply.code(403);
        return { error: "forbidden" };
      }
      const parsed = complaintNoteSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { error: "invalid request" };
      }
      const sealedBlobHash = normalizeBlobHash(parsed.data.sealedBlobHash);
      if (!blobExists(resolvedBlobDir, sealedBlobHash)) {
        reply.code(400);
        return { error: "note blob was not uploaded" };
      }

      try {
        return await complaints.addNote({
          complaintId: request.params.id,
          sealedBlobHash,
        });
      } catch (error) {
        return ledgerErrorReply(reply, error);
      }
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/complaints/:id/notes",
    async (request, reply) => {
      const parsedQuery = universityQuerySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        reply.code(400);
        return { error: "invalid query" };
      }
      const viewer = resolveViewer(
        db,
        request,
        parsedQuery.data.university,
        reply,
      );
      if (viewer === null) {
        return reply;
      }

      try {
        return await complaints.listNotes({
          viewerRole: viewer.viewerRole,
          universityId: viewer.universityId,
          complaintId: request.params.id,
        });
      } catch (error) {
        return ledgerErrorReply(reply, error);
      }
    },
  );

  app.get("/api/complaints", async (request, reply) => {
    const parsedQuery = complaintListQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      reply.code(400);
      return { error: "invalid query" };
    }
    const viewer = resolveViewer(
      db,
      request,
      parsedQuery.data.university,
      reply,
    );
    if (viewer === null) {
      return reply;
    }

    try {
      return await complaints.listComplaints({
        viewerRole: viewer.viewerRole,
        universityId: viewer.universityId,
        status: parsedQuery.data.status,
        category: parsedQuery.data.category,
        ownerRole: parsedQuery.data.ownerRole,
        escalated: parsedQuery.data.escalated,
      });
    } catch (error) {
      return ledgerErrorReply(reply, error);
    }
  });

  app.get<{ Params: { id: string } }>(
    "/api/complaints/:id",
    async (request, reply) => {
      const parsedQuery = universityQuerySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        reply.code(400);
        return { error: "invalid query" };
      }
      const viewer = resolveViewer(
        db,
        request,
        parsedQuery.data.university,
        reply,
      );
      if (viewer === null) {
        return reply;
      }

      try {
        return await complaints.getComplaint({
          viewerRole: viewer.viewerRole,
          universityId: viewer.universityId,
          complaintId: request.params.id,
        });
      } catch (error) {
        return ledgerErrorReply(reply, error);
      }
    },
  );

  // Status history contains only status, time, actor role and note hashes.
  // Students, university staff and UGC staff may read it for their own scope.
  app.get<{ Params: { id: string } }>(
    "/api/complaints/:id/history",
    async (request, reply) => {
      const parsedQuery = universityQuerySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        reply.code(400);
        return { error: "invalid query" };
      }
      const viewer = resolveViewer(
        db,
        request,
        parsedQuery.data.university,
        reply,
      );
      if (viewer === null) {
        return reply;
      }

      try {
        return await complaints.getHistory({
          viewerRole: viewer.viewerRole,
          universityId: viewer.universityId,
          complaintId: request.params.id,
        });
      } catch (error) {
        return ledgerErrorReply(reply, error);
      }
    },
  );

  app.get("/api/stats", async (request, reply) => {
    const parsedQuery = universityQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      reply.code(400);
      return { error: "invalid query" };
    }
    const viewer = resolveViewer(
      db,
      request,
      parsedQuery.data.university,
      reply,
    );
    if (viewer === null) {
      return reply;
    }

    try {
      return await complaints.getStats({
        viewerRole: viewer.viewerRole,
        universityId: viewer.universityId,
      });
    } catch (error) {
      return ledgerErrorReply(reply, error);
    }
  });

  app.get<{ Params: { id: string } }>(
    "/api/universities/:id/leaves",
    async (request, reply) => {
      if (getUniversity(db, request.params.id) === null) {
        reply.code(404);
        return { error: "not found" };
      }
      try {
        return await complaints.getLeaves({
          universityId: request.params.id,
        });
      } catch (error) {
        return ledgerErrorReply(reply, error);
      }
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/universities/:id/roots",
    async (request, reply) => {
      if (getUniversity(db, request.params.id) === null) {
        reply.code(404);
        return { error: "not found" };
      }
      try {
        return await complaints.getRoots({
          universityId: request.params.id,
        });
      } catch (error) {
        return ledgerErrorReply(reply, error);
      }
    },
  );

  // Merkle membership witness for a student's commitment (M099). The portal
  // uses it to build membership proofs without downloading the full leaf list
  // or sending the leaf index to the server.
  app.get<{ Params: { id: string } }>(
    "/api/universities/:id/witness",
    async (request, reply) => {
      if (getUniversity(db, request.params.id) === null) {
        reply.code(404);
        return { error: "not found" };
      }
      const { commitment } = request.query as { commitment?: string };
      if (typeof commitment !== "string" || commitment.length === 0) {
        reply.code(400);
        return { error: "commitment is required" };
      }
      try {
        return await complaints.buildWitness({
          universityId: request.params.id,
          commitment,
        });
      } catch (error) {
        return ledgerErrorReply(reply, error);
      }
    },
  );

  // Relay submission for student-proven Midnight transactions (M109). The
  // relay balances fees with the sponsor wallet and submits the proven
  // transaction. It never logs the body, IP address or any identifier.
  app.post("/api/relay/submit", async (request, reply) => {
    const body = (request.body ?? {}) as { transaction?: unknown };
    const transaction =
      typeof body.transaction === "string" ? body.transaction : "";
    try {
      const result = await relay.submit(transaction);
      return { txHash: result.txHash };
    } catch (error) {
      if (error instanceof RelayInputError) {
        reply.code(400);
        return { error: error.message };
      }
      if (error instanceof RelayNotConfiguredError) {
        reply.code(503);
        return { error: error.message };
      }
      reply.code(500);
      return { error: "relay failed" };
    }
  });

  // Sponsor wallet info (M092). Only staff with the admin role may read it.
  // The response carries the sponsor address and lovelace total only.
  app.get("/api/admin/sponsor", { preHandler: requireStaff(["admin"])}, async (request, reply) => {
    if (sponsor === null) {
      reply.code(503);
      return { error: "sponsor is not configured" };
    }
    try {
      const lovelace = await sponsor.getBalance();
      return {
        address: sponsor.address,
        lovelace,
        ada: formatAda(lovelace),
      };
    } catch {
      reply.code(500);
      return { error: "sponsor unavailable" };
    }
  });

  // Community key delivery to enrolled students (M060). Only a caller with a
  // valid membership proof receives the key; the proof is verified and then
  // discarded, and the key itself is never logged.
  app.post<{ Params: { id: string } }>(
    "/api/universities/:id/community-key",
    { preHandler: enrollmentProof },
    async (request, reply) => {
      try {
        const communityKey = await deliverCommunityKey(
          db,
          request.params.id,
          config.COMMUNITY_DELIVERY_SECRET,
        );
        return { communityKey };
      } catch (error) {
        if (error instanceof CommunityKeyError) {
          reply.code(error.statusCode);
          return { error: error.message };
        }
        throw error;
      }
    },
  );

  // The UGC public key is public knowledge: students wrap staff-involved
  // payload and evidence keys for it (M060), universities wrap community
  // keys for it (M065).
  app.get("/api/ugc/public-key", async (_request, reply) => {
    const publicKeyJwk = getUgcPublicKeyJwk(db);
    if (publicKeyJwk === null) {
      reply.code(404);
      return { error: "ugc public key not registered" };
    }
    // The database stores the JWK as JSON text; clients expect the parsed
    // object (the university metadata route keeps the text form).
    try {
      return { publicKeyJwk: JSON.parse(publicKeyJwk) as JsonWebKey };
    } catch {
      reply.code(500);
      return { error: "ugc public key is malformed" };
    }
  });

  app.get("/api/events", (request, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    reply.raw.write("retry: 2500\n: connected\n\n");

    const client = {
      write: (chunk: string) => reply.raw.write(chunk),
      end: () => reply.raw.end(),
    };
    addClient(client);

    request.raw.on("close", () => {
      removeClient(client);
    });
  });

  // Dev/test helper for the SSE human test. It is not registered in a
  // production build or in automated tests (which use NODE_ENV=test).
  if (
    process.env.NODE_ENV !== "production" &&
    process.env.NODE_ENV !== "test"
  ) {
    app.post("/api/events/publish", (request) => {
      const body = (request.body ?? {}) as { type?: string; id?: string };
      const event = {
        type: typeof body.type === "string" ? body.type : "test.event",
        id: typeof body.id === "string" ? body.id : `evt-${Date.now()}`,
      };
      publish(event);
      return { ok: true, event };
    });
  }

  return app;
};
export { requireEnrollmentProof } from "./hooks/requireEnrollmentProof.js";

export { publish } from "./services/events.js";
