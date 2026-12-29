"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";

export default function CertificateVerifyCard() {
  const router = useRouter();
  const [certificateNumber, setCertificateNumber] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const query = certificateNumber.trim();
    if (!query) {
      setError("Please enter a certificate number or ID.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/certificates/${encodeURIComponent(query)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || `No certificate found for "${query}".`);
        setLoading(false);
        return;
      }
      const target = encodeURIComponent(data.certificateNumber || query);
      router.push(`/certificates/${target}`);
    } catch {
      setError("Network error while verifying certificate. Please try again.");
      setLoading(false);
    }
  };

  return (
    <div id="verify-certificate" className="glass-card assessment-card">
      <div className="tricolour-bar" aria-hidden="true">
        <div style={{ flex: 1, backgroundColor: "#002395" }} />
        <div style={{ flex: 1, backgroundColor: "#FFFFFF" }} />
        <div style={{ flex: 1, backgroundColor: "#ED2939" }} />
      </div>

      <span className="badge badge-primary" style={{ marginBottom: "10px" }}>
        Credential Verification
      </span>
      <h3 className="assessment-card-title" style={{ marginBottom: "8px" }}>
        Certificate Verification
      </h3>
      <p style={{ fontSize: "0.9rem", color: "var(--text-muted)", marginBottom: "20px" }}>
        Enter a certificate number to open its official, shareable Francophile French
        verification page with a unique URL.
      </p>

      <form onSubmit={handleVerify} className="assessment-form">
        {error && (
          <div className="assessment-alert assessment-alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="assessment-field">
          <label htmlFor="verify-cert-number" className="assessment-label">
            Certificate Number
          </label>
          <input
            id="verify-cert-number"
            type="text"
            className="assessment-input"
            placeholder="e.g. IFS-2026-1001"
            value={certificateNumber}
            onChange={(e) => setCertificateNumber(e.target.value.toUpperCase())}
            required
          />
        </div>

        <button
          type="submit"
          className="btn btn-primary"
          style={{ width: "100%" }}
          disabled={loading}
        >
          {loading ? "Opening Certificate..." : "Verify & Open Certificate"}
        </button>
      </form>
    </div>
  );
}
