import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { supabase } from "@/integrations/supabase/client";
import { fetchLogoAsDataUrl } from "@/lib/fiscal/invoicePdf";

const INK: [number, number, number] = [15, 23, 42];
const SLATE: [number, number, number] = [71, 85, 105];
const MUTED: [number, number, number] = [100, 116, 139];
const LINE: [number, number, number] = [226, 232, 240];
const SOFT: [number, number, number] = [248, 250, 252];
const ACCENT: [number, number, number] = [37, 99, 235];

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
  /** Separador aberto no clique do utilizador (antes de awaits) para evitar bloqueio de pop-ups. */
  previewWindow?: Window | null;
};

function logoFormatFromDataUrl(dataUrl: string): "PNG" | "JPEG" | null {
  if (dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg")) return "JPEG";
  if (dataUrl.startsWith("data:image/png")) return "PNG";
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
    doc.setLineWidth(0.3);
    doc.line(16, pageHeight - 12, pageWidth - 16, pageHeight - 12);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(schoolName, 16, pageHeight - 7);
    doc.text(
      labels.pageOf.replace("{{page}}", String(i)).replace("{{pages}}", String(pageCount)),
      pageWidth - 16,
      pageHeight - 7,
      { align: "right" },
    );
  }
}

function openPdfPreview(doc: jsPDF, previewWindow?: Window | null) {
  const raw = doc.output("blob");
  const blob = new Blob([raw], { type: "application/pdf" });
  const blobUrl = URL.createObjectURL(blob);

  const writePreview = (w: Window) => {
    try {
      w.document.title = "Lista de passageiros";
      w.document.body.innerHTML = `<iframe src="${blobUrl}" title="Lista de passageiros" style="position:fixed;inset:0;border:0;width:100%;height:100%"></iframe>`;
    } catch {
      w.location.href = blobUrl;
    }
  };

  if (previewWindow && !previewWindow.closed) {
    writePreview(previewWindow);
  } else {
    const w = window.open(blobUrl, "_blank", "noopener,noreferrer");
    if (!w) {
      URL.revokeObjectURL(blobUrl);
      throw new Error("Não foi possível abrir o preview. Permita pop-ups para este site.");
    }
  }

  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 120_000);
}

/** Gera a lista de passageiros e abre preview noutro separador (sem download). */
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
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;

  let y = 16;

  // Logo + school (light header)
  let logoDrawn = false;
  if (logoDataUrl) {
    try {
      const fmt = logoFormatFromDataUrl(logoDataUrl);
      if (fmt) {
        doc.addImage(logoDataUrl, fmt, marginX, y, 14, 14, undefined, "FAST");
        logoDrawn = true;
      }
    } catch {
      logoDrawn = false;
    }
  }

  const headerTextX = logoDrawn ? marginX + 18 : marginX;
  doc.setTextColor(...INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(schoolName, headerTextX, y + 5.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  const schoolMeta: string[] = [];
  if (school?.nif) schoolMeta.push(`NIF ${school.nif}`);
  if (school?.address) schoolMeta.push(school.address);
  if (schoolMeta.length) {
    doc.text(schoolMeta.join("  ·  "), headerTextX, y + 11, {
      maxWidth: contentWidth - (logoDrawn ? 18 : 0) - 40,
    });
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...ACCENT);
  doc.text(input.labels.documentTitle, pageWidth - marginX, y + 5.5, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text(input.labels.generatedAt, pageWidth - marginX, y + 11, { align: "right" });

  y += 20;
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.4);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 8;

  // Route title
  doc.setTextColor(...INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(input.routeName, marginX, y);
  y += 6;

  if (input.academicYearLabel) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...SLATE);
    doc.text(`${input.labels.academicYear}: ${input.academicYearLabel}`, marginX, y);
    y += 5;
  }

  // Compact meta row (no heavy cards)
  const metaBits: string[] = [];
  if (input.shift) {
    metaBits.push(`${input.labels.shift}: ${input.labels.shifts[input.shift] ?? input.shift}`);
  }
  if (input.driverName) {
    metaBits.push(
      `${input.labels.driver}: ${input.driverName}${input.driverPhone ? ` (${input.driverPhone})` : ""}`,
    );
  }
  if (input.vehicleModel || input.vehiclePlate) {
    metaBits.push(
      `${input.labels.vehicle}: ${[input.vehicleModel, input.vehiclePlate].filter(Boolean).join(" · ")}`,
    );
  }
  const totalPassengers = input.stopGroups.reduce((sum, g) => sum + g.passengers.length, 0);
  metaBits.push(
    input.capacity != null
      ? `${input.labels.totalPassengers}: ${totalPassengers} / ${input.capacity}`
      : `${input.labels.totalPassengers}: ${totalPassengers}`,
  );

  y += 2;
  doc.setFillColor(...SOFT);
  doc.roundedRect(marginX, y, contentWidth, 10, 2, 2, "F");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...SLATE);
  doc.text(metaBits.join("   ·   "), marginX + 3.5, y + 6.2, { maxWidth: contentWidth - 7 });
  y += 16;

  // Stop groups
  for (const group of input.stopGroups) {
    if (y > 255) {
      doc.addPage();
      y = 16;
    }

    const stopTitle =
      group.position != null ? `${group.position}. ${group.stopName}` : group.stopName;

    // Soft stop header
    doc.setFillColor(...SOFT);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, y, contentWidth, 9, 2, 2, "FD");

    doc.setDrawColor(...ACCENT);
    doc.setLineWidth(1.2);
    doc.line(marginX + 1, y + 1.5, marginX + 1, y + 7.5);

    doc.setTextColor(...INK);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(stopTitle, marginX + 5, y + 5.8);

    const timeBits: string[] = [];
    const pickup = formatTime(group.pickupTime);
    const dropoff = formatTime(group.dropoffTime);
    if (pickup) timeBits.push(`${input.labels.pickup} ${pickup}`);
    if (dropoff) timeBits.push(`${input.labels.dropoff} ${dropoff}`);
    if (timeBits.length) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(timeBits.join("  ·  "), pageWidth - marginX - 3, y + 5.8, { align: "right" });
    }
    y += 12;

    if (group.address) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(group.address, marginX + 1, y);
      y += 4.5;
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
        fontSize: 9.5,
        cellPadding: { top: 2.8, bottom: 2.8, left: 2.4, right: 2.4 },
        textColor: INK,
        lineColor: LINE,
        lineWidth: 0.15,
        valign: "middle",
      },
      headStyles: {
        fillColor: [255, 255, 255],
        textColor: MUTED,
        fontStyle: "bold",
        fontSize: 8,
        lineWidth: { bottom: 0.4, top: 0, left: 0, right: 0 },
        lineColor: LINE,
      },
      bodyStyles: {
        fillColor: [255, 255, 255],
      },
      alternateRowStyles: { fillColor: SOFT },
      columnStyles: {
        0: { cellWidth: 11, halign: "center", textColor: MUTED },
        1: { cellWidth: contentWidth - 11 - 34 - 20 },
        2: { cellWidth: 34, textColor: SLATE },
        3: { cellWidth: 20, halign: "center" },
      },
      didDrawCell: (data) => {
        if (data.section === "body" && data.column.index === 3) {
          const { x, y: cy, width, height } = data.cell;
          const size = 4;
          const cx = x + (width - size) / 2;
          const cy2 = cy + (height - size) / 2;
          doc.setDrawColor(...MUTED);
          doc.setLineWidth(0.4);
          doc.roundedRect(cx, cy2, size, size, 0.6, 0.6, "S");
        }
      },
    });

    const lastTable = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable;
    y = (lastTable?.finalY ?? y) + 9;
  }

  drawFooter(doc, input.labels, schoolName);
  openPdfPreview(doc, input.previewWindow);
}
