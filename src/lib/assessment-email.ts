import nodemailer from "nodemailer";
import {
  formatSessionDate,
  formatTime12h,
  formatWindowLabel,
} from "./assessment-dates";
import {
  AdminSettingsRecord,
  AssessmentType,
  NotificationType,
} from "./assessment-types";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  recipientRole: "candidate" | "admin";
  notificationType: NotificationType;
  registrationId?: string | null;
  sessionId?: string | null;
}

export interface EmailDispatchResult {
  deliveryStatus: "sent" | "logged" | "failed";
  provider: string;
  errorMessage: string | null;
}

export function getAdminNotificationEmail(): string {
  return (
    process.env.ADMIN_NOTIFICATION_EMAIL?.trim() ||
    process.env.ADMIN_EMAIL?.trim() ||
    "admin@francophilefrench.com"
  );
}

function getFromAddress(): string {
  return (
    process.env.EMAIL_FROM?.trim() ||
    process.env.SMTP_FROM?.trim() ||
    "Francophile French <no-reply@francophilefrench.com>"
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function wrapBrandedHtml(title: string, contentHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:24px;background:#f8f8f5;font-family:'Segoe UI',Arial,sans-serif;color:#0a221d;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #d9e2de;border-radius:12px;overflow:hidden;">
    <div style="height:5px;display:flex;">
      <div style="flex:1;background:#002395;"></div>
      <div style="flex:1;background:#ffffff;"></div>
      <div style="flex:1;background:#ed2939;"></div>
    </div>
    <div style="background:#095c47;color:#ffffff;padding:22px 28px;">
      <div style="font-size:12px;letter-spacing:1.2px;text-transform:uppercase;color:#e0c36a;font-weight:700;">Francophile French</div>
      <h1 style="margin:6px 0 0 0;font-size:20px;font-weight:700;">${escapeHtml(title)}</h1>
    </div>
    <div style="padding:26px 28px;font-size:14px;line-height:1.65;">
      ${contentHtml}
    </div>
    <div style="padding:16px 28px;background:#f2f5f3;border-top:1px solid #e1e8e4;font-size:12px;color:#4a635d;">
      Institute of French Studies &bull; Hyderabad, Telangana &bull; +91 9000-266-171 &bull; info@francophilefrench.com
    </div>
  </div>
</body>
</html>`;
}

export async function sendEmail(message: EmailMessage): Promise<EmailDispatchResult> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();
  const from = getFromAddress();

  if (resendKey) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
      });
      if (!response.ok) {
        const body = await response.text();
        return {
          deliveryStatus: "failed",
          provider: "resend",
          errorMessage: `Resend HTTP ${response.status}: ${body.slice(0, 240)}`,
        };
      }
      return { deliveryStatus: "sent", provider: "resend", errorMessage: null };
    } catch (err) {
      return {
        deliveryStatus: "failed",
        provider: "resend",
        errorMessage: err instanceof Error ? err.message : "Resend delivery failed",
      };
    }
  }

  if (smtpHost) {
    try {
      const port = Number(process.env.SMTP_PORT || 587);
      const user = process.env.SMTP_USER?.trim();
      const pass = process.env.SMTP_PASS;
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure: port === 465,
        auth: user && pass ? { user, pass } : undefined,
      });
      await transporter.sendMail({
        from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      return { deliveryStatus: "sent", provider: "smtp", errorMessage: null };
    } catch (err) {
      return {
        deliveryStatus: "failed",
        provider: "smtp",
        errorMessage: err instanceof Error ? err.message : "SMTP delivery failed",
      };
    }
  }

  // No external email provider configured: log safely for admin visibility & resend later.
  return {
    deliveryStatus: "logged",
    provider: "local-log",
    errorMessage: null,
  };
}

export function buildRegistrationConfirmationEmail(params: {
  to: string;
  candidateName: string;
  rollNumber: string;
  assessmentType: AssessmentType;
  examinationDate: string;
  startTime: string;
  endTime: string;
  registrationId: string;
  sessionId: string;
}): EmailMessage {
  const formattedDate = formatSessionDate(params.examinationDate);
  const windowLabel = formatWindowLabel(params.startTime, params.endTime);
  const subject = "TCF/TEF Assessment – Registration Confirmed";

  const text = [
    `Dear ${params.candidateName},`,
    "",
    "Your registration for the Francophile French Saturday practice assessment is confirmed.",
    "",
    `Roll Number: ${params.rollNumber}`,
    `Assessment Type: ${params.assessmentType}`,
    `Examination Date: ${formattedDate}`,
    `Examination Window: ${windowLabel}`,
    "",
    "IMPORTANT: Individual examination timings will be allocated and communicated after registration closes. Please do not arrive based on any assumed slot until you receive your published schedule and Hall Ticket.",
    "",
    "Warm regards,",
    "Francophile French",
  ].join("\n");

  const html = wrapBrandedHtml(
    "Registration Confirmed",
    `<p>Dear <strong>${escapeHtml(params.candidateName)}</strong>,</p>
     <p>Your registration for the Francophile French Saturday practice assessment is confirmed.</p>
     <table style="width:100%;border-collapse:collapse;margin:18px 0;background:#f7faf8;border:1px solid #d9e2de;">
       <tr><td style="padding:10px 14px;font-weight:600;border-bottom:1px solid #e1e8e4;">Roll Number</td><td style="padding:10px 14px;font-family:monospace;font-weight:700;border-bottom:1px solid #e1e8e4;">${escapeHtml(params.rollNumber)}</td></tr>
       <tr><td style="padding:10px 14px;font-weight:600;border-bottom:1px solid #e1e8e4;">Assessment Type</td><td style="padding:10px 14px;border-bottom:1px solid #e1e8e4;">${escapeHtml(params.assessmentType)}</td></tr>
       <tr><td style="padding:10px 14px;font-weight:600;border-bottom:1px solid #e1e8e4;">Examination Date</td><td style="padding:10px 14px;border-bottom:1px solid #e1e8e4;">${escapeHtml(formattedDate)}</td></tr>
       <tr><td style="padding:10px 14px;font-weight:600;">Examination Window</td><td style="padding:10px 14px;">${escapeHtml(windowLabel)}</td></tr>
     </table>
     <p style="padding:12px 14px;background:#fef9ec;border-left:3px solid #c2a03c;font-size:13px;">
       <strong>Individual Timing Notice:</strong> Your individual examination time slot will be communicated after registration closes. Keep your roll number handy to check your status and download your Hall Ticket once published.
     </p>`
  );

  return {
    to: params.to,
    subject,
    text,
    html,
    recipientRole: "candidate",
    notificationType: "registration_confirmation",
    registrationId: params.registrationId,
    sessionId: params.sessionId,
  };
}

export function buildTimeAllocationEmail(params: {
  to: string;
  candidateName: string;
  rollNumber: string;
  assessmentType: AssessmentType;
  examinationDate: string;
  allocatedStartTime: string;
  allocatedEndTime: string;
  stationNumber: number | null;
  settings: AdminSettingsRecord;
  registrationId: string;
  sessionId: string;
}): EmailMessage {
  const formattedDate = formatSessionDate(params.examinationDate);
  const slotLabel = `${formatTime12h(params.allocatedStartTime)} – ${formatTime12h(params.allocatedEndTime)} IST`;
  const stationLabel = params.stationNumber ? `Examiner Station ${params.stationNumber}` : "Assigned Desk";
  const subject = "Your TCF/TEF Assessment Time Slot";

  const text = [
    `Dear ${params.candidateName},`,
    "",
    "The schedule for your upcoming Francophile French assessment has been published. Your individual time slot is below:",
    "",
    `Roll Number: ${params.rollNumber}`,
    `Assessment Type: ${params.assessmentType}`,
    `Examination Date: ${formattedDate}`,
    `Allocated Time: ${slotLabel}`,
    `Station: ${stationLabel}`,
    `Venue: ${params.settings.venue}`,
    "",
    "Instructions:",
    "- Please report 15 minutes before your allocated time slot.",
    "- Bring a printed or digital copy of your Hall Ticket and a valid photo ID.",
    `- For assistance, contact ${params.settings.contact_phone} or ${params.settings.contact_email}.`,
    "",
    "Warm regards,",
    "Francophile French",
  ].join("\n");

  const html = wrapBrandedHtml(
    "Your Assessment Time Slot",
    `<p>Dear <strong>${escapeHtml(params.candidateName)}</strong>,</p>
     <p>The assessment schedule has been published. Please find your individual examination timing below:</p>
     <table style="width:100%;border-collapse:collapse;margin:18px 0;background:#f7faf8;border:1px solid #d9e2de;">
       <tr><td style="padding:10px 14px;font-weight:600;border-bottom:1px solid #e1e8e4;">Roll Number</td><td style="padding:10px 14px;font-family:monospace;font-weight:700;border-bottom:1px solid #e1e8e4;">${escapeHtml(params.rollNumber)}</td></tr>
       <tr><td style="padding:10px 14px;font-weight:600;border-bottom:1px solid #e1e8e4;">Assessment Type</td><td style="padding:10px 14px;border-bottom:1px solid #e1e8e4;">${escapeHtml(params.assessmentType)}</td></tr>
       <tr><td style="padding:10px 14px;font-weight:600;border-bottom:1px solid #e1e8e4;">Examination Date</td><td style="padding:10px 14px;border-bottom:1px solid #e1e8e4;">${escapeHtml(formattedDate)}</td></tr>
       <tr><td style="padding:10px 14px;font-weight:600;border-bottom:1px solid #e1e8e4;">Allocated Time</td><td style="padding:10px 14px;font-weight:700;color:#095c47;border-bottom:1px solid #e1e8e4;">${escapeHtml(slotLabel)}</td></tr>
       <tr><td style="padding:10px 14px;font-weight:600;border-bottom:1px solid #e1e8e4;">Station</td><td style="padding:10px 14px;border-bottom:1px solid #e1e8e4;">${escapeHtml(stationLabel)}</td></tr>
       <tr><td style="padding:10px 14px;font-weight:600;">Venue</td><td style="padding:10px 14px;">${escapeHtml(params.settings.venue)}</td></tr>
     </table>
     <p style="font-size:13px;"><strong>Instructions:</strong> Please report 15 minutes before your slot with your downloadable Hall Ticket and a valid photo ID.</p>`
  );

  return {
    to: params.to,
    subject,
    text,
    html,
    recipientRole: "candidate",
    notificationType: "time_allocation",
    registrationId: params.registrationId,
    sessionId: params.sessionId,
  };
}

export function buildAdminAlertEmail(params: {
  notificationType:
    | "admin_new_registration"
    | "admin_milestone_5"
    | "admin_milestone_10"
    | "admin_cancellation"
    | "admin_schedule_generated";
  subject: string;
  summary: string;
  details: Record<string, string>;
  registrationId?: string | null;
  sessionId?: string | null;
}): EmailMessage {
  const rows = Object.entries(params.details)
    .map(
      ([k, v]) =>
        `<tr><td style="padding:8px 12px;font-weight:600;border-bottom:1px solid #e1e8e4;">${escapeHtml(k)}</td><td style="padding:8px 12px;border-bottom:1px solid #e1e8e4;">${escapeHtml(v)}</td></tr>`
    )
    .join("");

  const text = [
    params.subject,
    "",
    params.summary,
    "",
    ...Object.entries(params.details).map(([k, v]) => `${k}: ${v}`),
  ].join("\n");

  const html = wrapBrandedHtml(
    params.subject,
    `<p>${escapeHtml(params.summary)}</p>
     <table style="width:100%;border-collapse:collapse;margin:16px 0;background:#f7faf8;border:1px solid #d9e2de;">${rows}</table>`
  );

  return {
    to: getAdminNotificationEmail(),
    subject: params.subject,
    text,
    html,
    recipientRole: "admin",
    notificationType: params.notificationType,
    registrationId: params.registrationId ?? null,
    sessionId: params.sessionId ?? null,
  };
}
