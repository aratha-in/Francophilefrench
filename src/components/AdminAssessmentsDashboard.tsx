"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AdminSettingsRecord,
  AllocationStrategy,
  AssessmentType,
  NotificationLogRecord,
  PublicSessionSummary,
  RegistrationWithCandidate,
} from "@/lib/assessment-types";
import { formatIstDateTime, formatTime12h } from "@/lib/assessment-dates";

interface AdminOverviewData {
  storageMode: "supabase" | "local-json";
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
}

export default function AdminAssessmentsDashboard() {
  const [authChecked, setAuthChecked] = useState(false);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);

  // Login form state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Dashboard state
  const [activeTab, setActiveTab] = useState<"candidates" | "settings" | "notifications">("candidates");
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [loadingData, setLoadingData] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // Add future Saturday form
  const [showAddSession, setShowAddSession] = useState(false);
  const [newSessionDate, setNewSessionDate] = useState("");
  const [newSessionCapacity, setNewSessionCapacity] = useState(10);

  // Edit candidate modal
  const [editingReg, setEditingReg] = useState<RegistrationWithCandidate | null>(null);
  const [editName, setEditName] = useState("");
  const [editMobile, setEditMobile] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editType, setEditType] = useState<AssessmentType>("TCF");

  // Manual slot modal
  const [slotReg, setSlotReg] = useState<RegistrationWithCandidate | null>(null);
  const [slotStart, setSlotStart] = useState("12:00");
  const [slotEnd, setSlotEnd] = useState("12:15");
  const [slotStation, setSlotStation] = useState(1);

  // Settings form state
  const [settingsDraft, setSettingsDraft] = useState<AdminSettingsRecord | null>(null);

  const fetchOverview = useCallback(
    async (opts?: { sessionId?: string; q?: string; type?: string; status?: string }) => {
      setLoadingData(true);
      try {
        const params = new URLSearchParams();
        const sid = opts?.sessionId ?? selectedSessionId;
        const q = opts?.q ?? search;
        const t = opts?.type ?? typeFilter;
        const st = opts?.status ?? statusFilter;
        if (sid) params.set("sessionId", sid);
        if (q.trim()) params.set("search", q.trim());
        if (t) params.set("type", t);
        if (st) params.set("status", st);

        const res = await fetch(`/api/admin/assessments/overview?${params.toString()}`, {
          cache: "no-store",
        });
        if (res.status === 401) {
          setAdminEmail(null);
          return;
        }
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "Failed to load dashboard.");
        }
        setOverview(data as AdminOverviewData);
        if (data.selectedSession?.id && !sid) {
          setSelectedSessionId(data.selectedSession.id);
        }
        setSettingsDraft(data.settings as AdminSettingsRecord);
      } catch (err) {
        setBanner({
          kind: "error",
          text: err instanceof Error ? err.message : "Failed to load dashboard data.",
        });
      } finally {
        setLoadingData(false);
      }
    },
    [selectedSessionId, search, typeFilter, statusFilter]
  );

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/admin/auth/me", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (data.authenticated) {
            setAdminEmail(data.admin.email);
          }
        }
      } finally {
        setAuthChecked(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (!adminEmail) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/admin/assessments/overview", {
          cache: "no-store",
        });
        if (!active) return;
        if (res.status === 401) {
          setAdminEmail(null);
          return;
        }
        const data = await res.json();
        if (!active) return;
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "Failed to load dashboard.");
        }
        setOverview(data as AdminOverviewData);
        if (data.selectedSession?.id) {
          setSelectedSessionId(data.selectedSession.id);
        }
        setSettingsDraft(data.settings as AdminSettingsRecord);
      } catch (err) {
        if (!active) return;
        setBanner({
          kind: "error",
          text: err instanceof Error ? err.message : "Failed to load dashboard data.",
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [adminEmail]);

  const liveSlotCapacity = useMemo(() => {
    if (!settingsDraft) return null;
    const [sh, sm] = settingsDraft.examination_start_time.split(":").map(Number);
    const [eh, em] = settingsDraft.examination_end_time.split(":").map(Number);
    const startMin = sh * 60 + sm;
    const endMin = eh * 60 + em;
    if (Number.isNaN(startMin) || Number.isNaN(endMin) || endMin <= startMin) return 0;
    let perStation = 0;
    let cursor = startMin;
    while (cursor + settingsDraft.assessment_duration <= endMin) {
      perStation += 1;
      cursor += settingsDraft.assessment_duration + settingsDraft.buffer_duration;
    }
    return perStation * settingsDraft.number_of_stations;
  }, [settingsDraft]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLoginError(data.error || "Sign-in failed.");
        return;
      }
      setAdminEmail(data.admin.email);
      setLoginPassword("");
    } catch {
      setLoginError("Network error while signing in.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    setAdminEmail(null);
    setOverview(null);
  };

  const runSessionAction = async (
    action:
      | "close"
      | "reopen"
      | "cancel"
      | "generate_schedule"
      | "publish_schedule"
      | "unpublish_schedule"
  ) => {
    if (!overview?.selectedSession) return;
    setBanner(null);
    setBusyAction(action);
    try {
      const res = await fetch(
        `/api/admin/assessments/sessions/${overview.selectedSession.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Action failed.");
      }
      const messages: Record<string, string> = {
        close: "Registration closed for this Saturday.",
        reopen: "Registration reopened for available seats.",
        cancel: "Examination session marked as cancelled.",
        generate_schedule: `Generated non-overlapping time slots for ${data.allocatedCount ?? 0} candidate(s). Review below before publishing.`,
        publish_schedule: `Schedule published and notifications processed for ${data.notifiedCount ?? 0} candidate(s).`,
        unpublish_schedule: "Schedule unpublished. Individual timings are now hidden from candidates.",
      };
      setBanner({ kind: "success", text: messages[action] || "Updated." });
      await fetchOverview();
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Action failed.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setBusyAction("create-session");
    try {
      const res = await fetch("/api/admin/assessments/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          examinationDate: newSessionDate,
          maximumCapacity: Number(newSessionCapacity),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Could not create Saturday session.");
      }
      setShowAddSession(false);
      setNewSessionDate("");
      setSelectedSessionId(data.session.id);
      setBanner({
        kind: "success",
        text: `Session ready for ${data.session.formattedDate}.`,
      });
      await fetchOverview({ sessionId: data.session.id });
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not create session.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveCandidateEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReg) return;
    setBanner(null);
    setBusyAction("edit-candidate");
    try {
      const res = await fetch(`/api/admin/assessments/registrations/${editingReg.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: editName,
          mobileNumber: editMobile,
          email: editEmail,
          assessmentType: editType,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Update failed.");
      setEditingReg(null);
      setBanner({ kind: "success", text: `Updated ${editingReg.roll_number}.` });
      await fetchOverview();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Update failed." });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveManualSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slotReg) return;
    setBanner(null);
    setBusyAction("edit-slot");
    try {
      const res = await fetch(`/api/admin/assessments/registrations/${slotReg.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          allocatedStartTime: slotStart,
          allocatedEndTime: slotEnd,
          stationNumber: Number(slotStation),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Slot assignment failed.");
      setSlotReg(null);
      setBanner({
        kind: "success",
        text: `Assigned ${formatTime12h(slotStart)} – ${formatTime12h(slotEnd)} (Station ${slotStation}) to ${slotReg.roll_number}.`,
      });
      await fetchOverview();
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Slot assignment failed.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelRegistration = async (reg: RegistrationWithCandidate) => {
    const reopen = window.confirm(
      `Cancel ${reg.roll_number} (${reg.candidate.full_name})?\n\nPress OK to cancel and REOPEN the seat immediately, or Cancel to abort.`
    );
    if (!reopen) return;

    setBanner(null);
    setBusyAction(reg.id);
    try {
      const res = await fetch(`/api/admin/assessments/registrations/${reg.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", reopenSession: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Cancellation failed.");
      setBanner({
        kind: "success",
        text: `Cancelled ${reg.roll_number} and reopened the seat.`,
      });
      await fetchOverview();
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Cancellation failed.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreRegistration = async (reg: RegistrationWithCandidate) => {
    setBanner(null);
    setBusyAction(reg.id);
    try {
      const res = await fetch(`/api/admin/assessments/registrations/${reg.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Restore failed.");
      setBanner({ kind: "success", text: `Restored ${reg.roll_number}.` });
      await fetchOverview();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Restore failed." });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResend = async (
    reg: RegistrationWithCandidate,
    kind: "confirmation" | "allocation"
  ) => {
    setBanner(null);
    setBusyAction(`resend-${reg.id}`);
    try {
      const res = await fetch(`/api/admin/assessments/registrations/${reg.id}/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Resend failed.");
      setBanner({
        kind: "success",
        text: `Notification (${kind}) processed via ${data.provider}: ${data.deliveryStatus}.`,
      });
      await fetchOverview();
    } catch (err) {
      setBanner({ kind: "error", text: err instanceof Error ? err.message : "Resend failed." });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft) return;
    setBanner(null);
    setBusyAction("save-settings");
    try {
      const res = await fetch("/api/admin/assessments/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settingsDraft),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Could not save settings.");
      setBanner({
        kind: "success",
        text: `Settings saved. Safe slot capacity: ${data.slotCapacity.totalAvailableSlots} slot(s).`,
      });
      await fetchOverview();
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not save settings.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  if (!authChecked) {
    return (
      <div className="container section" style={{ textAlign: "center" }}>
        Checking administrator session...
      </div>
    );
  }

  if (!adminEmail) {
    return (
      <section className="section">
        <div className="container" style={{ maxWidth: "460px" }}>
          <div className="glass-card assessment-card">
            <div className="tricolour-bar" aria-hidden="true">
              <div style={{ flex: 1, backgroundColor: "#002395" }} />
              <div style={{ flex: 1, backgroundColor: "#FFFFFF" }} />
              <div style={{ flex: 1, backgroundColor: "#ED2939" }} />
            </div>
            <span className="badge badge-primary" style={{ marginBottom: "10px" }}>
              Restricted Portal
            </span>
            <h1 className="assessment-card-title" style={{ fontSize: "1.8rem", marginBottom: "8px" }}>
              Administrator Sign In
            </h1>
            <p style={{ fontSize: "0.9rem", color: "var(--text-muted)", marginBottom: "24px" }}>
              Sign in with your Francophile French administrator credentials to manage TCF/TEF
              Saturday assessments, time allocations, and hall tickets.
            </p>
            <form onSubmit={handleLogin} className="assessment-form">
              {loginError && (
                <div className="assessment-alert assessment-alert-error" role="alert">
                  {loginError}
                </div>
              )}
              <div className="assessment-field">
                <label htmlFor="admin-email" className="assessment-label">
                  Admin Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  className="assessment-input"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="admin@francophilefrench.com"
                  required
                />
              </div>
              <div className="assessment-field">
                <label htmlFor="admin-password" className="assessment-label">
                  Password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  className="assessment-input"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: "100%" }}
                disabled={loginLoading}
              >
                {loginLoading ? "Signing in..." : "Sign In"}
              </button>
            </form>
          </div>
        </div>
      </section>
    );
  }

  const selected = overview?.selectedSession;
  const exportUrl = selected
    ? `/api/admin/assessments/export?sessionId=${encodeURIComponent(selected.id)}`
    : "/api/admin/assessments/export";

  return (
    <div className="container section admin-print-root">
      {/* Top Bar */}
      <div className="admin-topbar no-print">
        <div>
          <span className="badge badge-primary" style={{ marginBottom: "6px" }}>
            TCF / TEF Operations · IST
          </span>
          <h1 style={{ fontSize: "2rem" }}>Assessment Admin Dashboard</h1>
          <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
            Signed in as {adminEmail} · Storage:{" "}
            <strong>
              {overview?.storageMode === "supabase"
                ? "Supabase Postgres"
                : "Local persistent store (apply SQL migration for Supabase)"}
            </strong>
          </p>
        </div>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => setShowAddSession((v) => !v)}
          >
            + Add Saturday
          </button>
          <button type="button" className="btn btn-outline" onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </div>

      {/* Add Future Saturday Form */}
      {showAddSession && (
        <form
          onSubmit={handleCreateSession}
          className="glass-card admin-inline-panel no-print"
        >
          <div className="assessment-field" style={{ flex: 1, minWidth: "200px" }}>
            <label htmlFor="new-sat-date" className="assessment-label">
              Future Saturday Date (YYYY-MM-DD)
            </label>
            <input
              id="new-sat-date"
              type="date"
              className="assessment-input"
              value={newSessionDate}
              onChange={(e) => setNewSessionDate(e.target.value)}
              required
            />
          </div>
          <div className="assessment-field" style={{ width: "140px" }}>
            <label htmlFor="new-sat-cap" className="assessment-label">
              Capacity
            </label>
            <input
              id="new-sat-cap"
              type="number"
              min={1}
              max={100}
              className="assessment-input"
              value={newSessionCapacity}
              onChange={(e) => setNewSessionCapacity(Number(e.target.value))}
              required
            />
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busyAction === "create-session"}
          >
            Create Session
          </button>
        </form>
      )}

      {banner && (
        <div
          className={`assessment-alert no-print ${
            banner.kind === "success" ? "assessment-alert-success" : "assessment-alert-error"
          }`}
          style={{ marginBottom: "20px" }}
          role="status"
        >
          {banner.text}
        </div>
      )}

      {/* Session Selector & Action Bar */}
      {overview && (
        <div className="glass-card admin-session-bar no-print">
          <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
            <label htmlFor="admin-session-select" className="assessment-label" style={{ margin: 0 }}>
              Session:
            </label>
            <select
              id="admin-session-select"
              className="assessment-input"
              style={{ width: "auto", minWidth: "260px" }}
              value={selectedSessionId}
              onChange={(e) => {
                setSelectedSessionId(e.target.value);
                fetchOverview({ sessionId: e.target.value });
              }}
            >
              {overview.sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.formattedDate} · {s.registrationStatus} ({s.registeredCount}/{s.maximumCapacity})
                </option>
              ))}
            </select>
            {selected && (
              <>
                <span
                  className={`assessment-pill ${
                    selected.registrationStatus === "Open"
                      ? "assessment-pill-open"
                      : selected.registrationStatus === "Full"
                        ? "assessment-pill-full"
                        : "assessment-pill-closed"
                  }`}
                >
                  Reg: {selected.registrationStatus}
                </span>
                <span className="assessment-pill assessment-pill-neutral">
                  Schedule: {selected.allocationStatus}
                </span>
                <span
                  className={`assessment-pill ${
                    selected.publicationStatus === "Published"
                      ? "assessment-pill-open"
                      : "assessment-pill-neutral"
                  }`}
                >
                  {selected.publicationStatus}
                </span>
              </>
            )}
          </div>

          {selected && (
            <div className="admin-action-buttons">
              {selected.registrationStatus === "Open" ? (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={busyAction !== null}
                  onClick={() => runSessionAction("close")}
                >
                  Close Registration
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={busyAction !== null}
                  onClick={() => runSessionAction("reopen")}
                >
                  Reopen Seat(s)
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busyAction !== null}
                onClick={() => runSessionAction("generate_schedule")}
              >
                Generate Schedule
              </button>
              {selected.publicationStatus !== "Published" ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busyAction !== null}
                  onClick={() => runSessionAction("publish_schedule")}
                >
                  Publish &amp; Notify
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={busyAction !== null}
                  onClick={() => runSessionAction("unpublish_schedule")}
                >
                  Unpublish
                </button>
              )}
              <a href={exportUrl} className="btn btn-outline btn-sm">
                Export CSV
              </a>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => window.print()}
              >
                Print List
              </button>
            </div>
          )}
        </div>
      )}

      {/* Print-only Header */}
      {selected && (
        <div className="print-only" style={{ marginBottom: "16px" }}>
          <h2 style={{ marginBottom: "4px" }}>Francophile French — TCF/TEF Candidate List</h2>
          <p style={{ fontSize: "0.9rem" }}>
            {selected.formattedDate} · Window: {selected.windowLabel} · Status:{" "}
            {selected.registrationStatus} · Publication: {selected.publicationStatus}
          </p>
        </div>
      )}

      {/* KPI Summary Cards */}
      {overview && (
        <div className="admin-kpi-grid no-print">
          <div className="glass-card admin-kpi">
            <div className="assessment-meta-label">Upcoming Saturday</div>
            <div className="admin-kpi-value" style={{ fontSize: "1.1rem" }}>
              {selected ? selected.examinationDate : "—"}
            </div>
          </div>
          <div className="glass-card admin-kpi">
            <div className="assessment-meta-label">Total Registered</div>
            <div className="admin-kpi-value">{overview.stats.totalRegistered}</div>
          </div>
          <div className="glass-card admin-kpi">
            <div className="assessment-meta-label">Remaining Seats</div>
            <div className="admin-kpi-value">{overview.stats.remainingSeats}</div>
          </div>
          <div className="glass-card admin-kpi">
            <div className="assessment-meta-label">TCF / TEF Split</div>
            <div className="admin-kpi-value">
              {overview.stats.tcfCount} / {overview.stats.tefCount}
            </div>
          </div>
          <div className="glass-card admin-kpi">
            <div className="assessment-meta-label">Allocated</div>
            <div className="admin-kpi-value">{overview.stats.allocatedCount}</div>
          </div>
          <div className="glass-card admin-kpi">
            <div className="assessment-meta-label">Pending Alerts</div>
            <div className="admin-kpi-value">{overview.stats.pendingNotifications}</div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="admin-tabs no-print">
        {(
          [
            ["candidates", "Candidates"],
            ["settings", "Allocation Settings"],
            ["notifications", "Notification Log"],
          ] as const
        ).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            className={`course-tab-btn ${activeTab === tab ? "active" : ""}`}
            onClick={() => setActiveTab(tab)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Candidates Table */}
      {activeTab === "candidates" && overview && (
        <div className="glass-card" style={{ padding: "20px" }}>
          <div className="admin-filters no-print">
            <input
              type="search"
              className="assessment-input"
              placeholder="Search name, roll number, mobile, or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ flex: 1, minWidth: "220px" }}
            />
            <select
              className="assessment-input"
              style={{ width: "auto" }}
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                fetchOverview({ type: e.target.value });
              }}
            >
              <option value="">All Exam Types</option>
              <option value="TCF">TCF Only</option>
              <option value="TEF">TEF Only</option>
            </select>
            <select
              className="assessment-input"
              style={{ width: "auto" }}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                fetchOverview({ status: e.target.value });
              }}
            >
              <option value="">All Statuses</option>
              <option value="Confirmed">Confirmed</option>
              <option value="Cancelled">Cancelled</option>
            </select>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => fetchOverview()}
              disabled={loadingData}
            >
              {loadingData ? "Refreshing..." : "Apply / Refresh"}
            </button>
          </div>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Roll Number</th>
                  <th>Candidate Name</th>
                  <th>Mobile</th>
                  <th>Email</th>
                  <th>Exam</th>
                  <th>Time Slot (IST)</th>
                  <th>Status</th>
                  <th className="no-print">Actions</th>
                </tr>
              </thead>
              <tbody>
                {overview.registrations.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: "center", padding: "32px", color: "var(--text-muted)" }}>
                      No candidate registrations match your current filter.
                    </td>
                  </tr>
                ) : (
                  overview.registrations.map((reg) => {
                    const slotLabel =
                      reg.allocated_start_time && reg.allocated_end_time
                        ? `${formatTime12h(reg.allocated_start_time)} – ${formatTime12h(reg.allocated_end_time)}${
                            reg.station_number ? ` (S${reg.station_number})` : ""
                          }`
                        : "Unallocated";
                    return (
                      <tr key={reg.id}>
                        <td style={{ fontFamily: "monospace", fontWeight: 700, whiteSpace: "nowrap" }}>
                          {reg.roll_number}
                        </td>
                        <td>{reg.candidate.full_name}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{reg.candidate.mobile_number}</td>
                        <td>{reg.candidate.email}</td>
                        <td>
                          <span className="badge badge-primary">{reg.assessment_type}</span>
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>{slotLabel}</td>
                        <td>
                          <div>
                            <span
                              className={`assessment-pill ${
                                reg.registration_status === "Confirmed"
                                  ? "assessment-pill-open"
                                  : "assessment-pill-closed"
                              }`}
                            >
                              {reg.registration_status}
                            </span>
                          </div>
                          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "4px" }}>
                            {reg.notification_status}
                          </div>
                        </td>
                        <td className="no-print">
                          <div className="admin-row-actions">
                            <button
                              type="button"
                              className="admin-link-btn"
                              onClick={() => {
                                setEditingReg(reg);
                                setEditName(reg.candidate.full_name);
                                setEditMobile(reg.candidate.mobile_number);
                                setEditEmail(reg.candidate.email);
                                setEditType(reg.assessment_type);
                              }}
                            >
                              Edit
                            </button>
                            {reg.registration_status === "Confirmed" && (
                              <>
                                <button
                                  type="button"
                                  className="admin-link-btn"
                                  onClick={() => {
                                    setSlotReg(reg);
                                    setSlotStart(reg.allocated_start_time || selected?.startTime || "12:00");
                                    setSlotEnd(reg.allocated_end_time || "12:15");
                                    setSlotStation(reg.station_number || 1);
                                  }}
                                >
                                  Slot
                                </button>
                                <button
                                  type="button"
                                  className="admin-link-btn"
                                  disabled={busyAction === `resend-${reg.id}`}
                                  onClick={() =>
                                    handleResend(
                                      reg,
                                      reg.allocated_start_time ? "allocation" : "confirmation"
                                    )
                                  }
                                >
                                  Resend
                                </button>
                                <a
                                  className="admin-link-btn"
                                  href={`/api/assessments/hall-ticket/${encodeURIComponent(
                                    reg.roll_number
                                  )}`}
                                >
                                  PDF
                                </a>
                                <button
                                  type="button"
                                  className="admin-link-btn admin-link-danger"
                                  disabled={busyAction === reg.id}
                                  onClick={() => handleCancelRegistration(reg)}
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                            {reg.registration_status === "Cancelled" && (
                              <button
                                type="button"
                                className="admin-link-btn"
                                disabled={busyAction === reg.id}
                                onClick={() => handleRestoreRegistration(reg)}
                              >
                                Restore
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Settings */}
      {activeTab === "settings" && settingsDraft && (
        <form onSubmit={handleSaveSettings} className="glass-card" style={{ maxWidth: "760px" }}>
          <h3 style={{ fontSize: "1.4rem", marginBottom: "8px" }}>
            Allocation &amp; Examination Settings
          </h3>
          <p style={{ fontSize: "0.9rem", color: "var(--text-muted)", marginBottom: "20px" }}>
            Configure non-overlapping slot allocation rules. With your current inputs, the window
            supports up to{" "}
            <strong
              style={{
                color:
                  liveSlotCapacity !== null &&
                  liveSlotCapacity >= settingsDraft.registration_capacity
                    ? "var(--primary)"
                    : "var(--error)",
              }}
            >
              {liveSlotCapacity ?? 0} candidate slot(s)
            </strong>{" "}
            (capacity target: {settingsDraft.registration_capacity}).
          </p>

          <div className="grid-2" style={{ gap: "18px" }}>
            <div className="assessment-field">
              <label className="assessment-label" htmlFor="set-duration">
                Assessment Duration (min)
              </label>
              <input
                id="set-duration"
                type="number"
                min={5}
                max={180}
                className="assessment-input"
                value={settingsDraft.assessment_duration}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    assessment_duration: Number(e.target.value),
                  })
                }
              />
            </div>

            <div className="assessment-field">
              <label className="assessment-label" htmlFor="set-buffer">
                Buffer Between Assessments (min)
              </label>
              <input
                id="set-buffer"
                type="number"
                min={0}
                max={60}
                className="assessment-input"
                value={settingsDraft.buffer_duration}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    buffer_duration: Number(e.target.value),
                  })
                }
              />
            </div>

            <div className="assessment-field">
              <label className="assessment-label" htmlFor="set-stations">
                Number of Examiners / Stations
              </label>
              <input
                id="set-stations"
                type="number"
                min={1}
                max={20}
                className="assessment-input"
                value={settingsDraft.number_of_stations}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    number_of_stations: Number(e.target.value),
                  })
                }
              />
            </div>

            <div className="assessment-field">
              <label className="assessment-label" htmlFor="set-cap">
                Registration Capacity (per Saturday)
              </label>
              <input
                id="set-cap"
                type="number"
                min={1}
                max={100}
                className="assessment-input"
                value={settingsDraft.registration_capacity}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    registration_capacity: Number(e.target.value),
                  })
                }
              />
            </div>

            <div className="assessment-field">
              <label className="assessment-label" htmlFor="set-start">
                Exam Start Time (IST, 24h)
              </label>
              <input
                id="set-start"
                type="time"
                className="assessment-input"
                value={settingsDraft.examination_start_time}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    examination_start_time: e.target.value,
                  })
                }
              />
            </div>

            <div className="assessment-field">
              <label className="assessment-label" htmlFor="set-end">
                Exam End Time (IST, 24h)
              </label>
              <input
                id="set-end"
                type="time"
                className="assessment-input"
                value={settingsDraft.examination_end_time}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    examination_end_time: e.target.value,
                  })
                }
              />
            </div>

            <div className="assessment-field">
              <label className="assessment-label" htmlFor="set-strategy">
                Allocation Strategy
              </label>
              <select
                id="set-strategy"
                className="assessment-input"
                value={settingsDraft.allocation_strategy}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    allocation_strategy: e.target.value as AllocationStrategy,
                  })
                }
              >
                <option value="sequential">Sequential (fill Station 1, then Station 2)</option>
                <option value="parallel">Parallel (round-robin across stations)</option>
              </select>
            </div>

            <div className="assessment-field">
              <label className="assessment-label" htmlFor="set-phone">
                Helpdesk Phone
              </label>
              <input
                id="set-phone"
                type="text"
                className="assessment-input"
                value={settingsDraft.contact_phone}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, contact_phone: e.target.value })
                }
              />
            </div>
          </div>

          <div className="assessment-field" style={{ marginTop: "16px" }}>
            <label className="assessment-label" htmlFor="set-venue">
              Venue / Online Examination Details (shown on Emails &amp; Hall Tickets)
            </label>
            <textarea
              id="set-venue"
              rows={2}
              className="assessment-input"
              value={settingsDraft.venue}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, venue: e.target.value })
              }
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px", margin: "18px 0" }}>
            <label style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "0.9rem" }}>
              <input
                type="checkbox"
                checked={settingsDraft.automatic_allocation}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    automatic_allocation: e.target.checked,
                  })
                }
              />
              Automatically generate time slots when registration reaches capacity
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "0.9rem" }}>
              <input
                type="checkbox"
                checked={settingsDraft.automatic_publication}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    automatic_publication: e.target.checked,
                  })
                }
              />
              Automatically publish &amp; notify candidates after automatic allocation (otherwise review first)
            </label>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={busyAction === "save-settings"}
          >
            {busyAction === "save-settings" ? "Saving..." : "Save Settings"}
          </button>
        </form>
      )}

      {/* Tab 3: Notification Log */}
      {activeTab === "notifications" && overview && (
        <div className="glass-card" style={{ padding: "20px" }}>
          <h3 style={{ fontSize: "1.25rem", marginBottom: "14px" }}>
            Email &amp; Admin Alert Log
          </h3>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Time (IST)</th>
                  <th>Role</th>
                  <th>Recipient</th>
                  <th>Subject</th>
                  <th>Status</th>
                  <th>Provider</th>
                </tr>
              </thead>
              <tbody>
                {overview.notifications.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: "center", padding: "28px", color: "var(--text-muted)" }}>
                      No notifications recorded for this session yet.
                    </td>
                  </tr>
                ) : (
                  overview.notifications.map((n) => (
                    <tr key={n.id}>
                      <td style={{ whiteSpace: "nowrap", fontSize: "0.8rem" }}>
                        {formatIstDateTime(n.created_at)}
                      </td>
                      <td>{n.recipient_role}</td>
                      <td>{n.recipient_email}</td>
                      <td>{n.subject}</td>
                      <td>
                        <span
                          className={`assessment-pill ${
                            n.delivery_status === "sent"
                              ? "assessment-pill-open"
                              : n.delivery_status === "failed"
                                ? "assessment-pill-closed"
                                : "assessment-pill-neutral"
                          }`}
                        >
                          {n.delivery_status}
                        </span>
                      </td>
                      <td>{n.provider}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Edit Candidate Modal */}
      {editingReg && (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveCandidateEdit} className="glass-card admin-modal">
            <h3 style={{ marginBottom: "12px" }}>Edit Candidate · {editingReg.roll_number}</h3>
            <div className="assessment-form">
              <div className="assessment-field">
                <label className="assessment-label">Full Name</label>
                <input
                  className="assessment-input"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                />
              </div>
              <div className="assessment-field">
                <label className="assessment-label">Mobile Number</label>
                <input
                  className="assessment-input"
                  value={editMobile}
                  onChange={(e) => setEditMobile(e.target.value)}
                  required
                />
              </div>
              <div className="assessment-field">
                <label className="assessment-label">Email Address</label>
                <input
                  type="email"
                  className="assessment-input"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  required
                />
              </div>
              <div className="assessment-field">
                <label className="assessment-label">Exam Type</label>
                <select
                  className="assessment-input"
                  value={editType}
                  onChange={(e) => setEditType(e.target.value as AssessmentType)}
                >
                  <option value="TCF">TCF</option>
                  <option value="TEF">TEF</option>
                </select>
              </div>
              <div className="assessment-actions-row">
                <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                  Save Changes
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ flex: 1 }}
                  onClick={() => setEditingReg(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Manual Slot Modal */}
      {slotReg && (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveManualSlot} className="glass-card admin-modal">
            <h3 style={{ marginBottom: "8px" }}>Assign Slot · {slotReg.roll_number}</h3>
            <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: "14px" }}>
              Window: {selected?.windowLabel}. Overlaps on the same examiner station are blocked.
            </p>
            <div className="assessment-form">
              <div className="assessment-field">
                <label className="assessment-label">Start Time (IST)</label>
                <input
                  type="time"
                  className="assessment-input"
                  value={slotStart}
                  onChange={(e) => setSlotStart(e.target.value)}
                  required
                />
              </div>
              <div className="assessment-field">
                <label className="assessment-label">End Time (IST)</label>
                <input
                  type="time"
                  className="assessment-input"
                  value={slotEnd}
                  onChange={(e) => setSlotEnd(e.target.value)}
                  required
                />
              </div>
              <div className="assessment-field">
                <label className="assessment-label">Examiner / Station Number</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  className="assessment-input"
                  value={slotStation}
                  onChange={(e) => setSlotStation(Number(e.target.value))}
                  required
                />
              </div>
              <div className="assessment-actions-row">
                <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                  Save Slot
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ flex: 1 }}
                  onClick={() => setSlotReg(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
