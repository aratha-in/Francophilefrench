import React from "react";
import type { Metadata } from "next";
import AdminAssessmentsDashboard from "@/components/AdminAssessmentsDashboard";

export const metadata: Metadata = {
  title: "TCF/TEF Assessment Admin | Francophile French",
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminAssessmentsPage() {
  return (
    <div style={{ paddingTop: "var(--nav-height)", minHeight: "100vh" }}>
      <AdminAssessmentsDashboard />
    </div>
  );
}
