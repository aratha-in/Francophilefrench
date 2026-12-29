"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  COUNTRY_CODES,
  PublicConfirmationDTO,
  PublicSessionSummary,
} from "@/lib/assessment-types";

interface AssessmentRegistrationCardProps {
  compact?: boolean;
}

export default function AssessmentRegistrationCard({
  compact = false,
}: AssessmentRegistrationCardProps) {
  const [session, setSession] = useState<PublicSessionSummary | null>(null);
  const [upcomingSessions, setUpcomingSessions] = useState<PublicSessionSummary[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [loadingSession, setLoadingSession] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [countryCode, setCountryCode] = useState("+91");
  const [mobileDigits, setMobileDigits] = useState("");
  const [email, setEmail] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<PublicConfirmationDTO | null>(null);

  const loadSession = useCallback(async (date?: string) => {
    try {
      setSessionError(null);
      const query = date ? `?date=${encodeURIComponent(date)}` : "";
      const res = await fetch(`/api/assessments/next-session${query}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Unable to load session details.");
      }
      setSession(data.session);
      setUpcomingSessions(data.upcomingSessions ?? []);
      setSelectedDate(data.session?.examinationDate ?? "");
    } catch (err) {
      setSessionError(
        err instanceof Error ? err.message : "Unable to load upcoming assessment."
      );
    } finally {
      setLoadingSession(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/assessments/next-session", {
          cache: "no-store",
        });
        const data = await res.json();
        if (!active) return;
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "Unable to load session details.");
        }
        setSession(data.session);
        setUpcomingSessions(data.upcomingSessions ?? []);
        setSelectedDate(data.session?.examinationDate ?? "");
      } catch (err) {
        if (!active) return;
        setSessionError(
          err instanceof Error ? err.message : "Unable to load upcoming assessment."
        );
      } finally {
        if (active) setLoadingSession(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const isRegistrationOpen =
    session?.registrationStatus === "Open" && (session?.remainingSeats ?? 0) > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim() || fullName.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }
    const digitsOnly = mobileDigits.replace(/\D/g, "");
    if (digitsOnly.length < 7 || digitsOnly.length > 14) {
      setError("Please enter a valid mobile number.");
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setError("Please enter a valid email address.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/assessments/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          mobileNumber: `${countryCode}${digitsOnly}`,
          email: email.trim(),
          assessmentType: "TCF",
          examinationDate: selectedDate || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Registration failed. Please check your details.");
        // Refresh session seats in case it just became full
        await loadSession(selectedDate || undefined);
        return;
      }

      setConfirmation(data.confirmation as PublicConfirmationDTO);
      setFullName("");
      setMobileDigits("");
      setEmail("");
      await loadSession(selectedDate || undefined);
    } catch {
      setError("Network error while submitting registration. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterAnother = () => {
    setConfirmation(null);
    setError(null);
  };

  const statusBadgeClass =
    session?.registrationStatus === "Open"
      ? "assessment-pill assessment-pill-open"
      : session?.registrationStatus === "Full"
        ? "assessment-pill assessment-pill-full"
        : "assessment-pill assessment-pill-closed";

  return (
    <div
      className={`glass-card assessment-card ${compact ? "assessment-card-compact" : ""}`}
    >
      {/* French Tricolour Top Accent */}
      <div className="tricolour-bar" aria-hidden="true">
        <div style={{ flex: 1, backgroundColor: "#002395" }} />
        <div style={{ flex: 1, backgroundColor: "#FFFFFF" }} />
        <div style={{ flex: 1, backgroundColor: "#ED2939" }} />
      </div>

      <div className="assessment-card-header">
        <div>
          <h3 className="assessment-card-title">
            {confirmation ? "Registration Confirmed" : "Free TCF / TEF Test Registration"}
          </h3>
        </div>
        {session && (
          <span className={statusBadgeClass}>{session.registrationStatus}</span>
        )}
      </div>

      {/* Session summary bar */}
      {loadingSession ? (
        <div className="assessment-session-box" style={{ opacity: 0.7 }}>
          Loading next available Saturday...
        </div>
      ) : sessionError ? (
        <div className="assessment-alert assessment-alert-error">{sessionError}</div>
      ) : session ? (
        <div className="assessment-session-box">
          <div className="assessment-session-row">
            <div>
              <div className="assessment-meta-label">Upcoming Saturday</div>
              <div className="assessment-meta-value">{session.formattedDate}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="assessment-meta-label">Remaining Seats</div>
              <div className="assessment-meta-value" style={{ color: session.remainingSeats > 0 ? "var(--primary)" : "var(--error)" }}>
                {session.remainingSeats} / {session.maximumCapacity}
              </div>
            </div>
          </div>
          <div className="assessment-session-sub">
            <span>Window: {session.windowLabel}</span>
            <span>Time slot shared after registration closes</span>
          </div>
          {upcomingSessions.length > 1 && !confirmation && (
            <div style={{ marginTop: "10px" }}>
              <label
                htmlFor={compact ? "hero-session-date" : "page-session-date"}
                className="assessment-meta-label"
                style={{ display: "block", marginBottom: "4px" }}
              >
                Select Saturday Session
              </label>
              <select
                id={compact ? "hero-session-date" : "page-session-date"}
                className="assessment-input"
                value={selectedDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setSelectedDate(nextDate);
                  loadSession(nextDate);
                }}
              >
                {upcomingSessions.map((s) => (
                  <option key={s.id} value={s.examinationDate}>
                    {s.formattedDate} ({s.registrationStatus} · {s.remainingSeats} left)
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      ) : null}

      {/* Confirmation View (NEVER reveals individual time slot) */}
      {confirmation ? (
        <div className="assessment-confirmation" role="status" aria-live="polite">
          <div className="assessment-roll-box">
            <div className="assessment-meta-label">Examination Roll Number</div>
            <div className="assessment-roll-number">{confirmation.rollNumber}</div>
          </div>

          <dl className="assessment-dl">
            <div>
              <dt>Candidate Name</dt>
              <dd>{confirmation.candidateName}</dd>
            </div>
            <div>
              <dt>Assessment Type</dt>
              <dd>{confirmation.assessmentType}</dd>
            </div>
            <div>
              <dt>Examination Date</dt>
              <dd>{confirmation.formattedDate}</dd>
            </div>
            <div>
              <dt>Examination Window</dt>
              <dd>{confirmation.windowLabel}</dd>
            </div>
          </dl>

          <p className="assessment-notice">
            {confirmation.message}
          </p>

          <div className="assessment-actions-row">
            <Link href="/certificates#lookup" className="btn btn-primary" style={{ flex: 1 }}>
              Check Status
            </Link>
            <button
              type="button"
              className="btn btn-outline"
              style={{ flex: 1 }}
              onClick={handleRegisterAnother}
            >
              Register Another
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="assessment-form" noValidate>
          {error && (
            <div className="assessment-alert assessment-alert-error" role="alert">
              {error}
            </div>
          )}

          {!loadingSession && session && !isRegistrationOpen && (
            <div className="assessment-alert assessment-alert-info">
              Registration for {session.formattedDate} is currently{" "}
              <strong>{session.registrationStatus.toLowerCase()}</strong>.
              {upcomingSessions.some(
                (s) => s.registrationStatus === "Open" && s.remainingSeats > 0
              )
                ? " Select another open Saturday above."
                : " Please check back for the next Saturday session or contact admissions."}
            </div>
          )}

          <div className="assessment-field">
            <label
              htmlFor={compact ? "hero-full-name" : "page-full-name"}
              className="assessment-label"
            >
              Full Name
            </label>
            <input
              id={compact ? "hero-full-name" : "page-full-name"}
              type="text"
              className="assessment-input"
              placeholder="e.g. Aarav Sharma"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              autoComplete="name"
              disabled={submitting || !isRegistrationOpen}
              required
            />
          </div>

          <div className="assessment-field">
            <label
              htmlFor={compact ? "hero-mobile" : "page-mobile"}
              className="assessment-label"
            >
              Mobile Number
            </label>
            <div className="assessment-phone-row">
              <select
                aria-label="Country code"
                className="assessment-input assessment-country-select"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                disabled={submitting || !isRegistrationOpen}
              >
                {COUNTRY_CODES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input
                id={compact ? "hero-mobile" : "page-mobile"}
                type="tel"
                className="assessment-input"
                placeholder="9000266171"
                value={mobileDigits}
                onChange={(e) => setMobileDigits(e.target.value)}
                autoComplete="tel-national"
                disabled={submitting || !isRegistrationOpen}
                required
              />
            </div>
          </div>

          <div className="assessment-field">
            <label
              htmlFor={compact ? "hero-email" : "page-email"}
              className="assessment-label"
            >
              Email Address
            </label>
            <input
              id={compact ? "hero-email" : "page-email"}
              type="email"
              className="assessment-input"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              disabled={submitting || !isRegistrationOpen}
              required
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: "100%", padding: "12px 18px" }}
            disabled={submitting || loadingSession || !isRegistrationOpen}
          >
            {submitting
              ? "Registering..."
              : isRegistrationOpen
                ? "Register for Assessment"
                : "Registration Closed"}
          </button>

          <div className="assessment-footer-links">
            <Link href="/certificates#lookup">Check Roll Number / Hall Ticket</Link>
          </div>
        </form>
      )}
    </div>
  );
}
