import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { supabase } from "@/integrations/supabase/client";
import { fetchLogoAsDataUrl } from "@/lib/fiscal/invoicePdf";

const NAVY: [number, number, number] = [26, 58, 90];
const SLATE: [number, number, number] = [71, 85, 105];
const MUTED: [number, number, number] = [100, 116, 139];
const LINE: [number, number, number] = [226, 232, 240];
const ROW_ALT: [number, number, number] = [248, 250, 252];
const ACCENT: [number, number, number] = [14, 165, 233];

export type PassengerListPdfLabels = {
  documentTitle: string;
  academicYear: string;
  generatedAt: string;
  shift: string;
  driver: string;
  phone: string;
  vehicle: string;
  plate: string;
  capacity: string;
  totalPassengers: string;
  stop: string;
  pickup: string;
  dropoff: string;
  noStop: string;
  noPassengers: string;
  colIndex: string;
  colStudent: string;
  colDirection: string;
  colPresent: string;
  pageOf: string;
  directions: Record<string, string>;
  shifts: Record<string, string>;
};

export type PassengerListStopGroup = {
  stopName: string;
  position: number | null;
  address?: string | null;
  pickupTime?: string | null;
  dropoffTime?: string | null;
  passengers: Array<{
    fullName: string;
    direction: string;
  }>;
};

export type PassengerListPdfInput = {
  schoolId: string;
  routeName: string;
  shift?: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  vehiclePlate?: string | null;
  vehicleModel?: string | null;
  capacity?: number | null;
  academicYearLabel?: string | null;
  stopGroups: PassengerListStopGroup[];
  labels: PassengerListPdfLabels;
  locale?: string;
};

function logoFormatFromDataUrl(dataUrl: string): "PNG" | "JPEG" | null {
  if (dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg")) return "JPEG";
  if (dataUrl.startsWith("data:image/png")) return "PNG";
  // jsPDF support for other formats is unreliable — skip gracefully
  if (dataUrl.startsWith("data:image/")) return "PNG";
  return null;
}

function formatTime(value: string | null | undefined): string | null {
  if (!value) return null;
  return value.slice(0, 5);
}

function drawFooter(doc: jsPDF, labels: PassengerListPdfLabels, schoolName: string) {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.4);
    doc.line(14, pageHeight - 14, pageWidth - 14, pageHeight - 14);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(schoolName, 14, pageHeight - 8);
    doc.text(labels.pageOf.replace("{{page}}", String(i)).replace("{{pages}}", String(pageCount)), pageWidth - 14, pageHeight - 8, {
      align: "right",
    });
  }
}

export async function downloadPassengerListPdf(input: PassengerListPdfInput): Promise<void> {
  const { data: school } = await supabase
    .from("schools")
    .select("name, logo_url, address, nif")
    .eq("id", input.schoolId)
    .maybeSingle();

  const schoolName = school?.name?.trim() || "Escola";
  const logoDataUrl = await fetchLogoAsDataUrl(school?.logo_url ?? null);

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  let y = 14;

  // Header band
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 28, "F");
  doc.setFillColor(...ACCENT);
  doc.rect(0, 28, pageWidth, 1.2, "F");

  let logoDrawn = false;
  if (logoDataUrl) {
    try {
      const fmt = logoFormatFromDataUrl(logoDataUrl);
      if (fmt) {
        doc.addImage(logoDataUrl, fmt, marginX, 5.5, 16, 16, undefined, "FAST");
        logoDrawn = true;
      }
    } catch {
      logoDrawn = false;
    }
  }

  const headerTextX = logoDrawn ? marginX + 20 : marginX;
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(schoolName, headerTextX, 11);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const schoolMeta: string[] = [];
  if (school?.nif) schoolMeta.push(`NIF ${school.nif}`);
  if (school?.address) schoolMeta.push(school.address);
  if (schoolMeta.length) {
    doc.text(schoolMeta.join("  ·  "), headerTextX, 17, { maxWidth: contentWidth - (logoDataUrl ? 20 : 0) });
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(input.labels.documentTitle, pageWidth - marginX, 12, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(input.labels.generatedAt, pageWidth - marginX, 18, { align: "right" });

  y = 36;

  // Route title
  doc.setTextColor(...NAVY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(input.routeName, marginX, y);
  y += 6;

  if (input.academicYearLabel) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...SLATE);
    doc.text(`${input.labels.academicYear}: ${input.academicYearLabel}`, marginX, y);
    y += 5;
  }

  // Meta cards
  const metaItems: Array<{ label: string; value: string }> = [];
  if (input.shift) {
    metaItems.push({
      label: input.labels.shift,
      value: input.labels.shifts[input.shift] ?? input.shift,
    });
  }
  if (input.driverName) metaItems.push({ label: input.labels.driver, value: input.driverName });
  if (input.driverPhone) metaItems.push({ label: input.labels.phone, value: input.driverPhone });
  if (input.vehicleModel || input.vehiclePlate) {
    const vehicle = [input.vehicleModel, input.vehiclePlate].filter(Boolean).join(" · ");
    metaItems.push({ label: input.labels.vehicle, value: vehicle });
  }

  const totalPassengers = input.stopGroups.reduce((sum, g) => sum + g.passengers.length, 0);
  metaItems.push({
    label: input.labels.totalPassengers,
    value:
      input.capacity != null
        ? `${totalPassengers} / ${input.capacity}`
        : String(totalPassengers),
  });

  y += 2;
  const cardH = 14;
  const gap = 2.5;
  const cols = Math.min(4, Math.max(2, metaItems.length));
  const cardW = (contentWidth - gap * (cols - 1)) / cols;

  metaItems.forEach((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = marginX + col * (cardW + gap);
    const cy = y + row * (cardH + gap);

    doc.setFillColor(...ROW_ALT);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, cy, cardW, cardH, 1.5, 1.5, "FD");

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text(item.label.toUpperCase(), x + 2.5, cy + 4.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...NAVY);
    doc.text(item.value, x + 2.5, cy + 10, { maxWidth: cardW - 5 });
  });

  y += Math.ceil(metaItems.length / cols) * (cardH + gap) + 4;

  // Stop groups
  for (const group of input.stopGroups) {
    if (y > 250) {
      doc.addPage();
      y = 16;
    }

    const stopTitle =
      group.position != null
        ? `${group.position}. ${group.stopName}`
        : group.stopName;

    doc.setFillColor(...NAVY);
    doc.roundedRect(marginX, y, contentWidth, 8, 1.2, 1.2, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(stopTitle, marginX + 3, y + 5.3);

    const timeBits: string[] = [];
    const pickup = formatTime(group.pickupTime);
    const dropoff = formatTime(group.dropoffTime);
    if (pickup) timeBits.push(`${input.labels.pickup} ${pickup}`);
    if (dropoff) timeBits.push(`${input.labels.dropoff} ${dropoff}`);
    if (timeBits.length) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.text(timeBits.join("  ·  "), pageWidth - marginX - 3, y + 5.3, { align: "right" });
    }
    y += 10;

    if (group.address) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(group.address, marginX + 1, y);
      y += 4;
    }

    if (group.passengers.length === 0) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(9);
      doc.setTextColor(...MUTED);
      doc.text(input.labels.noPassengers, marginX + 1, y + 3);
      y += 10;
      continue;
    }

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [[input.labels.colIndex, input.labels.colStudent, input.labels.colDirection, input.labels.colPresent]],
      body: group.passengers.map((p, i) => [
        String(i + 1),
        p.fullName,
        input.labels.directions[p.direction] ?? p.direction,
        "",
      ]),
      styles: {
        font: "helvetica",
        fontSize: 9,
        cellPadding: { top: 2.4, bottom: 2.4, left: 2.2, right: 2.2 },
        textColor: NAVY,
        lineColor: LINE,
        lineWidth: 0.2,
        valign: "middle",
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: SLATE,
        fontStyle: "bold",
        fontSize: 8,
      },
      alternateRowStyles: { fillColor: ROW_ALT },
      columnStyles: {
        0: { cellWidth: 12, halign: "center" },
        1: { cellWidth: contentWidth - 12 - 36 - 22 },
        2: { cellWidth: 36 },
        3: { cellWidth: 22, halign: "center" },
      },
      didDrawCell: (data) => {
        if (data.section === "body" && data.column.index === 3) {
          const { x, y: cy, width, height } = data.cell;
          const size = 3.6;
          const cx = x + (width - size) / 2;
          const cy2 = cy + (height - size) / 2;
          doc.setDrawColor(...MUTED);
          doc.setLineWidth(0.35);
          doc.roundedRect(cx, cy2, size, size, 0.4, 0.4, "S");
        }
      },
    });

    const lastTable = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable;
    y = (lastTable?.finalY ?? y) + 8;
  }

  drawFooter(doc, input.labels, schoolName);

  const safeRoute = input.routeName.replace(/[\\/:*?"<>|]+/g, "-").trim() || "rota";
  const dateStamp = new Date().toISOString().slice(0, 10);
  doc.save(`lista-passageiros-${safeRoute}-${dateStamp}.pdf`);
}
