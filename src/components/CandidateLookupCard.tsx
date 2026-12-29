"use client";

import React, { useState } from "react";
import { CandidateLookupDTO } from "@/lib/assessment-types";

export default function CandidateLookupCard() {
  const [rollNumber, setRollNumber] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CandidateLookupDTO | null>(null);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);

    if (!rollNumber.trim() || !email.trim()) {
      setError("Please enter both your roll number and registered email address.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/assessments/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rollNumber: rollNumber.trim(),
          email: email.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "No matching registration found.");
        return;
      }
      setResult(data.registration as CandidateLookupDTO);
    } catch {
      setError("Network error while checking status. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const hallTicketUrl = result?.hallTicketAvailable
    ? `/api/assessments/hall-ticket/${encodeURIComponent(
        result.rollNumber
      )}?email=${encodeURIComponent(email.trim().toLowerCase())}`
    : null;

  return (
    <div id="lookup" className="glass-card assessment-card">
      <div className="tricolour-bar" aria-hidden="true">
        <div style={{ flex: 1, backgroundColor: "#002395" }} />
        <div style={{ flex: 1, backgroundColor: "#FFFFFF" }} />
        <div style={{ flex: 1, backgroundColor: "#ED2939" }} />
      </div>

      <span className="badge badge-gold" style={{ marginBottom: "10px" }}>
        Candidate Portal
      </span>
      <h3 className="assessment-card-title" style={{ marginBottom: "8px" }}>
        Check Status &amp; Hall Ticket
      </h3>
      <p style={{ fontSize: "0.9rem", color: "var(--text-muted)", marginBottom: "20px" }}>
        Enter your roll number and registered email. Individual examination timings and your
        downloadable PDF Hall Ticket appear here once the administrator publishes the schedule.
      </p>

      <form onSubmit={handleLookup} className="assessment-form">
        {error && (
          <div className="assessment-alert assessment-alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="assessment-field">
          <label htmlFor="lookup-roll" className="assessment-label">
            Roll Number
          </label>
          <input
            id="lookup-roll"
            type="text"
            className="assessment-input"
            placeholder="e.g. TCF-270102-001"
            value={rollNumber}
            onChange={(e) => setRollNumber(e.target.value.toUpperCase())}
            required
          />
        </div>

        <div className="assessment-field">
          <label htmlFor="lookup-email" className="assessment-label">
            Registered Email Address
          </label>
          <input
            id="lookup-email"
            type="email"
            className="assessment-input"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <button
          type="submit"
          className="btn btn-outline"
          style={{ width: "100%" }}
          disabled={loading}
        >
          {loading ? "Checking..." : "View My Registration"}
        </button>
      </form>

      {result && (
        <div className="assessment-confirmation" style={{ marginTop: "20px" }}>
          <div className="assessment-roll-box">
            <div className="assessment-meta-label">Roll Number</div>
            <div className="assessment-roll-number">{result.rollNumber}</div>
          </div>

          <dl className="assessment-dl">
            <div>
              <dt>Candidate</dt>
              <dd>{result.candidateName}</dd>
            </div>
            <div>
              <dt>Exam Type</dt>
              <dd>{result.assessmentType}</dd>
            </div>
            <div>
              <dt>Exam Date</dt>
              <dd>{result.formattedDate}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{result.registrationStatus}</dd>
            </div>
            <div>
              <dt>Exam Window</dt>
              <dd>{result.windowLabel}</dd>
            </div>
            <div>
              <dt>Allocated Time</dt>
              <dd style={{ color: result.timeSlot ? "var(--primary)" : "var(--text-muted)", fontWeight: 700 }}>
                {result.timeSlot
                  ? `${result.timeSlot.label}${
                      result.timeSlot.stationNumber
                        ? ` (Station ${result.timeSlot.stationNumber})`
                        : ""
                    }`
                  : "Hidden until schedule is published"}
              </dd>
            </div>
          </dl>

          <p className="assessment-notice">{result.message}</p>

          {hallTicketUrl && (
            <a
              href={hallTicketUrl}
              className="btn btn-primary"
              style={{ width: "100%", textAlign: "center" }}
            >
              Download PDF Hall Ticket
            </a>
          )}
        </div>
      )}
    </div>
  );
}
