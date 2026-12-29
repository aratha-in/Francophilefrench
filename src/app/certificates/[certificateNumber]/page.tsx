import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import QRCode from "qrcode";
import { getPublicCertificate } from "@/lib/certificate-service";
import CertificateActions from "@/components/CertificateActions";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ certificateNumber: string }>;
};

function formatCertificateCourseTitle(title: string): string {
  return title
    .replace(/^Course\s+Bundle\s+/i, "")
    .replace(/^"([^"]+)"/, "$1")
    .trim();
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { certificateNumber } = await params;
  const decoded = decodeURIComponent(certificateNumber);
  const cert = await getPublicCertificate(decoded).catch(() => null);

  if (!cert) {
    return {
      title: "Certificate Not Found | Francophile French",
      robots: { index: false, follow: false },
    };
  }

  const displayTitle = formatCertificateCourseTitle(cert.courseTitle);

  return {
    title: `${cert.studentName} — Verified Certificate ${cert.certificateNumber} | Francophile French`,
    description: `Official verification record for ${cert.studentName}, awarded ${displayTitle} (Grade ${cert.grade}) by Francophile French.`,
    openGraph: {
      title: `${cert.studentName} — Verified Certificate | Francophile French`,
      description: `${displayTitle} · Certificate No. ${cert.certificateNumber} · Status: ${cert.status}`,
      type: "website",
    },
  };
}

export default async function CertificateDetailPage({ params }: PageProps) {
  const { certificateNumber } = await params;
  const decoded = decodeURIComponent(certificateNumber);
  const cert = await getPublicCertificate(decoded).catch(() => null);

  if (!cert) {
    return (
      <section className="section" style={{ minHeight: "70vh", display: "flex", alignItems: "center" }}>
        <div className="container" style={{ maxWidth: "560px" }}>
          <div className="glass-card assessment-card" style={{ textAlign: "center" }}>
            <div className="tricolour-bar" aria-hidden="true">
              <div style={{ flex: 1, backgroundColor: "#002395" }} />
              <div style={{ flex: 1, backgroundColor: "#FFFFFF" }} />
              <div style={{ flex: 1, backgroundColor: "#ED2939" }} />
            </div>
            <Image
              src="/logo.svg"
              alt="Francophile French"
              width={212}
              height={45}
              style={{ margin: "8px auto 20px auto", height: "42px", width: "auto" }}
            />
            <span className="assessment-pill assessment-pill-closed" style={{ marginBottom: "14px" }}>
              Not Found
            </span>
            <h1 style={{ fontSize: "1.9rem", marginBottom: "12px" }}>
              Certificate Not Found
            </h1>
            <p style={{ color: "var(--text-muted)", fontSize: "0.95rem", marginBottom: "24px" }}>
              We could not locate a certificate matching{" "}
              <strong style={{ fontFamily: "monospace" }}>{decoded}</strong> in the Francophile
              French registry.
            </p>
            <Link href="/certificates#verify-certificate" className="btn btn-primary">
              Back to Certificate Verification
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const isActive = cert.status.toLowerCase() === "active";
  const displayCourseTitle = formatCertificateCourseTitle(cert.courseTitle);
  const formattedIssueDate = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(cert.issueDate));

  const siteBaseUrl = (
    process.env.NEXT_PUBLIC_SITE_URL || "https://www.francophilefrench.com"
  ).replace(/\/$/, "");
  const verifyUrl = `${siteBaseUrl}/certificates/${encodeURIComponent(
    cert.certificateNumber
  )}`;
  const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
    width: 240,
    margin: 1,
    color: {
      dark: "#095c47",
      light: "#fffef9",
    },
  });

  return (
    <section className="cert-page-wrapper">
      <div className="container" style={{ maxWidth: "960px" }}>
        {/* Verification Status Banner */}
        <div className="cert-verify-banner no-print">
          <span
            className={`assessment-pill ${
              isActive ? "assessment-pill-open" : "assessment-pill-closed"
            }`}
          >
            {isActive ? "Verified Authentic" : cert.status}
          </span>
          <span className="cert-verify-banner-text">
            Official Registry ID:{" "}
            <strong style={{ fontFamily: "monospace" }}>{cert.certificateNumber}</strong>
          </span>
        </div>

        {/* Branded Certificate Sheet */}
        <article className="cert-sheet" aria-label="Official Certificate">
          <div className="cert-tricolour" aria-hidden="true">
            <div style={{ flex: 1, backgroundColor: "#002395" }} />
            <div style={{ flex: 1, backgroundColor: "#FFFFFF" }} />
            <div style={{ flex: 1, backgroundColor: "#ED2939" }} />
          </div>

          <div className="cert-outer-border">
            <div className="cert-inner-border">
              {/* Subtle corner marks */}
              <span className="cert-corner cert-corner-tl" aria-hidden="true" />
              <span className="cert-corner cert-corner-tr" aria-hidden="true" />
              <span className="cert-corner cert-corner-bl" aria-hidden="true" />
              <span className="cert-corner cert-corner-br" aria-hidden="true" />

              {/* Header with Francophile French Logo */}
              <header className="cert-header">
                <Image
                  src="/logo.svg"
                  alt="Francophile French Logo"
                  width={259}
                  height={55}
                  priority
                  className="cert-logo"
                />
                <h1 className="cert-title">Certificate of Completion</h1>
                <div className="cert-divider" aria-hidden="true">
                  <span className="cert-divider-diamond" />
                </div>
              </header>

              {/* Main Body */}
              <div className="cert-body">
                <p className="cert-lead">This is to certify that</p>
                <div className="cert-student-name">{cert.studentName}</div>
                <p className="cert-lead">has successfully completed the program</p>
                <h2 className="cert-course-title">{displayCourseTitle}</h2>

                <div className="cert-metrics">
                  {cert.level && (
                    <div className="cert-metric">
                      <span className="cert-metric-label">CEFR Level</span>
                      <span className="cert-metric-value">{cert.level}</span>
                    </div>
                  )}
                  <div className="cert-metric">
                    <span className="cert-metric-label">Grade Awarded</span>
                    <span className="cert-metric-value">{cert.grade || "Pass"}</span>
                  </div>
                  <div className="cert-metric">
                    <span className="cert-metric-label">Date of Issue</span>
                    <span className="cert-metric-value">{formattedIssueDate}</span>
                  </div>
                </div>
              </div>

              {/* Footer: Signature, Seal, Registry ID */}
              <footer className="cert-footer">
                <div className="cert-sign-block">
                  <div className="cert-signature">Francophile French</div>
                  <div className="cert-sign-line" />
                  <div className="cert-sign-label">Academic Director</div>
                </div>

                <div
                  className={`cert-seal ${isActive ? "cert-seal-active" : "cert-seal-revoked"}`}
                  aria-label={`Certificate status: ${cert.status}`}
                >
                  <div className="cert-seal-inner">
                    <span className="cert-seal-top">
                      {isActive ? "OFFICIAL" : "STATUS"}
                    </span>
                    <span className="cert-seal-main">
                      {isActive ? "VERIFIED" : cert.status.toUpperCase()}
                    </span>
                    <span className="cert-seal-bottom">FF &bull; IN</span>
                  </div>
                </div>

                <div className="cert-registry-block">
                  <div className="cert-metric-label">Certificate Number</div>
                  <div className="cert-number">{cert.certificateNumber}</div>
                  <div className="cert-qr-wrap">
                    <Image
                      src={qrDataUrl}
                      alt={`QR code to verify certificate ${cert.certificateNumber}`}
                      width={88}
                      height={88}
                      unoptimized
                      className="cert-qr-img"
                    />
                    <span className="cert-qr-caption">Scan to verify</span>
                  </div>
                </div>
              </footer>
            </div>
          </div>
        </article>

        {/* Action Buttons */}
        <CertificateActions certificateNumber={cert.certificateNumber} />
      </div>
    </section>
  );
}
