import type { Lead } from "@/model";
import {
  buildCsvContent,
  buildExportRows,
  computeExportSummary,
  estimateRowHeight,
  EXPORT_COLUMNS,
  filterAuditedLeads,
  type ExportRowData,
} from "@/utils/export-utils";

const PALETTE = {
  navyDark: "FF172033",
  navyHeader: "FF22304B",
  accentCoral: "FFF45D40",
  accentSoft: "FFFFEFEA",
  surfaceLight: "FFF7F9FC",
  surfaceWhite: "FFFFFFFF",
  footerFill: "FFEEF2F7",
  cardBorder: "FFD7DEE8",
  cellBorder: "FFE3E8EF",
  textDark: "FF1B2433",
  textMuted: "FF5C6678",
  linkBlue: "FF1D4ED8",
  redBg: "FFFEECEC",
  redText: "FFC53030",
  orangeBg: "FFFFF3E6",
  orangeText: "FFC05621",
  amberBg: "FFFFF9E6",
  amberText: "FF975A16",
  greenBg: "FFE8F8F1",
  greenText: "FF18794E",
  grayBg: "FFF1F3F6",
  grayText: "FF4A5568",
  blueBg: "FFEBF3FF",
  blueText: "FF1E40AF",
};

function scoreStyle(score: number | null) {
  if (score === null) return { bg: PALETTE.grayBg, fg: PALETTE.grayText };
  if (score < 25) return { bg: PALETTE.redBg, fg: PALETTE.redText };
  if (score < 45) return { bg: PALETTE.orangeBg, fg: PALETTE.orangeText };
  if (score < 60) return { bg: PALETTE.amberBg, fg: PALETTE.amberText };
  return { bg: PALETTE.greenBg, fg: PALETTE.greenText };
}

function statusStyle(status: string) {
  const s = status.toLowerCase();
  if (s === "qualified") return { bg: PALETTE.greenBg, fg: PALETTE.greenText };
  if (s === "worth pitching" || s === "pitch") return { bg: PALETTE.amberBg, fg: PALETTE.amberText };
  if (s === "healthy") return { bg: PALETTE.blueBg, fg: PALETTE.blueText };
  if (s === "uncertain") return { bg: PALETTE.orangeBg, fg: PALETTE.orangeText };
  return { bg: PALETTE.grayBg, fg: PALETTE.grayText };
}

function thinBorder(color = PALETTE.cellBorder) {
  return {
    top: { style: "thin" as const, color: { argb: color } },
    left: { style: "thin" as const, color: { argb: color } },
    bottom: { style: "thin" as const, color: { argb: color } },
    right: { style: "thin" as const, color: { argb: color } },
  };
}

function colLetter(index1Based: number): string {
  let n = index1Based;
  let result = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export async function download(
  leads: Lead[],
  xlsx: boolean,
  label = "Lead Report",
  includeFailed = false,
): Promise<{ exportedCount: number; excludedFailedCount: number }> {
  const { leads: targetLeads, excludedFailedCount } = filterAuditedLeads(
    leads,
    includeFailed,
  );
  const rows = buildExportRows(targetLeads, includeFailed);
  const stamp = new Date().toISOString().slice(0, 10);
  const safeSlug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  const filenameBase = safeSlug ? `leadscope-${safeSlug}-${stamp}` : `leadscope-leads-${stamp}`;

  if (!xlsx) {
    const blob = new Blob([buildCsvContent(rows)], {
      type: "text/csv;charset=utf-8",
    });
    triggerDownload(blob, `${filenameBase}.csv`);
    return { exportedCount: rows.length, excludedFailedCount };
  }

  const ExcelJS = await import("exceljs");
  const book = new ExcelJS.Workbook();
  book.creator = "Leadscope";
  book.company = "Leadscope SEO Lead Explorer";
  book.created = new Date();
  book.modified = new Date();

  const summary = computeExportSummary(rows);
  const totalCols = EXPORT_COLUMNS.length;
  const lastCol = colLetter(totalCols);

  // =========================================================================
  // SHEET 1: LEADS & CONTACTS
  // =========================================================================
  const sheet = book.addWorksheet("Leads & Contacts", {
    properties: { tabColor: { argb: PALETTE.accentCoral } },
    views: [{ state: "frozen", ySplit: 7, xSplit: 2, showGridLines: true }],
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 },
    },
  });

  // Headline banner (Row 1 & Row 2)
  sheet.mergeCells(`A1:${lastCol}1`);
  const titleCell = sheet.getCell("A1");
  titleCell.value = "LEADSCOPE  |  E-COMMERCE & SEO LEAD EXPORT";
  titleCell.font = { name: "Calibri", size: 17, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PALETTE.navyDark } };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(1).height = 38;

  sheet.mergeCells(`A2:${lastCol}2`);
  const subtitleCell = sheet.getCell("A2");
  const formattedDate = new Date().toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const hasSample = targetLeads.some((l) => l.domain.endsWith(".example"));
  const failedNote =
    excludedFailedCount > 0
      ? `  •  ${excludedFailedCount} failed row${excludedFailedCount === 1 ? "" : "s"} excluded`
      : "";
  subtitleCell.value = `${label}  •  ${summary.total} ${summary.total === 1 ? "Business" : "Businesses"}  •  Generated ${formattedDate}${failedNote}${
    hasSample ? "  •  Includes illustrative .example sample data" : ""
  }`;
  subtitleCell.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FFD1D8E6" } };
  subtitleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PALETTE.navyDark } };
  subtitleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  subtitleCell.border = {
    bottom: { style: "thick", color: { argb: PALETTE.accentCoral } },
  };
  sheet.getRow(2).height = 24;

  // Spacer Row 3
  sheet.getRow(3).height = 10;

  // Executive KPI Summary Cards (Rows 4-5)
  const kpis = [
    { start: 1, end: 2, label: "TOTAL LEADS", value: summary.total, numFmt: "#,##0", accent: PALETTE.navyHeader },
    { start: 3, end: 4, label: "EMAILS FOUND", value: summary.withEmail, numFmt: "#,##0", accent: PALETTE.linkBlue },
    { start: 5, end: 6, label: "PHONES FOUND", value: summary.withPhone, numFmt: "#,##0", accent: "FF0F766E" },
    { start: 7, end: 8, label: "SOCIAL PROFILES", value: summary.withSocials, numFmt: "#,##0", accent: "FF7C3AED" },
    {
      start: 9,
      end: 10,
      label: "AVG. SEO SCORE",
      value: summary.avgScore !== null ? summary.avgScore : "N/A",
      numFmt: summary.avgScore !== null ? '0.0" / 100"' : "@",
      accent: "FF18794E",
    },
    { start: 11, end: 12, label: "CRITICAL ISSUES", value: summary.totalCritical, numFmt: "#,##0", accent: PALETTE.accentCoral },
  ];

  sheet.getRow(4).height = 18;
  sheet.getRow(5).height = 28;
  for (const kpi of kpis) {
    const s = colLetter(kpi.start);
    const e = colLetter(kpi.end);
    sheet.mergeCells(`${s}4:${e}4`);
    sheet.mergeCells(`${s}5:${e}5`);
    const labelCell = sheet.getCell(`${s}4`);
    labelCell.value = kpi.label;
    labelCell.font = { name: "Calibri", size: 8.5, bold: true, color: { argb: PALETTE.textMuted } };
    labelCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PALETTE.surfaceLight } };
    labelCell.alignment = { vertical: "bottom", horizontal: "center" };
    labelCell.border = {
      top: { style: "medium", color: { argb: kpi.accent } },
      left: { style: "thin", color: { argb: PALETTE.cardBorder } },
      right: { style: "thin", color: { argb: PALETTE.cardBorder } },
    };

    const valCell = sheet.getCell(`${s}5`);
    valCell.value = kpi.value;
    valCell.numFmt = kpi.numFmt;
    valCell.font = { name: "Calibri", size: 15, bold: true, color: { argb: kpi.accent } };
    valCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PALETTE.surfaceLight } };
    valCell.alignment = { vertical: "middle", horizontal: "center" };
    valCell.border = {
      bottom: { style: "thin", color: { argb: PALETTE.cardBorder } },
      left: { style: "thin", color: { argb: PALETTE.cardBorder } },
      right: { style: "thin", color: { argb: PALETTE.cardBorder } },
    };
  }

  // Spacer Row 6
  sheet.getRow(6).height = 12;

  // Table Header Row (Row 7)
  const headerRow = sheet.getRow(7);
  headerRow.height = 32;
  EXPORT_COLUMNS.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = col.header;
    cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PALETTE.navyHeader } };
    cell.alignment = {
      vertical: "middle",
      horizontal: col.align || "left",
      wrapText: true,
    };
    cell.border = {
      top: { style: "thin", color: { argb: PALETTE.navyDark } },
      left: { style: "thin", color: { argb: "FF344566" } },
      right: { style: "thin", color: { argb: "FF344566" } },
      bottom: { style: "medium", color: { argb: PALETTE.accentCoral } },
    };
  });

  // Enable AutoFilter on header row
  sheet.autoFilter = {
    from: { row: 7, column: 1 },
    to: { row: 7 + rows.length, column: totalCols },
  };

  // Data Rows
  const maxLengths = EXPORT_COLUMNS.map((c) => c.header.length + 2);
  rows.forEach((rowData: ExportRowData, rIdx: number) => {
    const excelRowNum = 8 + rIdx;
    const excelRow = sheet.getRow(excelRowNum);
    const isAlt = rIdx % 2 === 1;
    const baseBg = isAlt ? PALETTE.surfaceLight : PALETTE.surfaceWhite;

    excelRow.height = estimateRowHeight(rowData);

    EXPORT_COLUMNS.forEach((col, cIdx) => {
      const cell = excelRow.getCell(cIdx + 1);
      const rawVal = rowData[col.key];
      const strVal = rawVal === null || rawVal === undefined ? "" : String(rawVal);

      if (strVal && col.key !== "issues" && col.key !== "pages") {
        const longestLine = Math.max(...strVal.split("\n").map((line) => line.length));
        maxLengths[cIdx] = Math.max(maxLengths[cIdx], longestLine + 3);
      }

      // Clickable hyperlinks for Website, single Email, and single Social URLs
      const isSingleHttp =
        ["website", "instagram", "facebook", "linkedin", "x", "youtube", "tiktok", "pinterest"].includes(
          col.key,
        ) &&
        /^https?:\/\//i.test(strVal) &&
        !strVal.includes("\n");
      const isSingleEmail =
        col.key === "email" &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(strVal);

      if (isSingleHttp) {
        cell.value = { text: strVal, hyperlink: strVal };
        cell.font = {
          name: "Calibri",
          size: 9.5,
          color: { argb: PALETTE.linkBlue },
          underline: true,
        };
      } else if (isSingleEmail) {
        cell.value = { text: strVal, hyperlink: `mailto:${strVal}` };
        cell.font = {
          name: "Calibri",
          size: 9.5,
          color: { argb: PALETTE.linkBlue },
          underline: true,
        };
      } else if (rawVal === null || rawVal === undefined || rawVal === "") {
        cell.value = "-";
        cell.font = { name: "Calibri", size: 9.5, color: { argb: "FF9AA5B4" } };
      } else {
        cell.value = rawVal;
        cell.font = {
          name: "Calibri",
          size: 9.5,
          bold: col.key === "businessName" || col.key === "score" || col.key === "critical",
          color: { argb: PALETTE.textDark },
        };
      }

      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: baseBg } };
      cell.alignment = {
        vertical: "middle",
        horizontal: col.align || "left",
        wrapText: Boolean(col.wrap),
      };
      cell.border = thinBorder(PALETTE.cellBorder);

      // Conditional styling for SEO score
      if (col.key === "score") {
        const st = scoreStyle(rowData.score);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: st.bg } };
        cell.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: st.fg } };
        if (rowData.score !== null) cell.numFmt = "0";
      }

      // Conditional styling for Status badge
      if (col.key === "status") {
        const st = rowData.status.startsWith("Failed")
          ? { bg: PALETTE.redBg, fg: PALETTE.redText }
          : statusStyle(rowData.status);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: st.bg } };
        cell.font = { name: "Calibri", size: 9, bold: true, color: { argb: st.fg } };
      }

      // Highlight critical issue count
      if (col.key === "critical" && rowData.critical >= 2) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PALETTE.redBg } };
        cell.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: PALETTE.redText } };
      }

      // Numeric formatting for metrics & category scores
      if (
        ["crawlability", "onPageSeo", "technical", "structuredData"].includes(col.key) &&
        typeof rawVal === "number"
      ) {
        cell.numFmt = '0"%"';
      }
      if (["backlinks", "referringDomains", "domainRank"].includes(col.key) && typeof rawVal === "number") {
        cell.numFmt = "#,##0";
      }
      if (col.key === "spamScore" && typeof rawVal === "number") {
        cell.numFmt = "0";
      }
    });
  });

  // Totals / Summary Footer Row
  const footerRowNum = 8 + rows.length;
  const footerRow = sheet.getRow(footerRowNum);
  footerRow.height = 26;
  const scoreColIdx = EXPORT_COLUMNS.findIndex((c) => c.key === "score") + 1;
  const critColIdx = EXPORT_COLUMNS.findIndex((c) => c.key === "critical") + 1;
  const scoreL = colLetter(scoreColIdx);
  const critL = colLetter(critColIdx);

  for (let c = 1; c <= totalCols; c++) {
    const cell = footerRow.getCell(c);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PALETTE.footerFill } };
    cell.border = {
      top: { style: "medium", color: { argb: PALETTE.navyHeader } },
      bottom: { style: "double", color: { argb: PALETTE.navyHeader } },
      left: { style: "thin", color: { argb: PALETTE.cardBorder } },
      right: { style: "thin", color: { argb: PALETTE.cardBorder } },
    };
    cell.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: PALETTE.navyDark } };
    cell.alignment = { vertical: "middle", horizontal: EXPORT_COLUMNS[c - 1].align || "left" };
  }
  footerRow.getCell(2).value = `TOTAL / SUMMARY (${rows.length} leads)`;
  footerRow.getCell(5).value = `${summary.withEmail} with email`;
  footerRow.getCell(6).value = `${summary.withPhone} with phone`;
  footerRow.getCell(14).value = `${summary.withSocials} with socials`;
  if (rows.length > 0) {
    footerRow.getCell(scoreColIdx).value = {
      formula: `IFERROR(AVERAGE(${scoreL}8:${scoreL}${footerRowNum - 1}),"N/A")`,
      result: summary.avgScore ?? undefined,
    };
    footerRow.getCell(scoreColIdx).numFmt = "0.0";
    footerRow.getCell(critColIdx).value = {
      formula: `SUM(${critL}8:${critL}${footerRowNum - 1})`,
      result: summary.totalCritical,
    };
    footerRow.getCell(critColIdx).numFmt = "#,##0";
  }

  // Apply calculated widths with generous padding
  EXPORT_COLUMNS.forEach((col, i) => {
    sheet.getColumn(i + 1).width = Math.max(
      col.minWidth,
      Math.min(col.maxWidth, maxLengths[i]),
    );
  });

  // =========================================================================
  // SHEET 2: SUMMARY & BREAKDOWN
  // =========================================================================
  const sumSheet = book.addWorksheet("Summary & Breakdown", {
    properties: { tabColor: { argb: PALETTE.navyHeader } },
    views: [{ showGridLines: false }],
    pageSetup: {
      orientation: "portrait",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
    },
  });

  sumSheet.columns = [
    { width: 3 },
    { width: 30 },
    { width: 14 },
    { width: 14 },
    { width: 4 },
    { width: 26 },
    { width: 14 },
    { width: 14 },
    { width: 3 },
  ];

  sumSheet.mergeCells("B2:H2");
  const stitle = sumSheet.getCell("B2");
  stitle.value = "LEADSCOPE  |  EXECUTIVE SUMMARY & CONTACT COVERAGE";
  stitle.font = { name: "Calibri", size: 15, bold: true, color: { argb: "FFFFFFFF" } };
  stitle.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PALETTE.navyDark } };
  stitle.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  stitle.border = { bottom: { style: "thick", color: { argb: PALETTE.accentCoral } } };
  sumSheet.getRow(2).height = 36;

  // Helper to render sleek breakdown tables
  const renderTable = (
    startRow: number,
    startCol: number,
    heading: string,
    col1: string,
    entries: Array<[string, number]>,
    denom: number,
  ) => {
    const c1 = colLetter(startCol);
    const c2 = colLetter(startCol + 1);
    const c3 = colLetter(startCol + 2);
    sumSheet.mergeCells(`${c1}${startRow}:${c3}${startRow}`);
    const h = sumSheet.getCell(`${c1}${startRow}`);
    h.value = heading;
    h.font = { name: "Calibri", size: 11, bold: true, color: { argb: PALETTE.navyDark } };
    h.alignment = { vertical: "middle", horizontal: "left" };
    sumSheet.getRow(startRow).height = 24;

    const hr = sumSheet.getRow(startRow + 1);
    hr.height = 22;
    [col1, "Count", "Share"].forEach((text, i) => {
      const cell = hr.getCell(startCol + i);
      cell.value = text;
      cell.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PALETTE.navyHeader } };
      cell.alignment = { vertical: "middle", horizontal: i === 0 ? "left" : "right" };
      cell.border = thinBorder(PALETTE.navyHeader);
    });

    entries.forEach(([labelText, count], idx) => {
      const r = sumSheet.getRow(startRow + 2 + idx);
      r.height = 20;
      const bg = idx % 2 === 1 ? PALETTE.surfaceLight : PALETTE.surfaceWhite;
      const pct = denom > 0 ? count / denom : 0;

      const labelCell = r.getCell(startCol);
      labelCell.value = labelText;
      labelCell.alignment = { vertical: "middle", horizontal: "left" };

      const countCell = r.getCell(startCol + 1);
      countCell.value = count;
      countCell.numFmt = "#,##0";
      countCell.alignment = { vertical: "middle", horizontal: "right" };

      const pctCell = r.getCell(startCol + 2);
      pctCell.value = pct;
      pctCell.numFmt = "0.0%";
      pctCell.alignment = { vertical: "middle", horizontal: "right" };

      [labelCell, countCell, pctCell].forEach((c) => {
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
        c.font = { name: "Calibri", size: 9.5, color: { argb: PALETTE.textDark } };
        c.border = thinBorder(PALETTE.cellBorder);
      });
    });

    return startRow + 2 + entries.length;
  };

  const contactEnd = renderTable(
    4,
    2,
    "Contact Data Coverage",
    "Field",
    [
      ["Total businesses exported", summary.total],
      ["Businesses with Email", summary.withEmail],
      ["Businesses with Phone", summary.withPhone],
      ["Businesses with Social Links", summary.withSocials],
      ["Businesses with Email + Phone", summary.withBothContact],
    ],
    summary.total,
  );

  renderTable(
    4,
    6,
    "Leads by Platform",
    "Platform",
    summary.byPlatform,
    summary.total,
  );

  renderTable(
    contactEnd + 2,
    2,
    "Leads by Country",
    "Country",
    summary.byCountry,
    summary.total,
  );

  renderTable(
    contactEnd + 2,
    6,
    "Leads by Qualification Status",
    "Status",
    summary.byStatus,
    summary.total,
  );

  const buffer = await book.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerDownload(blob, `${filenameBase}.xlsx`);
  return { exportedCount: rows.length, excludedFailedCount };
}

function triggerDownload(blob: Blob, filename: string) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
