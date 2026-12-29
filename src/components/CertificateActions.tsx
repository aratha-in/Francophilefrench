"use client";

import React, { useState } from "react";
import Link from "next/link";

export default function CertificateActions({
  certificateNumber,
}: {
  certificateNumber: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      const shareUrl = `${window.location.origin}/certificates/${encodeURIComponent(
        certificateNumber
      )}`;
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="cert-actions no-print">
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => window.print()}
      >
        Print / Save PDF
      </button>
      <button type="button" className="btn btn-outline" onClick={handleCopy}>
        {copied ? "Link Copied!" : "Copy Verification Link"}
      </button>
      <Link href="/certificates#verify-certificate" className="btn btn-outline">
        Verify Another
      </Link>
    </div>
  );
}
