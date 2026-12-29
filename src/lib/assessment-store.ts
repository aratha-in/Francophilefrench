import crypto from "crypto";
import fs from "fs";
import path from "path";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import {
  generateTimeAllocations,
  validateManualSlot,
} from "./assessment-allocator";
import {
  buildRollNumber,
  formatSessionDate,
  formatTime12h,
  formatWindowLabel,
  getNextSaturdayIst,
  getNowIstTimestamp,
  getTodayIstIso,
  isSaturdayDate,
  parseIsoDateStrict,
  timeStringToMinutes,
} from "./assessment-dates";
import {
  buildAdminAlertEmail,
  buildRegistrationConfirmationEmail,
  buildTimeAllocationEmail,
  EmailMessage,
  sendEmail,
} from "./assessment-email";
import {
  AdminSettingsRecord,
  AssessmentDbSchema,
  AssessmentError,
  AssessmentType,
  CandidateLookupDTO,
  CandidateRecord,
  DEFAULT_ADMIN_SETTINGS,
  ExaminationSessionRecord,
  NotificationLogRecord,
  NotificationStatus,
  PublicConfirmationDTO,
  PublicSessionSummary,
  RegistrationRecord,
  RegistrationWithCandidate,
  SessionRegistrationStatus,
} from "./assessment-types";

const LOCAL_DB_PATH = path.join(process.cwd(), "data", "assessment-db.json");

export type StorageMode = "supabase" | "local-json";

let mutexQueue: Promise<unknown> = Promise.resolve();

function withLocalLock<T>(fn: () => Promise<T> | T): Promise<T> {
  const run = mutexQueue.then(() => fn());
  mutexQueue = run.catch(() => undefined);
  return run;
}

let cachedSupabaseClient: SupabaseClient | null = null;
let supabaseCheck: { available: boolean; checkedAt: number } | null = null;

function getServerSupabaseClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  if (!cachedSupabaseClient) {
    cachedSupabaseClient = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return cachedSupabaseClient;
}

export async function getActiveStorageMode(): Promise<StorageMode> {
  const client = getServerSupabaseClient();
  if (!client) return "local-json";

  const now = Date.now();
  if (supabaseCheck && now - supabaseCheck.checkedAt < 60_000) {
    return supabaseCheck.available ? "supabase" : "local-json";
  }

  try {
    const { error } = await client
      .from("examination_sessions")
      .select("id", { head: true, count: "exact" });
    const available = !error;
    supabaseCheck = { available, checkedAt: now };
    return available ? "supabase" : "local-json";
  } catch {
    supabaseCheck = { available: false, checkedAt: now };
    return "local-json";
  }
}

function makeEmptyLocalDb(): AssessmentDbSchema {
  return {
    candidates: [],
    examination_sessions: [],
    registrations: [],
    admin_settings: { ...DEFAULT_ADMIN_SETTINGS, updated_at: getNowIstTimestamp() },
    assessment_notifications: [],
  };
}

function readLocalDb(): AssessmentDbSchema {
  try {
    if (!fs.existsSync(LOCAL_DB_PATH)) {
      const initial = makeEmptyLocalDb();
      writeLocalDb(initial);
      return initial;
    }
    const raw = fs.readFileSync(LOCAL_DB_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<AssessmentDbSchema>;
    return {
      candidates: parsed.candidates ?? [],
      examination_sessions: parsed.examination_sessions ?? [],
      registrations: parsed.registrations ?? [],
      admin_settings: {
        ...DEFAULT_ADMIN_SETTINGS,
        ...(parsed.admin_settings ?? {}),
      },
      assessment_notifications: parsed.assessment_notifications ?? [],
    };
  } catch {
    return makeEmptyLocalDb();
  }
}

function writeLocalDb(data: AssessmentDbSchema): void {
  const dir = path.dirname(LOCAL_DB_PATH);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${LOCAL_DB_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf-8");
  fs.renameSync(tmpPath, LOCAL_DB_PATH);
}

function toPublicSessionSummary(
  session: ExaminationSessionRecord,
  confirmedCount: number
): PublicSessionSummary {
  const remainingSeats = Math.max(0, session.maximum_capacity - confirmedCount);
  return {
    id: session.id,
    examinationDate: session.examination_date,
    formattedDate: formatSessionDate(session.examination_date),
    startTime: session.start_time,
    endTime: session.end_time,
    windowLabel: formatWindowLabel(session.start_time, session.end_time),
    maximumCapacity: session.maximum_capacity,
    registeredCount: confirmedCount,
    remainingSeats,
    registrationStatus: session.registration_status,
    allocationStatus: session.allocation_status,
    publicationStatus: session.publication_status,
  };
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizeMobile(mobile: string): string {
  const trimmed = mobile.trim().replace(/[^\d+]/g, "");
  return trimmed.startsWith("+") ? trimmed : `+91${trimmed}`;
}

export function validateCandidateInput(input: {
  fullName?: unknown;
  mobileNumber?: unknown;
  email?: unknown;
  assessmentType?: unknown;
  examinationDate?: unknown;
}): {
  fullName: string;
  mobileNumber: string;
  email: string;
  assessmentType: AssessmentType;
  examinationDate: string | null;
} {
  const fullName = typeof input.fullName === "string" ? input.fullName.trim().replace(/\s+/g, " ") : "";
  const rawMobile = typeof input.mobileNumber === "string" ? input.mobileNumber.trim() : "";
  const email = typeof input.email === "string" ? normalizeEmail(input.email) : "";
  const assessmentType = typeof input.assessmentType === "string" ? input.assessmentType.trim().toUpperCase() : "";
  const rawDate = typeof input.examinationDate === "string" && input.examinationDate.trim()
    ? input.examinationDate.trim()
    : null;

  if (fullName.length < 2 || fullName.length > 120) {
    throw new AssessmentError("INVALID_NAME", "Please enter a valid full name (2–120 characters).", 400);
  }

  const digits = rawMobile.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) {
    throw new AssessmentError("INVALID_MOBILE", "Please enter a valid mobile number with country code.", 400);
  }
  const mobileNumber = normalizeMobile(rawMobile);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw new AssessmentError("INVALID_EMAIL", "Please enter a valid email address.", 400);
  }

  if (assessmentType !== "TCF" && assessmentType !== "TEF") {
    throw new AssessmentError("INVALID_TYPE", "Assessment type must be either TCF or TEF.", 400);
  }

  if (rawDate) {
    if (!parseIsoDateStrict(rawDate)) {
      throw new AssessmentError("INVALID_DATE", "Examination date must be in YYYY-MM-DD format.", 400);
    }
    if (!isSaturdayDate(rawDate)) {
      throw new AssessmentError("NOT_A_SATURDAY", "Assessments are only scheduled on Saturdays.", 400);
    }
    if (rawDate < getTodayIstIso()) {
      throw new AssessmentError("PAST_DATE", "Cannot register for a past examination date.", 400);
    }
  }

  return {
    fullName,
    mobileNumber,
    email,
    assessmentType,
    examinationDate: rawDate,
  };
}

async function dispatchAndLogEmails(messages: EmailMessage[]): Promise<
  Array<{ message: EmailMessage; log: NotificationLogRecord }>
> {
  const results: Array<{ message: EmailMessage; log: NotificationLogRecord }> = [];
  for (const message of messages) {
    const res = await sendEmail(message);
    const log: NotificationLogRecord = {
      id: crypto.randomUUID(),
      registration_id: message.registrationId ?? null,
      examination_session_id: message.sessionId ?? null,
      recipient_email: message.to,
      recipient_role: message.recipientRole,
      notification_type: message.notificationType,
      subject: message.subject,
      body_text: message.text,
      delivery_status: res.deliveryStatus,
      provider: res.provider,
      error_message: res.errorMessage,
      created_at: getNowIstTimestamp(),
    };
    results.push({ message, log });
  }
  return results;
}

async function persistNotificationLogs(logs: NotificationLogRecord[]): Promise<void> {
  if (logs.length === 0) return;
  const mode = await getActiveStorageMode();
  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    await supabase.from("assessment_notifications").insert(
      logs.map((l) => ({
        id: l.id,
        registration_id: l.registration_id,
        examination_session_id: l.examination_session_id,
        recipient_email: l.recipient_email,
        recipient_role: l.recipient_role,
        notification_type: l.notification_type,
        subject: l.subject,
        body_text: l.body_text,
        delivery_status: l.delivery_status,
        provider: l.provider,
        error_message: l.error_message,
        created_at: l.created_at,
      }))
    );
    return;
  }

  await withLocalLock(() => {
    const db = readLocalDb();
    db.assessment_notifications.unshift(...logs);
    writeLocalDb(db);
  });
}

// ============================================================
// Public Queries
// ============================================================

export async function getAdminSettings(): Promise<AdminSettingsRecord> {
  const mode = await getActiveStorageMode();
  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    const { data } = await supabase
      .from("admin_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();
    if (data) return data as AdminSettingsRecord;
    return { ...DEFAULT_ADMIN_SETTINGS };
  }
  return readLocalDb().admin_settings;
}

export async function getOrCreateUpcomingSessionSummary(
  targetDate?: string
): Promise<{
  session: PublicSessionSummary;
  upcomingSessions: PublicSessionSummary[];
  storageMode: StorageMode;
}> {
  const mode = await getActiveStorageMode();
  const settings = await getAdminSettings();
  const todayIst = getTodayIstIso();
  const defaultSaturday = getNextSaturdayIst(new Date(), settings.examination_start_time);

  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    const dateToEnsure = targetDate && isSaturdayDate(targetDate) ? targetDate : defaultSaturday;

    await supabase
      .from("examination_sessions")
      .upsert(
        {
          examination_date: dateToEnsure,
          start_time: settings.examination_start_time,
          end_time: settings.examination_end_time,
          maximum_capacity: settings.registration_capacity,
        },
        { onConflict: "examination_date", ignoreDuplicates: true }
      );

    const { data: sessions } = await supabase
      .from("examination_sessions")
      .select("*")
      .gte("examination_date", todayIst)
      .order("examination_date", { ascending: true });

    const list = (sessions ?? []) as ExaminationSessionRecord[];
    const sessionIds = list.map((s) => s.id);
    const counts = new Map<string, number>();

    if (sessionIds.length > 0) {
      const { data: regs } = await supabase
        .from("registrations")
        .select("examination_session_id")
        .in("examination_session_id", sessionIds)
        .eq("registration_status", "Confirmed");
      for (const r of regs ?? []) {
        const sid = r.examination_session_id as string;
        counts.set(sid, (counts.get(sid) ?? 0) + 1);
      }
    }

    const summaries = list.map((s) => toPublicSessionSummary(s, counts.get(s.id) ?? 0));
    const active =
      (targetDate ? summaries.find((s) => s.examinationDate === targetDate) : undefined) ??
      summaries.find((s) => s.registrationStatus === "Open") ??
      summaries[0];

    return { session: active, upcomingSessions: summaries, storageMode: mode };
  }

  return await withLocalLock(() => {
    const db = readLocalDb();
    const ensureDate = targetDate && isSaturdayDate(targetDate) ? targetDate : defaultSaturday;
    if (!db.examination_sessions.some((s) => s.examination_date === ensureDate)) {
      const nowIso = getNowIstTimestamp();
      db.examination_sessions.push({
        id: crypto.randomUUID(),
        examination_date: ensureDate,
        start_time: db.admin_settings.examination_start_time,
        end_time: db.admin_settings.examination_end_time,
        maximum_capacity: db.admin_settings.registration_capacity,
        registration_status: "Open",
        allocation_status: "Pending",
        publication_status: "Unpublished",
        next_roll_sequence: 1,
        created_at: nowIso,
        updated_at: nowIso,
      });
      writeLocalDb(db);
    }

    const upcoming = db.examination_sessions
      .filter((s) => s.examination_date >= todayIst)
      .sort((a, b) => a.examination_date.localeCompare(b.examination_date));

    const summaries = upcoming.map((s) => {
      const count = db.registrations.filter(
        (r) => r.examination_session_id === s.id && r.registration_status === "Confirmed"
      ).length;
      return toPublicSessionSummary(s, count);
    });

    const active =
      (targetDate ? summaries.find((s) => s.examinationDate === targetDate) : undefined) ??
      summaries.find((s) => s.registrationStatus === "Open") ??
      summaries[0];

    return { session: active, upcomingSessions: summaries, storageMode: mode };
  });
}

// ============================================================
// Registration (Atomic capacity enforcement + Roll Number + Auto-Allocation)
// ============================================================

export async function registerCandidate(rawInput: {
  fullName?: unknown;
  mobileNumber?: unknown;
  email?: unknown;
  assessmentType?: unknown;
  examinationDate?: unknown;
}): Promise<PublicConfirmationDTO> {
  const input = validateCandidateInput(rawInput);
  const mode = await getActiveStorageMode();
  const settings = await getAdminSettings();
  const examDate =
    input.examinationDate ?? getNextSaturdayIst(new Date(), settings.examination_start_time);

  let registrationId = "";
  let sessionId = "";
  let rollNumber = "";
  let confirmedCount = 0;
  let maximumCapacity = settings.registration_capacity;
  let sessionStatus: SessionRegistrationStatus = "Open";
  let sessionStartTime = settings.examination_start_time;
  let sessionEndTime = settings.examination_end_time;

  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    const { data, error } = await supabase.rpc("register_tcf_tef_candidate", {
      p_full_name: input.fullName,
      p_mobile_number: input.mobileNumber,
      p_email: input.email,
      p_assessment_type: input.assessmentType,
      p_examination_date: examDate,
      p_default_capacity: settings.registration_capacity,
      p_default_start_time: settings.examination_start_time,
      p_default_end_time: settings.examination_end_time,
    });

    if (error) {
      const msg = error.message || "";
      if (msg.includes("DUPLICATE_REGISTRATION")) {
        throw new AssessmentError(
          "DUPLICATE_REGISTRATION",
          "This email address is already registered for this Saturday assessment.",
          409
        );
      }
      if (msg.includes("PREVIOUSLY_CANCELLED")) {
        throw new AssessmentError(
          "PREVIOUSLY_CANCELLED",
          "A previous registration for this email was cancelled. Please contact the administrator to reopen it.",
          409
        );
      }
      if (msg.includes("SESSION_FULL")) {
        throw new AssessmentError(
          "SESSION_FULL",
          "This Saturday assessment has reached its maximum capacity of 10 candidates. Registration is now closed.",
          409
        );
      }
      if (msg.includes("SESSION_CLOSED")) {
        throw new AssessmentError(
          "SESSION_CLOSED",
          "Registration for this Saturday assessment is closed.",
          409
        );
      }
      if (msg.includes("SESSION_CANCELLED")) {
        throw new AssessmentError(
          "SESSION_CANCELLED",
          "This Saturday assessment has been cancelled.",
          409
        );
      }
      throw new AssessmentError("DB_ERROR", msg || "Registration failed.", 500);
    }

    const result = data as {
      registration_id: string;
      session_id: string;
      roll_number: string;
      confirmed_count: number;
      maximum_capacity: number;
      registration_status: SessionRegistrationStatus;
    };
    registrationId = result.registration_id;
    sessionId = result.session_id;
    rollNumber = result.roll_number;
    confirmedCount = result.confirmed_count;
    maximumCapacity = result.maximum_capacity;
    sessionStatus = result.registration_status;

    const { data: sessionRow } = await supabase
      .from("examination_sessions")
      .select("start_time, end_time")
      .eq("id", sessionId)
      .single();
    if (sessionRow) {
      sessionStartTime = sessionRow.start_time as string;
      sessionEndTime = sessionRow.end_time as string;
    }
  } else {
    const localResult = await withLocalLock(() => {
      const db = readLocalDb();
      const nowIso = getNowIstTimestamp();

      let session = db.examination_sessions.find((s) => s.examination_date === examDate);
      if (!session) {
        session = {
          id: crypto.randomUUID(),
          examination_date: examDate,
          start_time: db.admin_settings.examination_start_time,
          end_time: db.admin_settings.examination_end_time,
          maximum_capacity: db.admin_settings.registration_capacity,
          registration_status: "Open",
          allocation_status: "Pending",
          publication_status: "Unpublished",
          next_roll_sequence: 1,
          created_at: nowIso,
          updated_at: nowIso,
        };
        db.examination_sessions.push(session);
      }

      if (session.registration_status === "Cancelled") {
        throw new AssessmentError(
          "SESSION_CANCELLED",
          "This Saturday assessment has been cancelled.",
          409
        );
      }
      if (session.registration_status === "Closed") {
        throw new AssessmentError(
          "SESSION_CLOSED",
          "Registration for this Saturday assessment is closed.",
          409
        );
      }

      let candidate = db.candidates.find((c) => c.email.toLowerCase() === input.email);
      if (!candidate) {
        candidate = {
          id: crypto.randomUUID(),
          full_name: input.fullName,
          mobile_number: input.mobileNumber,
          email: input.email,
          created_at: nowIso,
          updated_at: nowIso,
        };
        db.candidates.push(candidate);
      }

      const existingForSession = db.registrations.find(
        (r) => r.examination_session_id === session!.id && r.candidate_id === candidate!.id
      );
      if (existingForSession) {
        if (existingForSession.registration_status === "Confirmed") {
          throw new AssessmentError(
            "DUPLICATE_REGISTRATION",
            "This email address is already registered for this Saturday assessment.",
            409
          );
        }
        throw new AssessmentError(
          "PREVIOUSLY_CANCELLED",
          "A previous registration for this email was cancelled. Please contact the administrator to restore it.",
          409
        );
      }

      const currentConfirmed = db.registrations.filter(
        (r) => r.examination_session_id === session!.id && r.registration_status === "Confirmed"
      ).length;

      if (currentConfirmed >= session.maximum_capacity) {
        session.registration_status = "Full";
        session.updated_at = nowIso;
        writeLocalDb(db);
        throw new AssessmentError(
          "SESSION_FULL",
          `This Saturday assessment has reached its maximum capacity of ${session.maximum_capacity} candidates. Registration is now closed.`,
          409
        );
      }

      // Refresh candidate details after confirming not duplicate
      candidate.full_name = input.fullName;
      candidate.mobile_number = input.mobileNumber;
      candidate.updated_at = nowIso;

      const seq = session.next_roll_sequence;
      const roll = buildRollNumber(input.assessmentType, session.examination_date, seq);
      const reg: RegistrationRecord = {
        id: crypto.randomUUID(),
        candidate_id: candidate.id,
        examination_session_id: session.id,
        roll_number: roll,
        assessment_type: input.assessmentType,
        registration_status: "Confirmed",
        allocated_start_time: null,
        allocated_end_time: null,
        station_number: null,
        notification_status: "Confirmation Pending",
        registered_at: nowIso,
        cancelled_at: null,
        updated_at: nowIso,
      };
      db.registrations.push(reg);

      const newCount = currentConfirmed + 1;
      session.next_roll_sequence = seq + 1;
      session.registration_status =
        newCount >= session.maximum_capacity ? "Full" : "Open";
      session.updated_at = nowIso;

      writeLocalDb(db);

      return {
        registrationId: reg.id,
        sessionId: session.id,
        rollNumber: roll,
        confirmedCount: newCount,
        maximumCapacity: session.maximum_capacity,
        sessionStatus: session.registration_status,
        sessionStartTime: session.start_time,
        sessionEndTime: session.end_time,
      };
    });

    registrationId = localResult.registrationId;
    sessionId = localResult.sessionId;
    rollNumber = localResult.rollNumber;
    confirmedCount = localResult.confirmedCount;
    maximumCapacity = localResult.maximumCapacity;
    sessionStatus = localResult.sessionStatus;
    sessionStartTime = localResult.sessionStartTime;
    sessionEndTime = localResult.sessionEndTime;
  }

  // Send confirmation + admin notifications
  const outgoing: EmailMessage[] = [
    buildRegistrationConfirmationEmail({
      to: input.email,
      candidateName: input.fullName,
      rollNumber,
      assessmentType: input.assessmentType,
      examinationDate: examDate,
      startTime: sessionStartTime,
      endTime: sessionEndTime,
      registrationId,
      sessionId,
    }),
    buildAdminAlertEmail({
      notificationType: "admin_new_registration",
      subject: `New ${input.assessmentType} Registration: ${rollNumber}`,
      summary: `${input.fullName} registered for the ${formatSessionDate(examDate)} assessment (${confirmedCount}/${maximumCapacity}).`,
      details: {
        "Roll Number": rollNumber,
        Candidate: input.fullName,
        Email: input.email,
        Mobile: input.mobileNumber,
        "Assessment Type": input.assessmentType,
        "Session Fill": `${confirmedCount} / ${maximumCapacity}`,
      },
      registrationId,
      sessionId,
    }),
  ];

  if (confirmedCount === 5) {
    outgoing.push(
      buildAdminAlertEmail({
        notificationType: "admin_milestone_5",
        subject: `Milestone: 5 Candidates Registered (${examDate})`,
        summary: `Half of the seats for ${formatSessionDate(examDate)} have now been filled.`,
        details: {
          "Examination Date": formatSessionDate(examDate),
          "Confirmed Candidates": `${confirmedCount} / ${maximumCapacity}`,
          "Remaining Seats": `${Math.max(0, maximumCapacity - confirmedCount)}`,
        },
        sessionId,
      })
    );
  }

  if (confirmedCount >= maximumCapacity) {
    outgoing.push(
      buildAdminAlertEmail({
        notificationType: "admin_milestone_10",
        subject: `Capacity Reached: ${confirmedCount} Candidates (${examDate})`,
        summary: `Registration for ${formatSessionDate(examDate)} is now FULL and has been closed automatically.`,
        details: {
          "Examination Date": formatSessionDate(examDate),
          "Confirmed Candidates": `${confirmedCount} / ${maximumCapacity}`,
          Status: "Full (Closed)",
        },
        sessionId,
      })
    );
  }

  const dispatched = await dispatchAndLogEmails(outgoing);
  const confirmResult = dispatched[0]?.log.delivery_status;
  await persistNotificationLogs(dispatched.map((d) => d.log));
  await updateRegistrationNotificationStatus(
    registrationId,
    confirmResult === "failed" ? "Failed" : "Confirmation Sent"
  );

  // Trigger automatic allocation (and optional automatic publication) when reaching capacity
  if (confirmedCount >= maximumCapacity && settings.automatic_allocation) {
    try {
      await generateScheduleForSession(sessionId, {
        autoPublish: settings.automatic_publication,
      });
    } catch (err) {
      await persistNotificationLogs([
        {
          id: crypto.randomUUID(),
          registration_id: null,
          examination_session_id: sessionId,
          recipient_email: settings.contact_email,
          recipient_role: "admin",
          notification_type: "admin_schedule_generated",
          subject: `Auto-allocation needs attention (${examDate})`,
          body_text:
            err instanceof Error
              ? err.message
              : "Could not automatically allocate slots.",
          delivery_status: "failed",
          provider: "allocator",
          error_message: err instanceof Error ? err.message : "Allocation failed",
          created_at: getNowIstTimestamp(),
        },
      ]);
    }
  }

  // IMPORTANT: Never expose individual time slots on registration confirmation!
  return {
    candidateName: input.fullName,
    rollNumber,
    assessmentType: input.assessmentType,
    examinationDate: examDate,
    formattedDate: formatSessionDate(examDate),
    windowLabel: formatWindowLabel(sessionStartTime, sessionEndTime),
    registrationStatus: "Confirmed",
    sessionStatus,
    message:
      "Registration confirmed! Your individual examination time slot will be allocated and communicated after registration closes.",
  };
}

async function updateRegistrationNotificationStatus(
  registrationId: string,
  status: NotificationStatus
): Promise<void> {
  const mode = await getActiveStorageMode();
  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    await supabase
      .from("registrations")
      .update({ notification_status: status, updated_at: getNowIstTimestamp() })
      .eq("id", registrationId);
    return;
  }
  await withLocalLock(() => {
    const db = readLocalDb();
    const reg = db.registrations.find((r) => r.id === registrationId);
    if (reg) {
      reg.notification_status = status;
      reg.updated_at = getNowIstTimestamp();
      writeLocalDb(db);
    }
  });
}

// ============================================================
// Candidate Self-Service Lookup (Own record only; hides time until Published)
// ============================================================

export async function lookupCandidateRegistration(params: {
  rollNumber: string;
  email: string;
}): Promise<CandidateLookupDTO> {
  const rollNumber = params.rollNumber.trim().toUpperCase();
  const email = normalizeEmail(params.email);

  if (!rollNumber || !email) {
    throw new AssessmentError("INVALID_LOOKUP", "Both roll number and email address are required.", 400);
  }

  const record = await findRegistrationByRollNumber(rollNumber);
  if (!record || record.registration.candidate.email.toLowerCase() !== email) {
    throw new AssessmentError(
      "NOT_FOUND",
      "No registration matched that roll number and email address.",
      404
    );
  }

  const { registration, session } = record;
  const isPublished =
    session.publication_status === "Published" &&
    registration.registration_status === "Confirmed" &&
    Boolean(registration.allocated_start_time && registration.allocated_end_time);

  return {
    candidateName: registration.candidate.full_name,
    rollNumber: registration.roll_number,
    assessmentType: registration.assessment_type,
    examinationDate: session.examination_date,
    formattedDate: formatSessionDate(session.examination_date),
    windowLabel: formatWindowLabel(session.start_time, session.end_time),
    registrationStatus: registration.registration_status,
    sessionStatus: session.registration_status,
    publicationStatus: session.publication_status,
    timeSlot: isPublished
      ? {
          startTime: registration.allocated_start_time!,
          endTime: registration.allocated_end_time!,
          label: `${formatTime12h(registration.allocated_start_time!)} – ${formatTime12h(registration.allocated_end_time!)} IST`,
          stationNumber: registration.station_number,
        }
      : null,
    hallTicketAvailable: isPublished,
    message:
      registration.registration_status === "Cancelled"
        ? "This registration has been cancelled. Contact admissions if you need assistance."
        : isPublished
          ? "Your individual examination time slot is published. You may download your Hall Ticket below."
          : "Your registration is confirmed. Individual examination timings will be displayed here and emailed once registration closes and the schedule is published.",
  };
}

export async function findRegistrationByRollNumber(rollNumber: string): Promise<{
  registration: RegistrationWithCandidate;
  session: ExaminationSessionRecord;
} | null> {
  const normalizedRoll = rollNumber.trim().toUpperCase();
  const mode = await getActiveStorageMode();

  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    const { data: reg } = await supabase
      .from("registrations")
      .select("*, candidate:candidates(*)")
      .eq("roll_number", normalizedRoll)
      .maybeSingle();
    if (!reg) return null;
    const { data: session } = await supabase
      .from("examination_sessions")
      .select("*")
      .eq("id", reg.examination_session_id)
      .maybeSingle();
    if (!session) return null;
    return {
      registration: reg as RegistrationWithCandidate,
      session: session as ExaminationSessionRecord,
    };
  }

  const db = readLocalDb();
  const reg = db.registrations.find((r) => r.roll_number === normalizedRoll);
  if (!reg) return null;
  const candidate = db.candidates.find((c) => c.id === reg.candidate_id);
  const session = db.examination_sessions.find((s) => s.id === reg.examination_session_id);
  if (!candidate || !session) return null;
  return {
    registration: { ...reg, candidate },
    session,
  };
}

// ============================================================
// Admin Operations
// ============================================================

export async function getAdminOverview(options?: {
  sessionId?: string;
  search?: string;
  assessmentType?: string;
  status?: string;
}): Promise<{
  storageMode: StorageMode;
  settings: AdminSettingsRecord;
  sessions: PublicSessionSummary[];
  selectedSession: PublicSessionSummary | null;
  stats: {
    totalRegistered: number;
    remainingSeats: number;
    tcfCount: number;
    tefCount: number;
    allocatedCount: number;
    pendingNotifications: number;
    cancelledCount: number;
  };
  registrations: RegistrationWithCandidate[];
  notifications: NotificationLogRecord[];
}> {
  const mode = await getActiveStorageMode();
  const settings = await getAdminSettings();

  let rawSessions: ExaminationSessionRecord[] = [];
  let rawRegistrations: RegistrationWithCandidate[] = [];
  let rawNotifications: NotificationLogRecord[] = [];

  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    const { data: sessionsData } = await supabase
      .from("examination_sessions")
      .select("*")
      .order("examination_date", { ascending: true });
    rawSessions = (sessionsData ?? []) as ExaminationSessionRecord[];

    const { data: regsData } = await supabase
      .from("registrations")
      .select("*, candidate:candidates(*)")
      .order("registered_at", { ascending: true });
    rawRegistrations = (regsData ?? []) as RegistrationWithCandidate[];

    const { data: notifData } = await supabase
      .from("assessment_notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    rawNotifications = (notifData ?? []) as NotificationLogRecord[];
  } else {
    // Ensure upcoming Saturday session exists so dashboard always has an active view
    await getOrCreateUpcomingSessionSummary();
    const db = readLocalDb();
    rawSessions = [...db.examination_sessions].sort((a, b) =>
      a.examination_date.localeCompare(b.examination_date)
    );
    const candidateMap = new Map<string, CandidateRecord>(
      db.candidates.map((c) => [c.id, c])
    );
    rawRegistrations = db.registrations
      .map((r) => ({ ...r, candidate: candidateMap.get(r.candidate_id)! }))
      .filter((r) => Boolean(r.candidate))
      .sort((a, b) => a.registered_at.localeCompare(b.registered_at));
    rawNotifications = db.assessment_notifications.slice(0, 100);
  }

  const sessionSummaries = rawSessions.map((s) => {
    const confirmed = rawRegistrations.filter(
      (r) => r.examination_session_id === s.id && r.registration_status === "Confirmed"
    ).length;
    return toPublicSessionSummary(s, confirmed);
  });

  const todayIst = getTodayIstIso();
  const selectedSession =
    (options?.sessionId
      ? sessionSummaries.find((s) => s.id === options.sessionId)
      : undefined) ??
    sessionSummaries.find((s) => s.examinationDate >= todayIst) ??
    sessionSummaries[0] ??
    null;

  const sessionRegs = selectedSession
    ? rawRegistrations.filter((r) => r.examination_session_id === selectedSession.id)
    : [];
  const confirmedRegs = sessionRegs.filter((r) => r.registration_status === "Confirmed");

  const stats = {
    totalRegistered: confirmedRegs.length,
    remainingSeats: selectedSession ? selectedSession.remainingSeats : 0,
    tcfCount: confirmedRegs.filter((r) => r.assessment_type === "TCF").length,
    tefCount: confirmedRegs.filter((r) => r.assessment_type === "TEF").length,
    allocatedCount: confirmedRegs.filter(
      (r) => Boolean(r.allocated_start_time && r.allocated_end_time)
    ).length,
    pendingNotifications: confirmedRegs.filter(
      (r) =>
        r.notification_status === "Confirmation Pending" ||
        r.notification_status === "Allocation Pending" ||
        r.notification_status === "Failed"
    ).length,
    cancelledCount: sessionRegs.filter((r) => r.registration_status === "Cancelled").length,
  };

  let filtered = sessionRegs;
  if (options?.assessmentType === "TCF" || options?.assessmentType === "TEF") {
    filtered = filtered.filter((r) => r.assessment_type === options.assessmentType);
  }
  if (options?.status === "Confirmed" || options?.status === "Cancelled") {
    filtered = filtered.filter((r) => r.registration_status === options.status);
  }
  if (options?.search?.trim()) {
    const q = options.search.trim().toLowerCase();
    filtered = filtered.filter(
      (r) =>
        r.roll_number.toLowerCase().includes(q) ||
        r.candidate.full_name.toLowerCase().includes(q) ||
        r.candidate.email.toLowerCase().includes(q) ||
        r.candidate.mobile_number.toLowerCase().includes(q)
    );
  }

  const sessionNotifications = selectedSession
    ? rawNotifications.filter(
        (n) => !n.examination_session_id || n.examination_session_id === selectedSession.id
      )
    : rawNotifications;

  return {
    storageMode: mode,
    settings,
    sessions: sessionSummaries,
    selectedSession,
    stats,
    registrations: filtered,
    notifications: sessionNotifications,
  };
}

export async function createOrGetSaturdaySession(params: {
  examinationDate: string;
  maximumCapacity?: number;
  startTime?: string;
  endTime?: string;
}): Promise<PublicSessionSummary> {
  const examDate = params.examinationDate.trim();
  if (!parseIsoDateStrict(examDate)) {
    throw new AssessmentError("INVALID_DATE", "Date must be in YYYY-MM-DD format.", 400);
  }
  if (!isSaturdayDate(examDate)) {
    throw new AssessmentError("NOT_A_SATURDAY", "Only Saturday examination dates are permitted.", 400);
  }

  const settings = await getAdminSettings();
  const maxCapacity = params.maximumCapacity ?? settings.registration_capacity;
  const startTime = params.startTime ?? settings.examination_start_time;
  const endTime = params.endTime ?? settings.examination_end_time;

  if (!Number.isInteger(maxCapacity) || maxCapacity < 1 || maxCapacity > 100) {
    throw new AssessmentError("INVALID_CAPACITY", "Capacity must be between 1 and 100.", 400);
  }
  const sMin = timeStringToMinutes(startTime);
  const eMin = timeStringToMinutes(endTime);
  if (sMin === null || eMin === null || eMin <= sMin) {
    throw new AssessmentError("INVALID_WINDOW", "End time must be after start time.", 400);
  }

  const mode = await getActiveStorageMode();
  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    const { data: existing } = await supabase
      .from("examination_sessions")
      .select("*")
      .eq("examination_date", examDate)
      .maybeSingle();
    if (existing) {
      const { count } = await supabase
        .from("registrations")
        .select("id", { head: true, count: "exact" })
        .eq("examination_session_id", existing.id)
        .eq("registration_status", "Confirmed");
      return toPublicSessionSummary(existing as ExaminationSessionRecord, count ?? 0);
    }

    const { data: created, error } = await supabase
      .from("examination_sessions")
      .insert({
        examination_date: examDate,
        start_time: startTime,
        end_time: endTime,
        maximum_capacity: maxCapacity,
      })
      .select("*")
      .single();
    if (error) throw new AssessmentError("DB_ERROR", error.message, 500);
    return toPublicSessionSummary(created as ExaminationSessionRecord, 0);
  }

  return await withLocalLock(() => {
    const db = readLocalDb();
    const existing = db.examination_sessions.find((s) => s.examination_date === examDate);
    if (existing) {
      const count = db.registrations.filter(
        (r) => r.examination_session_id === existing.id && r.registration_status === "Confirmed"
      ).length;
      return toPublicSessionSummary(existing, count);
    }
    const nowIso = getNowIstTimestamp();
    const session: ExaminationSessionRecord = {
      id: crypto.randomUUID(),
      examination_date: examDate,
      start_time: startTime,
      end_time: endTime,
      maximum_capacity: maxCapacity,
      registration_status: "Open",
      allocation_status: "Pending",
      publication_status: "Unpublished",
      next_roll_sequence: 1,
      created_at: nowIso,
      updated_at: nowIso,
    };
    db.examination_sessions.push(session);
    writeLocalDb(db);
    return toPublicSessionSummary(session, 0);
  });
}

export async function generateScheduleForSession(
  sessionId: string,
  options?: { autoPublish?: boolean }
): Promise<{ allocatedCount: number; published: boolean }> {
  const mode = await getActiveStorageMode();
  const settings = await getAdminSettings();

  let session: ExaminationSessionRecord | null = null;
  let confirmedRegs: RegistrationWithCandidate[] = [];

  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    const { data: sData } = await supabase
      .from("examination_sessions")
      .select("*")
      .eq("id", sessionId)
      .maybeSingle();
    if (!sData) throw new AssessmentError("NOT_FOUND", "Examination session not found.", 404);
    session = sData as ExaminationSessionRecord;

    const { data: rData } = await supabase
      .from("registrations")
      .select("*, candidate:candidates(*)")
      .eq("examination_session_id", sessionId)
      .eq("registration_status", "Confirmed")
      .order("registered_at", { ascending: true });
    confirmedRegs = (rData ?? []) as RegistrationWithCandidate[];
  } else {
    const db = readLocalDb();
    session = db.examination_sessions.find((s) => s.id === sessionId) ?? null;
    if (!session) throw new AssessmentError("NOT_FOUND", "Examination session not found.", 404);
    const candMap = new Map(db.candidates.map((c) => [c.id, c]));
    confirmedRegs = db.registrations
      .filter((r) => r.examination_session_id === sessionId && r.registration_status === "Confirmed")
      .map((r) => ({ ...r, candidate: candMap.get(r.candidate_id)! }))
      .filter((r) => Boolean(r.candidate))
      .sort((a, b) => a.registered_at.localeCompare(b.registered_at));
  }

  if (confirmedRegs.length === 0) {
    throw new AssessmentError(
      "NO_CANDIDATES",
      "There are no confirmed candidates to allocate in this session.",
      400
    );
  }

  const allocations = generateTimeAllocations({
    registrationIds: confirmedRegs.map((r) => r.id),
    settings,
    sessionStartTime: session.start_time,
    sessionEndTime: session.end_time,
  });

  const nowIso = getNowIstTimestamp();
  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    for (const slot of allocations) {
      await supabase
        .from("registrations")
        .update({
          allocated_start_time: slot.startTime,
          allocated_end_time: slot.endTime,
          station_number: slot.stationNumber,
          notification_status: "Allocation Pending",
          updated_at: nowIso,
        })
        .eq("id", slot.registrationId);
    }
    await supabase
      .from("examination_sessions")
      .update({ allocation_status: "Generated", updated_at: nowIso })
      .eq("id", sessionId);
  } else {
    await withLocalLock(() => {
      const db = readLocalDb();
      const s = db.examination_sessions.find((item) => item.id === sessionId);
      if (s) {
        s.allocation_status = "Generated";
        s.updated_at = nowIso;
      }
      for (const slot of allocations) {
        const reg = db.registrations.find((r) => r.id === slot.registrationId);
        if (reg) {
          reg.allocated_start_time = slot.startTime;
          reg.allocated_end_time = slot.endTime;
          reg.station_number = slot.stationNumber;
          reg.notification_status = "Allocation Pending";
          reg.updated_at = nowIso;
        }
      }
      writeLocalDb(db);
    });
  }

  const alertEmail = buildAdminAlertEmail({
    notificationType: "admin_schedule_generated",
    subject: `Examination Schedule Generated (${session.examination_date})`,
    summary: `Allocated ${allocations.length} non-overlapping slot(s) for ${formatSessionDate(session.examination_date)} using ${settings.allocation_strategy} strategy.`,
    details: {
      "Examination Date": formatSessionDate(session.examination_date),
      "Allocated Candidates": String(allocations.length),
      "Duration / Buffer": `${settings.assessment_duration} min / ${settings.buffer_duration} min`,
      "Examiner Stations": String(settings.number_of_stations),
      "Publication Status": options?.autoPublish ? "Publishing automatically" : "Awaiting admin review",
    },
    sessionId,
  });
  const logged = await dispatchAndLogEmails([alertEmail]);
  await persistNotificationLogs(logged.map((l) => l.log));

  let published = false;
  if (options?.autoPublish) {
    await publishScheduleForSession(sessionId);
    published = true;
  }

  return { allocatedCount: allocations.length, published };
}

export async function publishScheduleForSession(
  sessionId: string
): Promise<{ notifiedCount: number }> {
  const mode = await getActiveStorageMode();
  const settings = await getAdminSettings();

  let session: ExaminationSessionRecord | null = null;
  let confirmedRegs: RegistrationWithCandidate[] = [];

  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    const { data: sData } = await supabase
      .from("examination_sessions")
      .select("*")
      .eq("id", sessionId)
      .maybeSingle();
    session = sData as ExaminationSessionRecord | null;
    if (!session) throw new AssessmentError("NOT_FOUND", "Examination session not found.", 404);

    const { data: rData } = await supabase
      .from("registrations")
      .select("*, candidate:candidates(*)")
      .eq("examination_session_id", sessionId)
      .eq("registration_status", "Confirmed")
      .order("allocated_start_time", { ascending: true });
    confirmedRegs = (rData ?? []) as RegistrationWithCandidate[];
  } else {
    const db = readLocalDb();
    session = db.examination_sessions.find((s) => s.id === sessionId) ?? null;
    if (!session) throw new AssessmentError("NOT_FOUND", "Examination session not found.", 404);
    const candMap = new Map(db.candidates.map((c) => [c.id, c]));
    confirmedRegs = db.registrations
      .filter((r) => r.examination_session_id === sessionId && r.registration_status === "Confirmed")
      .map((r) => ({ ...r, candidate: candMap.get(r.candidate_id)! }))
      .filter((r) => Boolean(r.candidate));
  }

  if (confirmedRegs.length === 0) {
    throw new AssessmentError("NO_CANDIDATES", "No confirmed candidates to publish.", 400);
  }
  const unallocated = confirmedRegs.filter(
    (r) => !r.allocated_start_time || !r.allocated_end_time
  );
  if (unallocated.length > 0) {
    throw new AssessmentError(
      "UNALLOCATED_CANDIDATES",
      `${unallocated.length} confirmed candidate(s) do not have a time slot yet. Generate the schedule first.`,
      400
    );
  }

  const nowIso = getNowIstTimestamp();
  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    await supabase
      .from("examination_sessions")
      .update({
        publication_status: "Published",
        registration_status:
          session.registration_status === "Open" ? "Closed" : session.registration_status,
        updated_at: nowIso,
      })
      .eq("id", sessionId);
  } else {
    await withLocalLock(() => {
      const db = readLocalDb();
      const s = db.examination_sessions.find((item) => item.id === sessionId);
      if (s) {
        s.publication_status = "Published";
        if (s.registration_status === "Open") {
          s.registration_status = "Closed";
        }
        s.updated_at = nowIso;
        writeLocalDb(db);
      }
    });
  }

  const emailMessages = confirmedRegs.map((reg) =>
    buildTimeAllocationEmail({
      to: reg.candidate.email,
      candidateName: reg.candidate.full_name,
      rollNumber: reg.roll_number,
      assessmentType: reg.assessment_type,
      examinationDate: session!.examination_date,
      allocatedStartTime: reg.allocated_start_time!,
      allocatedEndTime: reg.allocated_end_time!,
      stationNumber: reg.station_number,
      settings,
      registrationId: reg.id,
      sessionId,
    })
  );

  const dispatched = await dispatchAndLogEmails(emailMessages);
  await persistNotificationLogs(dispatched.map((d) => d.log));

  for (const item of dispatched) {
    if (item.message.registrationId) {
      await updateRegistrationNotificationStatus(
        item.message.registrationId,
        item.log.delivery_status === "failed" ? "Failed" : "Allocation Sent"
      );
    }
  }

  return { notifiedCount: dispatched.length };
}

export async function updateSessionAction(
  sessionId: string,
  action:
    | "close"
    | "reopen"
    | "cancel"
    | "generate_schedule"
    | "publish_schedule"
    | "unpublish_schedule"
): Promise<Record<string, unknown>> {
  if (action === "generate_schedule") {
    const res = await generateScheduleForSession(sessionId, { autoPublish: false });
    return { action, ...res };
  }
  if (action === "publish_schedule") {
    const res = await publishScheduleForSession(sessionId);
    return { action, ...res };
  }

  const mode = await getActiveStorageMode();
  const nowIso = getNowIstTimestamp();

  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    const { data: session } = await supabase
      .from("examination_sessions")
      .select("*")
      .eq("id", sessionId)
      .maybeSingle();
    if (!session) throw new AssessmentError("NOT_FOUND", "Examination session not found.", 404);

    if (action === "reopen") {
      const { count } = await supabase
        .from("registrations")
        .select("id", { head: true, count: "exact" })
        .eq("examination_session_id", sessionId)
        .eq("registration_status", "Confirmed");
      if ((count ?? 0) >= (session.maximum_capacity as number)) {
        throw new AssessmentError(
          "SESSION_AT_CAPACITY",
          "Cannot reopen a session that is already at maximum capacity. Cancel a registration first.",
          409
        );
      }
    }

    const patch =
      action === "close"
        ? { registration_status: "Closed" }
        : action === "reopen"
          ? { registration_status: "Open" }
          : action === "cancel"
            ? { registration_status: "Cancelled" }
            : { publication_status: "Unpublished" };

    await supabase
      .from("examination_sessions")
      .update({ ...patch, updated_at: nowIso })
      .eq("id", sessionId);
    return { action, ...patch };
  }

  return await withLocalLock(() => {
    const db = readLocalDb();
    const session = db.examination_sessions.find((s) => s.id === sessionId);
    if (!session) throw new AssessmentError("NOT_FOUND", "Examination session not found.", 404);

    if (action === "reopen") {
      const confirmed = db.registrations.filter(
        (r) => r.examination_session_id === sessionId && r.registration_status === "Confirmed"
      ).length;
      if (confirmed >= session.maximum_capacity) {
        throw new AssessmentError(
          "SESSION_AT_CAPACITY",
          "Cannot reopen a session that is already at maximum capacity. Cancel a registration first.",
          409
        );
      }
      session.registration_status = "Open";
    } else if (action === "close") {
      session.registration_status = "Closed";
    } else if (action === "cancel") {
      session.registration_status = "Cancelled";
    } else if (action === "unpublish_schedule") {
      session.publication_status = "Unpublished";
    }
    session.updated_at = nowIso;
    writeLocalDb(db);
    return {
      action,
      registration_status: session.registration_status,
      publication_status: session.publication_status,
    };
  });
}

export async function updateRegistrationAdmin(
  registrationId: string,
  payload: {
    fullName?: string;
    mobileNumber?: string;
    email?: string;
    assessmentType?: AssessmentType;
    action?: "cancel" | "restore";
    reopenSession?: boolean;
    allocatedStartTime?: string | null;
    allocatedEndTime?: string | null;
    stationNumber?: number | null;
  }
): Promise<{ updated: boolean; sessionStatus?: SessionRegistrationStatus }> {
  const mode = await getActiveStorageMode();
  const nowIso = getNowIstTimestamp();

  let cancelledAlert: EmailMessage | null = null;
  let resultingSessionStatus: SessionRegistrationStatus | undefined;

  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    const { data: regData } = await supabase
      .from("registrations")
      .select("*, candidate:candidates(*)")
      .eq("id", registrationId)
      .maybeSingle();
    if (!regData) throw new AssessmentError("NOT_FOUND", "Registration not found.", 404);
    const reg = regData as RegistrationWithCandidate;

    const { data: sData } = await supabase
      .from("examination_sessions")
      .select("*")
      .eq("id", reg.examination_session_id)
      .single();
    const session = sData as ExaminationSessionRecord;

    if (payload.fullName || payload.mobileNumber || payload.email) {
      const candidatePatch: Record<string, string> = { updated_at: nowIso };
      if (payload.fullName) candidatePatch.full_name = payload.fullName.trim();
      if (payload.mobileNumber) candidatePatch.mobile_number = normalizeMobile(payload.mobileNumber);
      if (payload.email) candidatePatch.email = normalizeEmail(payload.email);
      const { error: candErr } = await supabase
        .from("candidates")
        .update(candidatePatch)
        .eq("id", reg.candidate_id);
      if (candErr) {
        throw new AssessmentError("CANDIDATE_UPDATE_FAILED", candErr.message, 409);
      }
    }

    const regPatch: Record<string, unknown> = { updated_at: nowIso };
    if (payload.assessmentType === "TCF" || payload.assessmentType === "TEF") {
      regPatch.assessment_type = payload.assessmentType;
    }

    if (payload.action === "cancel") {
      regPatch.registration_status = "Cancelled";
      regPatch.cancelled_at = nowIso;
      regPatch.allocated_start_time = null;
      regPatch.allocated_end_time = null;
      regPatch.station_number = null;

      await supabase.from("registrations").update(regPatch).eq("id", registrationId);

      if (payload.reopenSession) {
        await supabase
          .from("examination_sessions")
          .update({ registration_status: "Open", updated_at: nowIso })
          .eq("id", session.id);
        resultingSessionStatus = "Open";
      } else {
        resultingSessionStatus = session.registration_status;
      }

      cancelledAlert = buildAdminAlertEmail({
        notificationType: "admin_cancellation",
        subject: `Registration Cancelled: ${reg.roll_number}`,
        summary: `${reg.candidate.full_name}'s registration for ${formatSessionDate(session.examination_date)} was cancelled.`,
        details: {
          "Roll Number": reg.roll_number,
          Candidate: reg.candidate.full_name,
          "Seat Status": payload.reopenSession ? "Reopened for registration" : session.registration_status,
        },
        registrationId: reg.id,
        sessionId: session.id,
      });
    } else if (payload.action === "restore") {
      const { count } = await supabase
        .from("registrations")
        .select("id", { head: true, count: "exact" })
        .eq("examination_session_id", session.id)
        .eq("registration_status", "Confirmed");
      if ((count ?? 0) >= session.maximum_capacity) {
        throw new AssessmentError(
          "SESSION_FULL",
          "Cannot restore registration because the session is already at capacity.",
          409
        );
      }
      regPatch.registration_status = "Confirmed";
      regPatch.cancelled_at = null;
      await supabase.from("registrations").update(regPatch).eq("id", registrationId);
      const nextCount = (count ?? 0) + 1;
      if (nextCount >= session.maximum_capacity) {
        await supabase
          .from("examination_sessions")
          .update({ registration_status: "Full", updated_at: nowIso })
          .eq("id", session.id);
        resultingSessionStatus = "Full";
      }
    } else if (payload.allocatedStartTime && payload.allocatedEndTime) {
      const { data: otherData } = await supabase
        .from("registrations")
        .select("id, allocated_start_time, allocated_end_time, station_number")
        .eq("examination_session_id", session.id)
        .eq("registration_status", "Confirmed");
      const others = (otherData ?? [])
        .filter((o) => o.id !== registrationId && o.allocated_start_time && o.allocated_end_time)
        .map((o) => ({
          registrationId: o.id as string,
          startTime: o.allocated_start_time as string,
          endTime: o.allocated_end_time as string,
          stationNumber: (o.station_number as number) || 1,
        }));
      const stationNumber = Number(payload.stationNumber || 1);
      validateManualSlot({
        registrationId,
        startTime: payload.allocatedStartTime,
        endTime: payload.allocatedEndTime,
        stationNumber,
        sessionStartTime: session.start_time,
        sessionEndTime: session.end_time,
        others,
      });
      regPatch.allocated_start_time = payload.allocatedStartTime;
      regPatch.allocated_end_time = payload.allocatedEndTime;
      regPatch.station_number = stationNumber;
      await supabase.from("registrations").update(regPatch).eq("id", registrationId);
      await supabase
        .from("examination_sessions")
        .update({ allocation_status: "Generated", updated_at: nowIso })
        .eq("id", session.id);
    } else if (Object.keys(regPatch).length > 1) {
      await supabase.from("registrations").update(regPatch).eq("id", registrationId);
    }
  } else {
    await withLocalLock(() => {
      const db = readLocalDb();
      const reg = db.registrations.find((r) => r.id === registrationId);
      if (!reg) throw new AssessmentError("NOT_FOUND", "Registration not found.", 404);
      const candidate = db.candidates.find((c) => c.id === reg.candidate_id);
      const session = db.examination_sessions.find((s) => s.id === reg.examination_session_id);
      if (!candidate || !session) throw new AssessmentError("NOT_FOUND", "Linked record missing.", 404);

      if (payload.email) {
        const normalized = normalizeEmail(payload.email);
        const collision = db.candidates.find(
          (c) => c.id !== candidate.id && c.email.toLowerCase() === normalized
        );
        if (collision) {
          throw new AssessmentError(
            "DUPLICATE_EMAIL",
            "Another candidate already uses that email address.",
            409
          );
        }
        candidate.email = normalized;
      }
      if (payload.fullName) candidate.full_name = payload.fullName.trim();
      if (payload.mobileNumber) candidate.mobile_number = normalizeMobile(payload.mobileNumber);
      candidate.updated_at = nowIso;

      if (payload.assessmentType === "TCF" || payload.assessmentType === "TEF") {
        reg.assessment_type = payload.assessmentType;
      }

      if (payload.action === "cancel") {
        reg.registration_status = "Cancelled";
        reg.cancelled_at = nowIso;
        reg.allocated_start_time = null;
        reg.allocated_end_time = null;
        reg.station_number = null;

        if (payload.reopenSession) {
          session.registration_status = "Open";
          session.updated_at = nowIso;
        }
        resultingSessionStatus = session.registration_status;

        cancelledAlert = buildAdminAlertEmail({
          notificationType: "admin_cancellation",
          subject: `Registration Cancelled: ${reg.roll_number}`,
          summary: `${candidate.full_name}'s registration for ${formatSessionDate(session.examination_date)} was cancelled.`,
          details: {
            "Roll Number": reg.roll_number,
            Candidate: candidate.full_name,
            "Seat Status": payload.reopenSession ? "Reopened for registration" : session.registration_status,
          },
          registrationId: reg.id,
          sessionId: session.id,
        });
      } else if (payload.action === "restore") {
        const confirmed = db.registrations.filter(
          (r) => r.examination_session_id === session.id && r.registration_status === "Confirmed"
        ).length;
        if (confirmed >= session.maximum_capacity) {
          throw new AssessmentError(
            "SESSION_FULL",
            "Cannot restore registration because the session is already at capacity.",
            409
          );
        }
        reg.registration_status = "Confirmed";
        reg.cancelled_at = null;
        if (confirmed + 1 >= session.maximum_capacity) {
          session.registration_status = "Full";
          session.updated_at = nowIso;
        }
        resultingSessionStatus = session.registration_status;
      } else if (payload.allocatedStartTime && payload.allocatedEndTime) {
        const others = db.registrations
          .filter(
            (r) =>
              r.examination_session_id === session.id &&
              r.id !== registrationId &&
              r.registration_status === "Confirmed" &&
              r.allocated_start_time &&
              r.allocated_end_time
          )
          .map((r) => ({
            registrationId: r.id,
            startTime: r.allocated_start_time!,
            endTime: r.allocated_end_time!,
            stationNumber: r.station_number ?? 1,
          }));
        const stationNumber = Number(payload.stationNumber || 1);
        validateManualSlot({
          registrationId,
          startTime: payload.allocatedStartTime,
          endTime: payload.allocatedEndTime,
          stationNumber,
          sessionStartTime: session.start_time,
          sessionEndTime: session.end_time,
          others,
        });
        reg.allocated_start_time = payload.allocatedStartTime;
        reg.allocated_end_time = payload.allocatedEndTime;
        reg.station_number = stationNumber;
        session.allocation_status = "Generated";
        session.updated_at = nowIso;
      }

      reg.updated_at = nowIso;
      writeLocalDb(db);
    });
  }

  if (cancelledAlert) {
    const dispatched = await dispatchAndLogEmails([cancelledAlert]);
    await persistNotificationLogs(dispatched.map((d) => d.log));
  }

  return { updated: true, sessionStatus: resultingSessionStatus };
}

export async function resendNotificationForRegistration(
  registrationId: string,
  kind: "confirmation" | "allocation"
): Promise<{ deliveryStatus: "sent" | "logged" | "failed"; provider: string }> {
  const mode = await getActiveStorageMode();
  const settings = await getAdminSettings();
  let reg: RegistrationWithCandidate | null = null;
  let session: ExaminationSessionRecord | null = null;

  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    const { data: rData } = await supabase
      .from("registrations")
      .select("*, candidate:candidates(*)")
      .eq("id", registrationId)
      .maybeSingle();
    if (!rData) throw new AssessmentError("NOT_FOUND", "Registration not found.", 404);
    reg = rData as RegistrationWithCandidate;
    const { data: sData } = await supabase
      .from("examination_sessions")
      .select("*")
      .eq("id", reg.examination_session_id)
      .single();
    session = sData as ExaminationSessionRecord;
  } else {
    const db = readLocalDb();
    const r = db.registrations.find((item) => item.id === registrationId);
    if (!r) throw new AssessmentError("NOT_FOUND", "Registration not found.", 404);
    const c = db.candidates.find((item) => item.id === r.candidate_id);
    const s = db.examination_sessions.find((item) => item.id === r.examination_session_id);
    if (!c || !s) throw new AssessmentError("NOT_FOUND", "Linked record missing.", 404);
    reg = { ...r, candidate: c };
    session = s;
  }

  let message: EmailMessage;
  if (kind === "allocation") {
    if (!reg.allocated_start_time || !reg.allocated_end_time) {
      throw new AssessmentError(
        "NO_SLOT",
        "Cannot send time allocation email before a slot is assigned.",
        400
      );
    }
    message = buildTimeAllocationEmail({
      to: reg.candidate.email,
      candidateName: reg.candidate.full_name,
      rollNumber: reg.roll_number,
      assessmentType: reg.assessment_type,
      examinationDate: session.examination_date,
      allocatedStartTime: reg.allocated_start_time,
      allocatedEndTime: reg.allocated_end_time,
      stationNumber: reg.station_number,
      settings,
      registrationId: reg.id,
      sessionId: session.id,
    });
  } else {
    message = buildRegistrationConfirmationEmail({
      to: reg.candidate.email,
      candidateName: reg.candidate.full_name,
      rollNumber: reg.roll_number,
      assessmentType: reg.assessment_type,
      examinationDate: session.examination_date,
      startTime: session.start_time,
      endTime: session.end_time,
      registrationId: reg.id,
      sessionId: session.id,
    });
  }

  const [dispatched] = await dispatchAndLogEmails([message]);
  await persistNotificationLogs([dispatched.log]);

  const nextStatus: NotificationStatus =
    dispatched.log.delivery_status === "failed"
      ? "Failed"
      : kind === "allocation"
        ? "Allocation Sent"
        : "Confirmation Sent";
  await updateRegistrationNotificationStatus(reg.id, nextStatus);

  return {
    deliveryStatus: dispatched.log.delivery_status,
    provider: dispatched.log.provider,
  };
}

export async function updateAdminSettings(
  patch: Partial<Omit<AdminSettingsRecord, "id" | "updated_at">>
): Promise<AdminSettingsRecord> {
  const current = await getAdminSettings();
  const next: AdminSettingsRecord = {
    ...current,
    assessment_duration: Number(patch.assessment_duration ?? current.assessment_duration),
    buffer_duration: Number(patch.buffer_duration ?? current.buffer_duration),
    number_of_stations: Number(patch.number_of_stations ?? current.number_of_stations),
    registration_capacity: Number(patch.registration_capacity ?? current.registration_capacity),
    examination_start_time: (patch.examination_start_time ?? current.examination_start_time).trim(),
    examination_end_time: (patch.examination_end_time ?? current.examination_end_time).trim(),
    allocation_strategy:
      patch.allocation_strategy === "parallel" ? "parallel" : patch.allocation_strategy === "sequential" ? "sequential" : current.allocation_strategy,
    automatic_allocation:
      typeof patch.automatic_allocation === "boolean"
        ? patch.automatic_allocation
        : current.automatic_allocation,
    automatic_publication:
      typeof patch.automatic_publication === "boolean"
        ? patch.automatic_publication
        : current.automatic_publication,
    venue: typeof patch.venue === "string" && patch.venue.trim() ? patch.venue.trim() : current.venue,
    contact_email:
      typeof patch.contact_email === "string" && patch.contact_email.trim()
        ? patch.contact_email.trim()
        : current.contact_email,
    contact_phone:
      typeof patch.contact_phone === "string" && patch.contact_phone.trim()
        ? patch.contact_phone.trim()
        : current.contact_phone,
    updated_at: getNowIstTimestamp(),
  };

  if (next.assessment_duration < 5 || next.assessment_duration > 180) {
    throw new AssessmentError("INVALID_DURATION", "Assessment duration must be 5–180 minutes.", 400);
  }
  if (next.buffer_duration < 0 || next.buffer_duration > 60) {
    throw new AssessmentError("INVALID_BUFFER", "Buffer duration must be 0–60 minutes.", 400);
  }
  if (next.number_of_stations < 1 || next.number_of_stations > 20) {
    throw new AssessmentError("INVALID_STATIONS", "Number of stations must be 1–20.", 400);
  }
  if (next.registration_capacity < 1 || next.registration_capacity > 100) {
    throw new AssessmentError("INVALID_CAPACITY", "Registration capacity must be 1–100.", 400);
  }
  const sMin = timeStringToMinutes(next.examination_start_time);
  const eMin = timeStringToMinutes(next.examination_end_time);
  if (sMin === null || eMin === null || eMin <= sMin) {
    throw new AssessmentError("INVALID_WINDOW", "Examination end time must be after start time.", 400);
  }

  const mode = await getActiveStorageMode();
  if (mode === "supabase") {
    const supabase = getServerSupabaseClient()!;
    const { data, error } = await supabase
      .from("admin_settings")
      .upsert(next, { onConflict: "id" })
      .select("*")
      .single();
    if (error) throw new AssessmentError("DB_ERROR", error.message, 500);
    return data as AdminSettingsRecord;
  }

  return await withLocalLock(() => {
    const db = readLocalDb();
    db.admin_settings = next;
    writeLocalDb(db);
    return next;
  });
}

export function sanitizeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
