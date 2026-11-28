// "Copy for Accounts": a finalised month's payroll as TAB-separated text the
// accounting software imports by paste. Pure — no imports — so the browser,
// the API and the node self-check (scripts/check-accounts-export.mjs) all run
// the exact same code. It never recalculates pay: every number comes from the
// finalised payroll rows (lib/payroll.js) and is only rounded and formatted.

export const EXPORT_MAGIC = "#greentouch-payroll v1"

export const EXPORT_COLUMNS = [
  "employee_code",
  "employee_name",
  "working_days",
  "present_days",
  "paid_leave_days",
  "unpaid_absent_days",
  "late_days",
  "ot_hours_approved",
  "gross_salary",
  "ot_pay",
  "bonus",
  "attendance_deduction",
  "penalty",
  "advance_recovered",
  "net_pay",
]

// Work in whole paisa so "equal to the paisa" is an exact integer compare.
const toPaisa = (n) => {
  const v = Math.round((Number(n) || 0) * 100)
  return Object.is(v, -0) ? 0 : v
}
const money = (paisa) => {
  const neg = paisa < 0
  const a = Math.abs(paisa)
  return `${neg ? "-" : ""}${Math.floor(a / 100)}.${String(a % 100).padStart(2, "0")}`
}
// days / hours: up to 2 decimals, no trailing zeros ("22", "1.5", "12.25")
const qty = (n) => {
  const v = Math.round((Number(n) || 0) * 100) / 100
  return String(Object.is(v, -0) ? 0 : v)
}
// a name can never break the row: no tabs / line breaks inside a cell
const cell = (s) => String(s ?? "").replace(/[\t\r\n]+/g, " ").trim()

const normCode = (c) => cell(c).toUpperCase()

// Employee codes must be present and unique (case-insensitive).
// `items` = [{ id, name, employee_code }]. Returns human-readable problems.
export function codeProblems(items) {
  const problems = []
  const seen = new Map()
  for (const it of items) {
    const code = normCode(it.employee_code)
    if (!code) {
      problems.push(`${it.name || `#${it.id}`} has no employee code`)
      continue
    }
    if (seen.has(code)) problems.push(`${it.name || `#${it.id}`} and ${seen.get(code)} share the code ${cell(it.employee_code)}`)
    else seen.set(code, it.name || `#${it.id}`)
  }
  return problems
}

// Rounding: each money column is rounded to the paisa, and net_pay is those
// rounded columns added up (invoice-style), so the accounts formula holds
// exactly. It can sit up to 3 paisa from the payroll's unrounded net (six
// roundings of ≤½ paisa each); anything further means a real mismatch and the
// export is refused.
export const MAX_ROUNDING_PAISA = 3

// Map one payroll row to the export's columns (in paisa / plain quantities).
// The accounting format has no holiday-pay or leave-encashment column, so:
//   ot_pay = overtime pay + holiday-work pay   (both are pay for extra work)
//   bonus  = bonus + field leave encashment    (both are additions to pay)
// attendance_deduction = unpaid absence + half-day + late deductions.
export function exportRow(r) {
  const gross = toPaisa(r.salary)
  const ot = toPaisa((r.otPay || 0) + (r.holidayPay || 0))
  const bonus = toPaisa((r.bonus || 0) + (r.leaveEncashment || 0))
  const att = toPaisa((r.absentDeduction || 0) + (r.halfDayDeduction || 0) + (r.lateDeduction || 0))
  const penalty = toPaisa(r.penalty)
  const advance = toPaisa(r.advance)
  const net = gross + ot + bonus - att - penalty - advance
  return {
    code: cell(r.employee_code),
    name: cell(r.name),
    workingDays: r.workingDays ?? 0,
    presentDays: r.presentDays ?? 0,
    paidLeaveDays: r.paidLeaveDays ?? 0,
    unpaidAbsentDays: r.unpaidAbsentDays ?? 0,
    lateDays: r.lateDays ?? 0,
    otHours: r.approvedOtHours ?? 0,
    gross,
    ot,
    bonus,
    att,
    penalty,
    advance,
    net,
    // how far the rounded net is from the payroll's own (unrounded) net
    drift: net - toPaisa(r.netPayable),
  }
}

// Build the export. Returns { ok, text, errors, rows, totalPaisa }.
// ok=false (and no text) when any rule fails — the caller must refuse to copy.
export function buildAccountsExport({ month, rows = [] }) {
  const errors = []
  if (!/^\d{4}-\d{2}$/.test(month || "")) errors.push(`Invalid month "${month}"`)
  if (!rows.length) errors.push("No employees in this month's payroll")
  errors.push(...codeProblems(rows.map((r) => ({ id: r.id, name: r.name, employee_code: r.employee_code }))))

  const out = rows.map(exportRow)
  for (const x of out) {
    if (Math.abs(x.drift) > MAX_ROUNDING_PAISA)
      errors.push(
        `${x.name || x.code}: export net_pay ${money(x.net)} is ${money(Math.abs(x.drift))} away from the payroll's net payable — the payroll row is inconsistent`,
      )
  }

  const totalPaisa = out.reduce((t, x) => t + x.net, 0)
  const lines = [
    EXPORT_MAGIC,
    `month\t${month}`,
    EXPORT_COLUMNS.join("\t"),
    ...out.map((x) =>
      [
        x.code,
        x.name,
        qty(x.workingDays),
        qty(x.presentDays),
        qty(x.paidLeaveDays),
        qty(x.unpaidAbsentDays),
        qty(x.lateDays),
        qty(x.otHours),
        money(x.gross),
        money(x.ot),
        money(x.bonus),
        money(x.att),
        money(x.penalty),
        money(x.advance),
        money(x.net),
      ].join("\t"),
    ),
    `#total\tnet_pay\t${money(totalPaisa)}`,
  ]
  const text = lines.join("\n")

  // Assert on the text that will actually be pasted: column count, and
  // net_pay = gross_salary + ot_pay + bonus − attendance_deduction − penalty
  // − advance_recovered to the paisa. Then no blank lines, no Bangla digits.
  const P = (v) => Math.round(Number(v) * 100)
  lines.slice(3, -1).forEach((l, i) => {
    const c = l.split("\t")
    if (c.length !== EXPORT_COLUMNS.length) return errors.push(`Row ${i + 1} does not have ${EXPORT_COLUMNS.length} columns`)
    const [gross, ot, bonus, att, pen, adv, net] = c.slice(8).map(P)
    if (gross + ot + bonus - att - pen - adv !== net)
      errors.push(
        `${c[1] || c[0]}: net_pay ${c[14]} ≠ gross_salary + ot_pay + bonus − attendance_deduction − penalty − advance_recovered`,
      )
  })
  if (P(lines.at(-1).split("\t")[2]) !== out.reduce((t, x) => t + x.net, 0)) errors.push("Total line does not match the rows")
  if (lines.some((l) => !l.trim())) errors.push("Export would contain a blank line")
  if (/[০-৯]/.test(text)) errors.push("Export contains Bangla digits (check employee names / codes)")

  return errors.length
    ? { ok: false, text: "", errors, rows: out, totalPaisa }
    : { ok: true, text, errors: [], rows: out, totalPaisa }
}

export const exportFileName = (month) => `greentouch-payroll-${month}.tsv`
