import React from "react";
import type { Metadata } from "next";
import CandidateLookupCard from "@/components/CandidateLookupCard";
import CertificateVerifyCard from "@/components/CertificateVerifyCard";

export const metadata: Metadata = {
  title: "Certificates & Verification | Francophile French",
  description:
    "Verify a Francophile French certificate or check your Saturday TCF/TEF assessment status and download your Hall Ticket after schedule publication.",
  alternates: {
    canonical: "https://www.francophilefrench.com/certificates",
  },
};

export default function CertificatesPage() {
  return (
    <div>
      <section className="page-header">
        <div className="container">
          <span className="badge badge-primary" style={{ marginBottom: "12px" }}>
            Certificates &amp; Verification
          </span>
          <h1 className="page-title">Certificates</h1>
          <p className="subtitle" style={{ margin: "0 auto" }}>
            Verify the authenticity of a Francophile French certificate, or check your Saturday
            TCF/TEF assessment status and download your PDF Hall Ticket once published.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container grid-responsive-2" style={{ alignItems: "start" }}>
          <CandidateLookupCard />
          <CertificateVerifyCard />
        </div>
      </section>

      <section
        className="section"
        style={{ backgroundColor: "rgba(9, 92, 71, 0.02)", borderTop: "1px solid var(--card-border)" }}
      >
        <div className="container">
          <div style={{ textAlign: "center", marginBottom: "40px" }}>
            <h2 style={{ fontSize: "2rem" }}>How Seat Allocation Works</h2>
          </div>
          <div className="grid-3">
            <div className="glass-card">
              <div className="assessment-meta-label">Step 1</div>
              <h3 style={{ fontSize: "1.25rem", margin: "8px 0" }}>Register &amp; Get Roll Number</h3>
              <p style={{ fontSize: "0.9rem", color: "var(--text-muted)" }}>
                Confirm your seat for the next available Saturday and receive a unique roll number
                (e.g. <code>TCF-YYMMDD-001</code>) instantly.
              </p>
            </div>
            <div className="glass-card">
              <div className="assessment-meta-label">Step 2</div>
              <h3 style={{ fontSize: "1.25rem", margin: "8px 0" }}>Schedule After Closure</h3>
              <p style={{ fontSize: "0.9rem", color: "var(--text-muted)" }}>
                Individual time slots remain hidden during registration. Once capacity reaches 10
                or the administrator closes registration, non-overlapping slots are generated.
              </p>
            </div>
            <div className="glass-card">
              <div className="assessment-meta-label">Step 3</div>
              <h3 style={{ fontSize: "1.25rem", margin: "8px 0" }}>Download Hall Ticket</h3>
              <p style={{ fontSize: "0.9rem", color: "var(--text-muted)" }}>
                When the administrator publishes the schedule, you receive your allocated time by
                email and can download your branded PDF Hall Ticket above.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
