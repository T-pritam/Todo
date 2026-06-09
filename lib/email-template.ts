import { env } from "@/lib/env";

const BRAND = "#4F46E5";
const APP_URL = env.NEXTAUTH_URL || "http://localhost:3000";

/** Wrap inner HTML in a responsive, inlined-CSS email shell (Gmail/Outlook safe). */
export function emailLayout(title: string, inner: string): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 0;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
          <tr>
            <td style="background:${BRAND};padding:20px 28px;">
              <span style="color:#ffffff;font-size:18px;font-weight:700;">✓ ${escapeHtml(
                env.TOTP_APP_NAME || "Jarvis"
              )}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              ${inner}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;">
              <a href="${APP_URL}" style="color:${BRAND};font-size:13px;text-decoration:none;">Open your board →</a>
              <p style="margin:8px 0 0;color:#94a3b8;font-size:12px;">You're receiving this because email notifications are enabled in Settings.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

interface ReportOccurrence {
  title: string;
  time: string;
  isCompleted: boolean;
}

export function dailyReportEmail(
  dateLabel: string,
  occ: ReportOccurrence[]
): string {
  const total = occ.length;
  const done = occ.filter((o) => o.isCompleted).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  const inner =
    total === 0
      ? `<h1 style="margin:0 0 8px;font-size:22px;">Daily Report</h1>
         <p style="color:#475569;font-size:14px;">${escapeHtml(dateLabel)}</p>
         <p style="margin-top:16px;color:#475569;">No tasks were scheduled for today.</p>`
      : `<h1 style="margin:0 0 8px;font-size:22px;">Daily Report</h1>
         <p style="color:#475569;font-size:14px;">${escapeHtml(dateLabel)}</p>
         <div style="margin:16px 0;padding:14px 16px;background:#eef2ff;border-radius:8px;">
           <strong style="font-size:15px;">You completed ${done} out of ${total} tasks today (${pct}%)</strong>
         </div>
         ${occTable(occ)}`;

  return emailLayout(`Daily Task Report — ${dateLabel}`, inner);
}

export function tomorrowPreviewEmail(
  dateLabel: string,
  occ: ReportOccurrence[]
): string {
  const inner =
    occ.length === 0
      ? `<h1 style="margin:0 0 8px;font-size:22px;">Tomorrow's Tasks</h1>
         <p style="color:#475569;font-size:14px;">${escapeHtml(dateLabel)}</p>
         <p style="margin-top:16px;color:#475569;">No tasks are scheduled for tomorrow. Consider planning your day!</p>`
      : `<h1 style="margin:0 0 8px;font-size:22px;">Tomorrow's Tasks</h1>
         <p style="color:#475569;font-size:14px;">${escapeHtml(dateLabel)}</p>
         <p style="margin-top:12px;color:#475569;">You have ${occ.length} task${
           occ.length === 1 ? "" : "s"
         } scheduled:</p>
         ${occTable(occ, true)}`;

  return emailLayout(`Tomorrow's Tasks — ${dateLabel}`, inner);
}

function occTable(occ: ReportOccurrence[], hideStatus = false): string {
  const sorted = [...occ].sort((a, b) => a.time.localeCompare(b.time));
  const rows = sorted
    .map(
      (o) => `<tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:14px;">${escapeHtml(
          o.title
        )}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#475569;">${escapeHtml(
          o.time
        )}</td>
        ${
          hideStatus
            ? ""
            : `<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:14px;text-align:right;">${
                o.isCompleted ? "✅ Done" : "⏳ Pending"
              }</td>`
        }
      </tr>`
    )
    .join("");

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;border:1px solid #e2e8f0;border-radius:8px;border-collapse:separate;overflow:hidden;">
    <tr style="background:#f8fafc;">
      <th style="padding:8px 10px;text-align:left;font-size:12px;color:#64748b;text-transform:uppercase;">Task</th>
      <th style="padding:8px 10px;text-align:left;font-size:12px;color:#64748b;text-transform:uppercase;">Time</th>
      ${hideStatus ? "" : `<th style="padding:8px 10px;text-align:right;font-size:12px;color:#64748b;text-transform:uppercase;">Status</th>`}
    </tr>
    ${rows}
  </table>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
