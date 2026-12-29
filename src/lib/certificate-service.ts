import { supabase } from "@/lib/supabase";
import { courses } from "@/data/courses";

export interface PublicCertificate {
  id: number;
  certificateNumber: string;
  studentName: string;
  courseTitle: string;
  level: string;
  issueDate: string;
  grade: string;
  status: string;
}

export async function getPublicCertificate(
  identifier: string
): Promise<PublicCertificate | null> {
  const trimmed = identifier.trim();
  if (!trimmed) return null;

  let query = supabase.from("certificates").select("*");
  if (/^\d+$/.test(trimmed)) {
    query = query.eq("id", Number(trimmed));
  } else {
    query = query.ilike("certificate_number", trimmed);
  }

  const { data: certificate, error: certError } = await query.maybeSingle();
  if (certError) {
    throw certError;
  }
  if (!certificate) return null;

  const course = courses.find((c) => c.id === certificate.course_id);
  const { data: user } = await supabase
    .from("users")
    .select("name")
    .eq("id", certificate.user_id)
    .maybeSingle();

  return {
    id: certificate.id,
    certificateNumber: certificate.certificate_number,
    studentName: user ? user.name : "Registered Student",
    courseTitle: course ? course.title : "French Language Course",
    level: course ? course.level : "",
    issueDate: certificate.issue_date,
    grade: certificate.grade,
    status: certificate.status,
  };
}
