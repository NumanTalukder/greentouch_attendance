// Self-check for "Copy for Accounts" (lib/accountsExport.js).
// Builds a sample 3-employee month through the real payroll code
// (lib/payroll.js), exports it, and verifies the format and that every row's
// net_pay = gross + ot_pay + bonus − attendance_deduction − penalty − advance.
//
//   npm run check:export            run the checks
//   npm run check:export -- --print  also print the sample export
//   npm run check:export -- --write  also save it to docs/accounts-export-example.tsv
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
// Both libs are import-free ES modules; load them as such regardless of the
// package's module type or Node version.
const load = (rel) =>
  import(`data:text/javascript,${encodeURIComponent(readFileSync(join(root, rel), "utf8"))}`)
const { buildPayroll } = await load("lib/payroll.js")
const { buildAccountsExport, EXPORT_MAGIC, EXPORT_COLUMNS } = await load("lib/accountsExport.js")

let pass = 0
let fail = 0
const ok = (name, cond, detail = "") => {
  if (cond) pass++
  else fail++
  console.log(`${cond ? "  ✓" : "  ✗"} ${name}${cond || !detail ? "" : ` — ${detail}`}`)
}

// ---- sample month: 3 employees (made-up people and numbers) ----
const MONTH = "2026-11"
const settings = {
  perDayBasis: "fixed30",
  otMethod: "salary",
  standardHoursPerDay: 8,
  otApprovalRequired: true,
  deductAbsent: true,
  halfDayPayFactor: 0.5,
  lateGroupSize: 4,
  fieldLeavePerMonth: 3,
  holidayWorkPay: true,
}
const period = { from: "2026-11-01", to: "2026-11-30", workingDays: 25 }
const base = { active: true, known: true, halfDays: 0, earlyHalfDays: 0, holidayWorkedDays: 0, otHours: 0, lateDays: 0, absentDays: 0 }
const summary = [
  // office: 2 absent (1 on paid leave), 5 lates → 1 day cut, approved OT, advance recovered
  { ...base, id: 12, name: "Rahim Uddin", employee_code: "GT-001", department: "Accounts", designation: "Accountant", category: "office",
    salary: 32000, expectedDays: 25, presentDays: 23, absentDays: 2, lateDays: 5, otHours: 6.5 },
  // office: worked a Friday (holiday pay), 1 half day + 1 early leave, penalty, bonus
  { ...base, id: 15, name: "Karima Begum", employee_code: "GT-002", department: "Sales", designation: "Sales Executive", category: "office",
    salary: 25000, expectedDays: 25, presentDays: 26, halfDays: 1, earlyHalfDays: 1, holidayWorkedDays: 1, otHours: 3 },
  // field: no weekend, 1 monthly leave day taken → 2 unused days paid out
  { ...base, id: 90003, name: "Sohel Rana", employee_code: "GT-101", department: "Projects", designation: "Site Supervisor", category: "field",
    salary: 18500, expectedDays: 30, presentDays: 29, absentDays: 1 },
]
const adjustments = {
  ot: { 12: 6, 15: 2.5 },
  bonus: { 15: 1500 },
  penalty: { 15: 300 },
  advance: { 12: 2000 },
  leaveEarned: { 12: 1 },
  leaveMonthly: { 90003: 1 },
}
const payroll = buildPayroll(summary, settings, period, adjustments)
const exp = buildAccountsExport({ month: MONTH, rows: payroll.rows })

console.log("FORMAT")
ok("export builds (no refusal)", exp.ok, exp.errors.join("; "))
const lines = exp.text.split("\n")
ok("line 1 is the magic line", lines[0] === EXPORT_MAGIC && lines[0] === "#greentouch-payroll v1", JSON.stringify(lines[0]))
ok("line 2 is month<TAB>YYYY-MM", lines[1] === `month\t${MONTH}`, JSON.stringify(lines[1]))
const HEADER =
  "employee_code\temployee_name\tworking_days\tpresent_days\tpaid_leave_days\tunpaid_absent_days\tlate_days\tot_hours_approved\tgross_salary\tot_pay\tbonus\tattendance_deduction\tpenalty\tadvance_recovered\tnet_pay"
ok("line 3 is the exact header", lines[2] === HEADER && EXPORT_COLUMNS.join("\t") === HEADER, JSON.stringify(lines[2]))
const body = lines.slice(3, -1)
ok("one row per employee", body.length === 3, `${body.length}`)
ok("every row has 15 columns", body.every((l) => l.split("\t").length === 15))
ok("no blank lines, no trailing newline", lines.every((l) => l.trim() !== "") && !exp.text.endsWith("\n"))
ok("no Bangla digits", !/[০-৯]/.test(exp.text))
ok("no thousands separators / currency signs", !/[,৳$]/.test(exp.text))

console.log("NUMBERS")
const money = /^-?\d+\.\d{2}$/
const qty = /^-?\d+(\.\d{1,2})?$/
const P = (s) => Math.round(Number(s) * 100) // paisa
let sumNet = 0
for (const l of body) {
  const c = l.split("\t")
  const [code, name] = c
  ok(`${code}: days/hours are plain numbers (≤2 decimals)`, c.slice(2, 8).every((v) => qty.test(v)), c.slice(2, 8).join(" "))
  ok(`${code}: money has exactly 2 decimals`, c.slice(8).every((v) => money.test(v)), c.slice(8).join(" "))
  const [gross, ot, bonus, att, pen, adv, net] = c.slice(8).map(P)
  ok(`${code}: net = gross + ot + bonus − attendance − penalty − advance (to the paisa)`, gross + ot + bonus - att - pen - adv === net,
    `${(gross + ot + bonus - att - pen - adv) / 100} vs ${net / 100}`)
  const src = payroll.rows.find((r) => r.employee_code === code)
  ok(`${code}: net_pay within 3 paisa of the payroll's net payable (rounding only)`, Math.abs(net - src.netPayable * 100) <= 3, `${net / 100} vs ${src.netPayable}`)
  ok(`${code}: gross_salary is the monthly salary`, gross === src.salary * 100)
  ok(`${code}: name kept`, name === src.name)
  sumNet += net
}
const last = lines.at(-1).split("\t")
ok("last line is #total<TAB>net_pay<TAB>sum", last[0] === "#total" && last[1] === "net_pay" && P(last[2]) === sumNet && money.test(last[2]), lines.at(-1))

console.log("REFUSALS")
const noCode = buildAccountsExport({ month: MONTH, rows: payroll.rows.map((r, i) => (i === 1 ? { ...r, employee_code: "" } : r)) })
ok("refuses a row without employee_code", !noCode.ok && noCode.text === "" && noCode.errors.some((e) => /no employee code/.test(e)))
const dup = buildAccountsExport({ month: MONTH, rows: payroll.rows.map((r, i) => (i === 2 ? { ...r, employee_code: "gt-001" } : r)) })
ok("refuses duplicate codes (case-insensitive)", !dup.ok && dup.errors.some((e) => /share the code/.test(e)))
const bad = buildAccountsExport({ month: MONTH, rows: payroll.rows.map((r, i) => (i === 0 ? { ...r, netPayable: r.netPayable + 0.05 } : r)) })
ok("refuses a row whose parts don't add up to its net pay (5 paisa off)", !bad.ok && bad.errors.some((e) => /net_pay/.test(e)))

// rounding: 2,000 varied payslips must all export with the formula exact
let refused = 0
const R = (n) => Math.floor(Math.random() * n)
for (let i = 0; i < 2000; i++) {
  const s = { ...base, id: 1, name: "X", employee_code: "C1", category: R(3) ? "office" : "field", expectedDays: 26,
    salary: 15000 + R(60) * 500, presentDays: 20 + R(8), absentDays: R(4), lateDays: R(22), halfDays: R(5),
    earlyHalfDays: R(4), holidayWorkedDays: R(3), otHours: R(60) / 2 }
  const adj = { ot: { 1: R(s.otHours * 2 + 1) / 2 }, bonus: { 1: R(3) * 500 }, penalty: { 1: R(3) * 250 }, advance: { 1: R(3) * 1000 }, leaveEarned: { 1: R(2) }, leaveMonthly: { 1: R(3) } }
  if (!buildAccountsExport({ month: MONTH, rows: buildPayroll([s], settings, period, adj).rows }).ok) refused++
}
ok("2,000 random payslips: none refused for rounding", refused === 0, `${refused} refused`)
const bangla = buildAccountsExport({ month: MONTH, rows: payroll.rows.map((r, i) => (i === 0 ? { ...r, employee_code: "GT-০০১" } : r)) })
ok("refuses Bangla digits", !bangla.ok && bangla.errors.some((e) => /Bangla/.test(e)))
const tabName = buildAccountsExport({ month: MONTH, rows: payroll.rows.map((r, i) => (i === 0 ? { ...r, name: "Rahim\tUddin\n" } : r)) })
ok("a tab/newline inside a name can't break the row", tabName.ok && tabName.text.split("\n")[3].split("\t")[1] === "Rahim Uddin")

if (process.argv.includes("--print")) console.log(`\n${exp.text}\n`)
if (process.argv.includes("--write") && exp.ok) {
  mkdirSync(join(root, "docs"), { recursive: true })
  writeFileSync(join(root, "docs/accounts-export-example.tsv"), exp.text)
  console.log("\nWrote docs/accounts-export-example.tsv")
}

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
