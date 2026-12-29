import { permanentRedirect } from "next/navigation";

export default function AssessmentsRedirectPage() {
  permanentRedirect("/certificates");
}
