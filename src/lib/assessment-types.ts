export type AssessmentType = "TCF" | "TEF";
export type SessionRegistrationStatus = "Open" | "Full" | "Closed" | "Cancelled";
export type AllocationStatus = "Pending" | "Generated";
export type PublicationStatus = "Unpublished" | "Published";
export type CandidateRegistrationStatus = "Confirmed" | "Cancelled";
export type AllocationStrategy = "sequential" | "parallel";

export type NotificationStatus =
  | "Confirmation Pending"
  | "Confirmation Sent"
  | "Allocation Pending"
  | "Allocation Sent"
  | "Failed";

export type NotificationType =
  | "registration_confirmation"
  | "time_allocation"
  | "admin_new_registration"
  | "admin_milestone_5"
  | "admin_milestone_10"
  | "admin_cancellation"
  | "admin_schedule_generated";

export interface CandidateRecord {
  id: string;
  full_name: string;
  mobile_number: string;
  email: string;
  created_at: string;
  updated_at: string;
}

export interface ExaminationSessionRecord {
  id: string;
  examination_date: string; // YYYY-MM-DD (IST)
  start_time: string; // HH:mm (24h, IST)
  end_time: string; // HH:mm (24h, IST)
  maximum_capacity: number;
  registration_status: SessionRegistrationStatus;
  allocation_status: AllocationStatus;
  publication_status: PublicationStatus;
  next_roll_sequence: number;
  created_at: string;
  updated_at: string;
}

export interface RegistrationRecord {
  id: string;
  candidate_id: string;
  examination_session_id: string;
  roll_number: string;
  assessment_type: AssessmentType;
  registration_status: CandidateRegistrationStatus;
  allocated_start_time: string | null; // HH:mm (24h, IST)
  allocated_end_time: string | null; // HH:mm (24h, IST)
  station_number: number | null;
  notification_status: NotificationStatus;
  registered_at: string;
  cancelled_at: string | null;
  updated_at: string;
}

export interface RegistrationWithCandidate extends RegistrationRecord {
  candidate: CandidateRecord;
}

export interface AdminSettingsRecord {
  id: number;
  assessment_duration: number; // minutes
  buffer_duration: number; // minutes
  number_of_stations: number;
  registration_capacity: number;
  examination_start_time: string; // HH:mm
  examination_end_time: string; // HH:mm
  allocation_strategy: AllocationStrategy;
  automatic_allocation: boolean;
  automatic_publication: boolean;
  venue: string;
  contact_email: string;
  contact_phone: string;
  updated_at: string;
}

export interface NotificationLogRecord {
  id: string;
  registration_id: string | null;
  examination_session_id: string | null;
  recipient_email: string;
  recipient_role: "candidate" | "admin";
  notification_type: NotificationType;
  subject: string;
  body_text: string;
  delivery_status: "sent" | "logged" | "failed";
  provider: string;
  error_message: string | null;
  created_at: string;
}

export interface PublicSessionSummary {
  id: string;
  examinationDate: string;
  formattedDate: string;
  startTime: string;
  endTime: string;
  windowLabel: string;
  maximumCapacity: number;
  registeredCount: number;
  remainingSeats: number;
  registrationStatus: SessionRegistrationStatus;
  allocationStatus: AllocationStatus;
  publicationStatus: PublicationStatus;
}

export interface PublicConfirmationDTO {
  candidateName: string;
  rollNumber: string;
  assessmentType: AssessmentType;
  examinationDate: string;
  formattedDate: string;
  windowLabel: string;
  registrationStatus: CandidateRegistrationStatus;
  sessionStatus: SessionRegistrationStatus;
  message: string;
}

export interface CandidateLookupDTO {
  candidateName: string;
  rollNumber: string;
  assessmentType: AssessmentType;
  examinationDate: string;
  formattedDate: string;
  windowLabel: string;
  registrationStatus: CandidateRegistrationStatus;
  sessionStatus: SessionRegistrationStatus;
  publicationStatus: PublicationStatus;
  timeSlot: {
    startTime: string;
    endTime: string;
    label: string;
    stationNumber: number | null;
  } | null;
  hallTicketAvailable: boolean;
  message: string;
}

export interface AssessmentDbSchema {
  candidates: CandidateRecord[];
  examination_sessions: ExaminationSessionRecord[];
  registrations: RegistrationRecord[];
  admin_settings: AdminSettingsRecord;
  assessment_notifications: NotificationLogRecord[];
}

export const DEFAULT_VENUE =
  "Francophile French, G.S Towers, 403, Himayat Nagar Rd, AP State Housing Board, Himayatnagar, Hyderabad, Telangana 500029";

export const DEFAULT_CONTACT_EMAIL = "info@francophilefrench.com";
export const DEFAULT_CONTACT_PHONE = "+91 9000-266-171";

export const DEFAULT_ADMIN_SETTINGS: AdminSettingsRecord = {
  id: 1,
  assessment_duration: 15,
  buffer_duration: 0,
  number_of_stations: 1,
  registration_capacity: 10,
  examination_start_time: "12:00",
  examination_end_time: "15:00",
  allocation_strategy: "sequential",
  automatic_allocation: true,
  automatic_publication: false,
  venue: DEFAULT_VENUE,
  contact_email: DEFAULT_CONTACT_EMAIL,
  contact_phone: DEFAULT_CONTACT_PHONE,
  updated_at: new Date(0).toISOString(),
};

export const COUNTRY_CODES = [
  { code: "+91", label: "IN +91" },
  { code: "+1", label: "CA/US +1" },
  { code: "+33", label: "FR +33" },
  { code: "+44", label: "UK +44" },
  { code: "+971", label: "UAE +971" },
  { code: "+61", label: "AU +61" },
  { code: "+65", label: "SG +65" },
] as const;

export class AssessmentError extends Error {
  status: number;
  code: string;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "AssessmentError";
    this.code = code;
    this.status = status;
  }
}
