import fs from "fs";
import path from "path";
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";

const VENUE_MAPS_URL = "https://maps.app.goo.gl/ELAgR7YXq4oJRcdK6";
import {
  formatIstDateTime,
  formatSessionDate,
  formatTime12h,
  getNowIstTimestamp,
} from "./assessment-dates";
import {
  AdminSettingsRecord,
  ExaminationSessionRecord,
  RegistrationWithCandidate,
} from "./assessment-types";

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function generateHallTicketPdf(params: {
  registration: RegistrationWithCandidate;
  session: ExaminationSessionRecord;
  settings: AdminSettingsRecord;
}): Promise<Uint8Array> {
  const { registration, session, settings } = params;

  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // A4 portrait
  const { width, height } = page.getSize();

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontSerif = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);

  const emerald = rgb(0.035, 0.36, 0.278); // #095c47
  const gold = rgb(0.76, 0.627, 0.235); // #c2a03c
  const charcoal = rgb(0.06, 0.14, 0.12);
  const muted = rgb(0.35, 0.43, 0.4);
  const softBg = rgb(0.957, 0.973, 0.965);
  const border = rgb(0.84, 0.89, 0.86);
  const blue = rgb(0, 0.137, 0.584);
  const red = rgb(0.929, 0.161, 0.224);

  // Outer card frame
  page.drawRectangle({
    x: 34,
    y: 40,
    width: width - 68,
    height: height - 80,
    borderColor: border,
    borderWidth: 1.5,
    color: rgb(1, 1, 1),
  });

  // French tricolour top stripe
  const stripeW = (width - 68) / 3;
  page.drawRectangle({ x: 34, y: height - 48, width: stripeW, height: 8, color: blue });
  page.drawRectangle({ x: 34 + stripeW, y: height - 48, width: stripeW, height: 8, color: rgb(1, 1, 1) });
  page.drawRectangle({ x: 34 + stripeW * 2, y: height - 48, width: stripeW, height: 8, color: red });

  // White Logo Header Band
  page.drawRectangle({
    x: 34,
    y: height - 118,
    width: width - 68,
    height: 70,
    color: rgb(1, 1, 1),
  });

  const logoPath = path.join(process.cwd(), "public", "logo-hallticket.png");
  if (fs.existsSync(logoPath)) {
    const logoBytes = fs.readFileSync(logoPath);
    const logoImage = await pdfDoc.embedPng(logoBytes);
    const logoHeight = 40;
    const logoWidth = (logoImage.width / logoImage.height) * logoHeight;
    page.drawImage(logoImage, {
      x: 60,
      y: height - 103,
      width: logoWidth,
      height: logoHeight,
    });
  } else {
    page.drawText("FRANCOPHILE FRENCH", {
      x: 60,
      y: height - 92,
      size: 20,
      font: fontSerif,
      color: emerald,
    });
  }

  // Branded Emerald Subtitle Strip
  page.drawRectangle({
    x: 34,
    y: height - 148,
    width: width - 68,
    height: 30,
    color: emerald,
  });
  const subtitle = `${registration.assessment_type} PRACTICE ASSESSMENT — OFFICIAL HALL TICKET`;
  const subtitleWidth = fontBold.widthOfTextAtSize(subtitle, 9.5);
  page.drawText(subtitle, {
    x: (width - subtitleWidth) / 2,
    y: height - 136,
    size: 9.5,
    font: fontBold,
    color: gold,
  });

  // Roll Number Highlight Box
  page.drawRectangle({
    x: 60,
    y: height - 224,
    width: width - 120,
    height: 54,
    color: softBg,
    borderColor: gold,
    borderWidth: 1.2,
  });
  page.drawText("EXAMINATION ROLL NUMBER", {
    x: 76,
    y: height - 190,
    size: 8.5,
    font: fontBold,
    color: muted,
  });
  page.drawText(registration.roll_number, {
    x: 76,
    y: height - 213,
    size: 20,
    font: fontBold,
    color: emerald,
  });
  page.drawText(`STATUS: ${registration.registration_status.toUpperCase()}`, {
    x: width - 205,
    y: height - 203,
    size: 10,
    font: fontBold,
    color: emerald,
  });

  // Candidate & Session Details Grid
  const formattedDate = formatSessionDate(session.examination_date);
  const slotText =
    registration.allocated_start_time && registration.allocated_end_time
      ? `${formatTime12h(registration.allocated_start_time)} – ${formatTime12h(registration.allocated_end_time)} IST`
      : "Pending Allocation";
  const stationText = registration.station_number
    ? `Examiner Station ${registration.station_number}`
    : "To Be Assigned";

  const rows: Array<[string, string]> = [
    ["Candidate Name", registration.candidate.full_name],
    ["Assessment Type", `${registration.assessment_type} Practice Test`],
    ["Examination Date", formattedDate],
    ["Allocated Time Slot", slotText],
    ["Examiner / Station", stationText],
    ["Mobile Number", registration.candidate.mobile_number],
    ["Email Address", registration.candidate.email],
  ];

  let y = height - 252;
  page.drawText("CANDIDATE & SCHEDULE DETAILS", {
    x: 60,
    y,
    size: 10,
    font: fontBold,
    color: emerald,
  });
  y -= 10;
  page.drawLine({
    start: { x: 60, y },
    end: { x: width - 60, y },
    thickness: 1,
    color: gold,
  });

  y -= 22;
  for (const [label, value] of rows) {
    page.drawText(label.toUpperCase(), {
      x: 60,
      y,
      size: 8.5,
      font: fontBold,
      color: muted,
    });
    page.drawText(value, {
      x: 225,
      y,
      size: 10.5,
      font: label === "Allocated Time Slot" || label === "Candidate Name" ? fontBold : fontRegular,
      color: label === "Allocated Time Slot" ? emerald : charcoal,
    });
    y -= 9;
    page.drawLine({
      start: { x: 60, y },
      end: { x: width - 60, y },
      thickness: 0.5,
      color: border,
    });
    y -= 19;
  }

  // Venue Box
  y -= 8;
  page.drawText("EXAMINATION VENUE", {
    x: 60,
    y,
    size: 10,
    font: fontBold,
    color: emerald,
  });
  y -= 10;
  const venueLines = wrapText(settings.venue, 82);
  const venueBoxHeight = venueLines.length * 14 + 38;
  page.drawRectangle({
    x: 60,
    y: y - venueBoxHeight,
    width: width - 120,
    height: venueBoxHeight,
    color: softBg,
    borderColor: border,
    borderWidth: 1,
  });
  let vy = y - 16;
  for (const line of venueLines) {
    page.drawText(line, { x: 74, y: vy, size: 9.8, font: fontRegular, color: charcoal });
    vy -= 14;
  }

  // Clickable Google Maps Link Annotation
  const mapLabel = `Open in Google Maps: ${VENUE_MAPS_URL}`;
  const mapY = vy - 6;
  const mapFontSize = 9;
  const mapLabelWidth = fontBold.widthOfTextAtSize(mapLabel, mapFontSize);
  page.drawText(mapLabel, {
    x: 74,
    y: mapY,
    size: mapFontSize,
    font: fontBold,
    color: emerald,
  });
  page.drawLine({
    start: { x: 74, y: mapY - 1.5 },
    end: { x: 74 + mapLabelWidth, y: mapY - 1.5 },
    thickness: 0.7,
    color: emerald,
  });
  const linkAnnot = pdfDoc.context.obj({
    Type: "Annot",
    Subtype: "Link",
    Rect: [74, mapY - 3, 74 + mapLabelWidth, mapY + mapFontSize + 2],
    Border: [0, 0, 0],
    A: {
      Type: "Action",
      S: "URI",
      URI: PDFString.of(VENUE_MAPS_URL),
    },
  });
  const linkRef = pdfDoc.context.register(linkAnnot);
  const existingAnnots = page.node.lookup(PDFName.of("Annots"));
  if (existingAnnots && "push" in existingAnnots && typeof existingAnnots.push === "function") {
    existingAnnots.push(linkRef);
  } else {
    page.node.set(PDFName.of("Annots"), pdfDoc.context.obj([linkRef]));
  }

  // Instructions (kept strictly above the footer bar y=92)
  y = Math.min(vy - 24, y - venueBoxHeight - 24);
  page.drawText("INSTRUCTIONS FOR CANDIDATES", {
    x: 60,
    y,
    size: 10,
    font: fontBold,
    color: emerald,
  });
  y -= 9;
  page.drawLine({
    start: { x: 60, y },
    end: { x: width - 60, y },
    thickness: 1,
    color: gold,
  });
  y -= 17;

  const instructions = [
    "1. Please report at least 15 minutes before your allocated examination time slot.",
    "2. Carry a printed or digital copy of this Hall Ticket along with a valid government photo ID.",
    "3. Only the candidate whose name and roll number appear above may take the assessment.",
    "4. Late arrivals beyond the allocated start time may forfeit their slot for that Saturday.",
    "5. Electronic devices, dictionaries, and reference notes are not permitted during the test.",
    "6. For rescheduling or assistance, contact admissions before the examination day.",
  ];
  for (const inst of instructions) {
    for (const line of wrapText(inst, 95)) {
      if (y < 108) break;
      page.drawText(line, { x: 60, y, size: 9, font: fontRegular, color: charcoal });
      y -= 13.5;
    }
    y -= 2.5;
  }

  // Contact Footer Bar
  page.drawRectangle({
    x: 34,
    y: 40,
    width: width - 68,
    height: 52,
    color: softBg,
    borderColor: border,
    borderWidth: 0.5,
  });
  page.drawText(`Contact Helpdesk: ${settings.contact_phone}   |   ${settings.contact_email}`, {
    x: 60,
    y: 71,
    size: 9.2,
    font: fontBold,
    color: emerald,
  });
  page.drawText(
    `Issued: ${formatIstDateTime(getNowIstTimestamp())}   |   All times are in Indian Standard Time (Asia/Kolkata).`,
    {
      x: 60,
      y: 54,
      size: 8.2,
      font: fontRegular,
      color: muted,
    }
  );

  return await pdfDoc.save();
}
