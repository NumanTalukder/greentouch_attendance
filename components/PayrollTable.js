"use client"

import { useMemo, useState } from "react"
import { Badge, Icon, SortTH, Empty } from "./ui"
import { officeFirst } from "@/lib/constants"
import { Toolbar, TableWrap } from "./DailyTable"
import { formatMoney, formatDateLong } from "@/lib/format"
import { exportCSV, printReport, printPayslips } from "@/lib/export"
import { buildAccountsExport, exportFileName } from "@/lib/accountsExport"

export default function PayrollTable({
  payroll,
  settings,
  period,
  onApprove,
  onApproveAll,
  onPenalty,
  onBonus,
  onAdvance,
  month,
  finalRec,
  livePayroll,
  onFinalise,
  onUnfinalise,
}) {
  const [search, setSearch] = useState("")
  const locked = !!finalRec?.locked
  const [sort, setSort] = useState({ field: "id", dir: "asc" })

  const { rows: allRows, totals, divisor, excludedCount, pendingOtHours } =
    payroll
  const c = settings.currency
  const approval = settings.otApprovalRequired

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allRows
      .filter(
        (r) =>
          !q || `${r.name} ${r.id} ${r.employee_code || ""} ${r.department}`.toLowerCase().includes(q),
      )
      .sort((a, b) => {
        const g = officeFirst(a, b)
        if (g) return g
        const dir = sort.dir === "asc" ? 1 : -1
        if (a[sort.field] < b[sort.field]) return -1 * dir
        if (a[sort.field] > b[sort.field]) return 1 * dir
        return a.id - b.id
      })
  }, [allRows, search, sort])

  const subtitle = period.from
    ? `${formatDateLong(period.from)} – ${formatDateLong(period.to)}`
    : ""

  const setApproved = (id, val, worked) =>
    onApprove(id, Math.max(0, Math.min(Number(val) || 0, worked)))
  const setAmount = (fn, id, val) => fn(id, Math.max(0, Number(val) || 0))

  const csvCols = [
    { label: "ID", render: (r) => r.id },
    { label: "Code", render: (r) => r.employee_code || "" },
    { label: "Name", render: (r) => r.name },
    { label: "Department", render: (r) => r.department },
    { label: "Salary", render: (r) => Math.round(r.salary) },
    { label: "Per Day", render: (r) => Math.round(r.perDay) },
    { label: "Present", render: (r) => r.presentDays },
    { label: "Absent", render: (r) => r.absentDays },
    { label: "Paid Leave Days", render: (r) => r.paidLeaveDays },
    { label: "Unpaid Absent", render: (r) => r.unpaidAbsentDays },
    { label: "Late", render: (r) => r.lateDays },
    { label: "Half Day", render: (r) => r.halfDays },
    { label: "Left Early (half day)", render: (r) => r.earlyHalfDays || 0 },
    { label: "Holiday Worked", render: (r) => r.holidayWorkedDays || 0 },
    { label: "Holiday Pay", render: (r) => Math.round(r.holidayPay || 0) },
    { label: "Late Deduct Days", render: (r) => r.lateDeductionDays },
    { label: "OT Worked (h)", render: (r) => r.workedOtHours.toFixed(2) },
    { label: "OT Approved (h)", render: (r) => r.approvedOtHours.toFixed(2) },
    { label: "OT Pay", render: (r) => Math.round(r.otPay) },
    { label: "Absent Deduction", render: (r) => Math.round(r.absentDeduction) },
    { label: "Half Day Deduction", render: (r) => Math.round(r.halfDayDeduction) },
    { label: "Late Deduction", render: (r) => Math.round(r.lateDeduction) },
    { label: "Total Deductions", render: (r) => Math.round(r.totalDeductions) },
    { label: "Bonus", render: (r) => Math.round(r.bonus) },
    { label: "Penalty", render: (r) => Math.round(r.penalty) },
    { label: "Advance Recovered", render: (r) => Math.round(r.advance) },
    { label: "Leave Encashment", render: (r) => Math.round(r.leaveEncashment) },
    { label: "Net Payable", render: (r) => Math.round(r.netPayable) },
  ]

  const handlePrint = () =>
    printReport({
      title: "Payroll Register",
      subtitle,
      columns: [
        { label: "ID", num: true, render: (r) => r.id },
        { label: "Code", render: (r) => r.employee_code || "—" },
        { label: "Name", render: (r) => r.name },
        { label: "Salary", num: true, render: (r) => formatMoney(r.salary, c), total: (t) => formatMoney(t.salary, c) },
        { label: "P", num: true, render: (r) => r.presentDays },
        { label: "A", num: true, render: (r) => r.absentDays },
        { label: "L", num: true, render: (r) => r.lateDays },
        { label: "H", num: true, render: (r) => r.halfDays },
        { label: "OT", num: true, render: (r) => r.approvedOtHours.toFixed(1) + "h" },
        { label: "OT Pay", num: true, render: (r) => formatMoney(r.otPay, c), total: (t) => formatMoney(t.otPay, c) },
        { label: "Deduct.", num: true, render: (r) => formatMoney(r.totalDeductions, c), total: (t) => formatMoney(t.totalDeductions, c) },
        { label: "Bonus", num: true, render: (r) => formatMoney(r.bonus, c), total: (t) => formatMoney(t.bonus, c) },
        { label: "Penalty", num: true, render: (r) => formatMoney(r.penalty, c), total: (t) => formatMoney(t.penalty, c) },
        { label: "Adv. recovered", num: true, render: (r) => formatMoney(r.advance, c), total: (t) => formatMoney(t.advance, c) },
        { label: "Net Payable", num: true, render: (r) => formatMoney(r.netPayable, c), total: (t) => formatMoney(t.netPayable, c) },
      ],
      rows,
      totals,
      note: `Per-day = salary ÷ ${divisor}. OT ${settings.otMethod === "flat" ? `at ${formatMoney(settings.otHourlyRate, c)}/h` : `= salary ÷ (${divisor} × ${settings.standardHoursPerDay}h)`}, ${approval ? "approved hours only" : "all worked hours"}. Late: 1 day's pay per ${settings.lateGroupSize} late days. Half-day pays ${Math.round(settings.halfDayPayFactor * 100)}% (leaving before office end counts as a half day for office staff unless excused). Working a weekend/holiday pays one extra day. Only unpaid absences are deducted (approved paid leave is excluded). Net = salary + OT + holiday pay + bonus − deductions − penalty − advance (salary advance recovered).`,
    })

  if (!allRows.length && !excludedCount)
    return (
      <Empty
        icon={<Icon.wallet className="w-7 h-7" />}
        title="No payroll to compute"
        hint="Paste attendance data and set employee salaries in Employees to generate payroll."
      />
    )

  const noSalaries = allRows.every((r) => r.salary === 0)
  const numCell =
    "px-3 py-2 text-right tabular-nums"
  const adjInput = (value, onChange, tone, label) =>
    (
      <input
        type="number"
        min={0}
        step={100}
        value={value || ""}
        placeholder="0"
        onChange={onChange}
        disabled={locked}
        aria-label={label}
        className={`w-20 rounded-md border disabled:cursor-not-allowed disabled:opacity-60 px-2 py-1 text-right text-sm tabular-nums outline-none focus:border-emerald-400 dark:bg-slate-950 ${
          value > 0
            ? tone === "bonus"
              ? "border-emerald-300 text-emerald-700 dark:border-emerald-700 dark:text-emerald-300"
              : "border-rose-300 text-rose-700 dark:border-rose-700 dark:text-rose-300"
            : "border-slate-200 dark:border-slate-700"
        }`}
      />
    )

  return (
    <div>
      {/* Rules banner — keeps the money math auditable. */}
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-900/20 dark:text-emerald-300">
        <span className="font-semibold uppercase tracking-wide">Rules</span>
        <span>Per-day = salary ÷ <b>{divisor}</b></span>
        <span>
          OT ={" "}
          <b>
            {settings.otMethod === "flat"
              ? `${formatMoney(settings.otHourlyRate, c)}/h`
              : `salary ÷ (${divisor} × ${settings.standardHoursPerDay}h)`}
          </b>{" "}
          {approval ? "(approved only)" : "(all worked)"}
        </span>
        <span>Late: 1 day per <b>{settings.lateGroupSize}</b> lates</span>
        <span>Half-day pays <b>{Math.round(settings.halfDayPayFactor * 100)}%</b></span>
        <span className="font-medium">Net = salary + OT + holiday pay + bonus − deductions − penalty − advance recovered</span>
        <span className="text-emerald-600/80 dark:text-emerald-400/70">Edit in Settings</span>
      </div>

      {month && (
        <FinalisePanel
          month={month}
          finalRec={finalRec}
          payroll={payroll}
          livePayroll={livePayroll || payroll}
          currency={c}
          onFinalise={onFinalise}
          onUnfinalise={onUnfinalise}
        />
      )}

      {noSalaries && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-300">
          <Icon.alert className="w-4 h-4" />
          No salaries set yet. Open <b>Employees</b> and add monthly salary to see real payroll figures.
        </div>
      )}

      {!locked && approval && pendingOtHours > 0.01 && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-800 dark:border-sky-900/50 dark:bg-sky-900/20 dark:text-sky-300">
          <Icon.clock className="w-4 h-4" />
          <span>
            <b>{pendingOtHours.toFixed(1)}h</b> of worked overtime is not yet approved, so it isn&apos;t being paid. Enter approved hours below (from the signed sheet) or
          </span>
          <button
            onClick={() =>
              onApproveAll(
                Object.fromEntries(allRows.map((r) => [r.id, r.workedOtHours])),
              )
            }
            className="rounded-md bg-sky-600 px-2 py-0.5 text-xs font-medium text-white hover:bg-sky-700"
          >
            Approve all worked
          </button>
        </div>
      )}

      {excludedCount > 0 && (
        <div className="mb-3 flex items-center gap-2 text-xs text-slate-500">
          <Icon.users className="w-3.5 h-3.5" />
          {excludedCount} active employee{excludedCount > 1 ? "s" : ""} excluded — no attendance recorded this period.
        </div>
      )}

      <Toolbar
        search={search}
        setSearch={setSearch}
        onCSV={() => exportCSV("payroll.csv", csvCols, rows)}
        onPrint={handlePrint}
        count={rows.length}
      >
        <button
          onClick={() => printPayslips(rows, settings, period)}
          className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300"
        >
          <Icon.printer className="w-3.5 h-3.5" /> Payslips
        </button>
      </Toolbar>

      <TableWrap minWidth={1620}>
        <thead>
          <tr>
            <SortTH field="id" label="ID" sort={sort} setSort={setSort} num />
            <SortTH field="employee_code" label="Code" sort={sort} setSort={setSort} />
            <SortTH field="name" label="Employee" sort={sort} setSort={setSort} />
            <SortTH field="salary" label="Salary" sort={sort} setSort={setSort} num />
            <SortTH field="presentDays" label="Pres." sort={sort} setSort={setSort} num />
            <SortTH field="absentDays" label="Abs." sort={sort} setSort={setSort} num />
            <SortTH field="lateDays" label="Late" sort={sort} setSort={setSort} num />
            <SortTH field="halfDays" label="Half" sort={sort} setSort={setSort} num />
            <SortTH field="workedOtHours" label="OT worked" sort={sort} setSort={setSort} num />
            <th className="px-3 py-2.5 text-right font-semibold text-slate-500 dark:text-slate-400">OT approved</th>
            <SortTH field="otPay" label="OT Pay" sort={sort} setSort={setSort} num />
            <SortTH field="holidayPay" label="Holiday (+)" sort={sort} setSort={setSort} num />
            <SortTH field="totalDeductions" label="Deductions" sort={sort} setSort={setSort} num />
            <th className="px-3 py-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">Bonus (+)</th>
            <th className="px-3 py-2.5 text-right font-semibold text-rose-600 dark:text-rose-400">Penalty (−)</th>
            <th className="px-3 py-2.5 text-right font-semibold text-rose-600 dark:text-rose-400" title="Salary advance taken back from this month's pay — not a new advance given">Advance recovered this month (−)</th>
            <SortTH field="netPayable" label="Net Payable" sort={sort} setSort={setSort} num />
            <th className="px-3 py-2.5"></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              className="border-t border-slate-100 hover:bg-emerald-50/40 dark:border-slate-800 dark:hover:bg-slate-800/40"
            >
              <td className={`${numCell} text-slate-400`}>{r.id}</td>
              <td className="px-3 py-2 font-mono text-xs">
                {r.employee_code ? (
                  <span className="text-slate-600 dark:text-slate-300">{r.employee_code}</span>
                ) : (
                  <span className="rounded bg-rose-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300" title="Set the employee code in Employees">missing</span>
                )}
              </td>
              <td className="px-3 py-2">
                <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-100">
                  {r.name}
                  {r.category === "field" && <Badge tone="blue">field</Badge>}
                </div>
                <div className="text-xs text-slate-400">{r.designation} · {r.department}</div>
              </td>
              <td className={`${numCell} text-slate-700 dark:text-slate-200`}>{formatMoney(r.salary, c)}</td>
              <td className={`${numCell} text-emerald-600 dark:text-emerald-400`}>{r.presentDays}</td>
              <td className={numCell}>
                {r.absentDays > 0 ? (
                  <span
                    title={
                      r.paidLeaveDays > 0
                        ? `${r.absentDays} absent — ${r.paidLeaveDays} paid leave, ${r.unpaidAbsentDays} unpaid`
                        : undefined
                    }
                  >
                    <span className={r.unpaidAbsentDays > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-400"}>
                      {r.absentDays}
                    </span>
                    {r.paidLeaveDays > 0 && (
                      <span className="ml-1 text-xs text-emerald-500">−{r.paidLeaveDays}lv</span>
                    )}
                  </span>
                ) : (
                  <span className="text-slate-300 dark:text-slate-600">0</span>
                )}
              </td>
              <td className={numCell}>
                {r.lateDays > 0 ? (
                  <span className="text-amber-600 dark:text-amber-400" title={`${r.lateDeductionDays} day(s) deducted`}>
                    {r.lateDays}
                    {r.lateDeductionDays > 0 && (
                      <span className="ml-1 text-xs text-rose-500">−{r.lateDeductionDays}d</span>
                    )}
                  </span>
                ) : (
                  <span className="text-slate-300 dark:text-slate-600">0</span>
                )}
              </td>
              <td className={numCell}>
                {r.halfDays + (r.earlyHalfDays || 0) > 0 ? (
                  <span className="text-orange-600 dark:text-orange-400" title={`${r.halfDays} late-arrival half day(s), ${r.earlyHalfDays || 0} left before office end`}>
                    {r.halfDays + (r.earlyHalfDays || 0)}
                  </span>
                ) : (
                  <span className="text-slate-300 dark:text-slate-600">0</span>
                )}
              </td>
              <td className={`${numCell} text-slate-500`}>
                {r.workedOtHours > 0 ? `${r.workedOtHours.toFixed(1)}h` : <span className="text-slate-300 dark:text-slate-600">—</span>}
              </td>
              <td className="px-3 py-2 text-right">
                {!approval ? (
                  <span className="text-xs text-slate-400">auto</span>
                ) : r.workedOtHours === 0 ? (
                  <span className="text-slate-300 dark:text-slate-600">—</span>
                ) : (
                  <input
                    type="number"
                    min={0}
                    max={r.workedOtHours}
                    step={0.5}
                    value={r.approvedOtHours || 0}
                    onChange={(e) => setApproved(r.id, e.target.value, r.workedOtHours)}
                    disabled={locked}
                    aria-label={`Approved overtime hours for ${r.name}`}
                    className={`w-16 rounded-md border disabled:cursor-not-allowed disabled:opacity-60 px-2 py-1 text-right text-sm tabular-nums outline-none focus:border-emerald-400 dark:bg-slate-950 ${
                      r.approvedOtHours > 0
                        ? "border-emerald-300 dark:border-emerald-700"
                        : "border-slate-200 dark:border-slate-700"
                    }`}
                  />
                )}
              </td>
              <td className={`${numCell} text-sky-600 dark:text-sky-400`}>
                {r.otPay > 0 ? formatMoney(r.otPay, c) : <span className="text-slate-300 dark:text-slate-600">—</span>}
              </td>
              <td className={`${numCell} text-emerald-600 dark:text-emerald-400`}>
                {r.holidayPay > 0 ? (
                  <span title={`${r.holidayWorkedDays} weekend/holiday day(s) worked × one day's pay`}>{formatMoney(r.holidayPay, c)}</span>
                ) : (
                  <span className="text-slate-300 dark:text-slate-600">—</span>
                )}
              </td>
              <td className={numCell}>
                {r.totalDeductions > 0 ? (
                  <span className="text-rose-600 dark:text-rose-400" title={`Absent(unpaid ${r.unpaidAbsentDays}d) ${formatMoney(r.absentDeduction, c)} · Half ${formatMoney(r.halfDayDeduction, c)} · Late ${formatMoney(r.lateDeduction, c)}`}>
                    −{formatMoney(r.totalDeductions, c)}
                  </span>
                ) : (
                  <span className="text-slate-300 dark:text-slate-600">—</span>
                )}
              </td>
              <td className="px-3 py-2 text-right">
                {adjInput(r.bonus, (e) => setAmount(onBonus, r.id, e.target.value), "bonus")}
              </td>
              <td className="px-3 py-2 text-right">
                {adjInput(r.penalty, (e) => setAmount(onPenalty, r.id, e.target.value), "penalty")}
              </td>
              <td className="px-3 py-2 text-right">
                {adjInput(r.advance, (e) => setAmount(onAdvance, r.id, e.target.value), "penalty", `Advance recovered this month from ${r.name}`)}
              </td>
              <td
                className={`${numCell} text-base font-bold text-slate-900 dark:text-white`}
                title={r.leaveEncashment > 0 ? `Includes ${formatMoney(r.leaveEncashment, c)} unused-leave payout (${r.unusedLeave}d)` : undefined}
              >
                {formatMoney(r.netPayable, c)}
                {r.leaveEncashment > 0 && (
                  <span className="ml-1 align-top text-[10px] font-medium text-emerald-500">+lv</span>
                )}
              </td>
              <td className="px-3 py-2 text-right">
                <button
                  onClick={() => printPayslips([r], settings, period)}
                  title="Print payslip"
                  className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <Icon.printer className="w-4 h-4" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td className="px-3 py-2.5" colSpan={3}>Total ({rows.length})</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(totals.salary, c)}</td>
            <td className="px-3 py-2.5" colSpan={4}></td>
            <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">{totals.workedOtHours.toFixed(1)}h</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 dark:text-emerald-300">{totals.approvedOtHours.toFixed(1)}h</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-sky-700 dark:text-sky-300">{formatMoney(totals.otPay, c)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 dark:text-emerald-300">{formatMoney(totals.holidayPay || 0, c)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-rose-700 dark:text-rose-300">−{formatMoney(totals.totalDeductions, c)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 dark:text-emerald-300">{formatMoney(totals.bonus, c)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-rose-700 dark:text-rose-300">−{formatMoney(totals.penalty, c)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-rose-700 dark:text-rose-300">−{formatMoney(totals.advance, c)}</td>
            <td className="px-3 py-2.5 text-right text-base tabular-nums text-emerald-700 dark:text-emerald-300">{formatMoney(totals.netPayable, c)}</td>
            <td></td>
          </tr>
        </tfoot>
      </TableWrap>
    </div>
  )
}

const fmtWhen = (v) => {
  if (!v) return "—"
  const d = new Date(v)
  return `${formatDateLong(d.toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" }))}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Dhaka" })}`
}

const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // older browsers / no clipboard permission
    const ta = document.createElement("textarea")
    ta.value = text
    ta.style.position = "fixed"
    ta.style.opacity = "0"
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand("copy")
    ta.remove()
    return ok
  }
}

// Finalise / un-finalise the month and hand its payroll to Accounts.
function FinalisePanel({ month, finalRec, payroll, livePayroll, currency, onFinalise, onUnfinalise }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState(null) // { tone, text, list? }
  const locked = !!finalRec?.locked
  const hasSnapshot = !!finalRec?.payroll?.rows
  const c = currency

  // Pre-check what finalising would freeze (live figures)
  const precheck = useMemo(
    () => (locked ? null : buildAccountsExport({ month, rows: livePayroll.rows })),
    [locked, month, livePayroll],
  )
  const exp = useMemo(
    () => (locked && hasSnapshot ? buildAccountsExport({ month, rows: payroll.rows }) : null),
    [locked, hasSnapshot, month, payroll],
  )
  const folded = (payroll.rows || []).reduce(
    (t, r) => ({ holiday: t.holiday + (r.holidayPay || 0), encash: t.encash + (r.leaveEncashment || 0) }),
    { holiday: 0, encash: 0 },
  )
  const drift =
    locked && hasSnapshot && Math.round(livePayroll.totals.netPayable) !== Math.round(payroll.totals.netPayable)

  const finalise = async () => {
    if (!window.confirm(`Finalise ${month}? OT approvals, leave, bonus, penalty and advance become read-only until it is un-finalised.`)) return
    setBusy(true)
    setNote(null)
    const j = await onFinalise()
    setBusy(false)
    if (j?.ok) setNote({ tone: "ok", text: `${month} is finalised. Copy it for Accounts below.` })
    else setNote({ tone: "err", text: j?.error || "Could not finalise — cloud unavailable.", list: j?.errors })
  }
  const unfinalise = async () => {
    if (!window.confirm(`Un-finalise ${month}? It becomes editable again and must be finalised again before exporting.`)) return
    setBusy(true)
    const j = await onUnfinalise()
    setBusy(false)
    setNote(j?.ok ? { tone: "ok", text: `${month} is editable again.` } : { tone: "err", text: j?.error || "Could not un-finalise — cloud unavailable." })
  }
  const copy = async () => {
    if (!exp?.ok) return setNote({ tone: "err", text: "Export refused:", list: exp?.errors })
    const ok = await copyText(exp.text)
    setNote(
      ok
        ? { tone: "ok", text: `Copied ${exp.rows.length} employees · total net ${(exp.totalPaisa / 100).toFixed(2)}. Paste it into the accounting software.` }
        : { tone: "err", text: "The browser blocked the clipboard. Use Download .tsv instead." },
    )
  }
  const download = () => {
    if (!exp?.ok) return setNote({ tone: "err", text: "Export refused:", list: exp?.errors })
    const url = URL.createObjectURL(new Blob([exp.text], { type: "text/tab-separated-values;charset=utf-8" }))
    const a = document.createElement("a")
    a.href = url
    a.download = exportFileName(month)
    a.click()
    URL.revokeObjectURL(url)
  }

  const btn = "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50"
  const problems = locked ? (hasSnapshot ? exp?.errors || [] : []) : precheck?.errors || []

  return (
    <div className={`mb-3 rounded-xl border px-4 py-3 ${locked ? "border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60" : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"}`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={`rounded-lg p-1.5 ${locked ? "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200" : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"}`}>
          {locked ? <Icon.lock className="h-4 w-4" /> : <Icon.unlock className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {locked ? `${month} is finalised` : `${month} is open`}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {locked
              ? `Finalised ${fmtWhen(finalRec.finalised_at || finalRec.lockedAt)}${finalRec.finalised_by || finalRec.lockedBy ? ` by ${finalRec.finalised_by || finalRec.lockedBy}` : ""} · read-only until an admin un-finalises it`
              : "Finalise when the month's figures are agreed. It freezes the payroll and enables Copy for Accounts."}
          </p>
        </div>
        {locked ? (
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={copy} disabled={busy || !exp?.ok} className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}>
              <Icon.sheet className="h-4 w-4" /> Copy for Accounts
            </button>
            <button onClick={download} disabled={busy || !exp?.ok} className={`${btn} border border-slate-300 text-slate-700 hover:bg-white dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800`}>
              <Icon.download className="h-4 w-4" /> Download .tsv
            </button>
            <button onClick={unfinalise} disabled={busy} className={`${btn} text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700`}>
              Un-finalise
            </button>
          </div>
        ) : (
          <button onClick={finalise} disabled={busy || !precheck?.ok} className={`${btn} bg-slate-900 text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200`}>
            <Icon.lock className="h-4 w-4" /> {busy ? "Finalising…" : "Finalise month"}
          </button>
        )}
      </div>

      {locked && !hasSnapshot && (
        <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
          This month was locked from Records without a full payroll snapshot, so it can&apos;t be exported. Un-finalise it and finalise it here.
        </p>
      )}
      {problems.length > 0 && (
        <div className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:bg-rose-900/20 dark:text-rose-300">
          <p className="font-medium">{locked ? "Export refused" : "Can't finalise yet"} — fix these first{!locked && " (employee codes are set in Employees)"}:</p>
          <ul className="mt-1 list-disc pl-5">
            {problems.slice(0, 6).map((p) => <li key={p}>{p}</li>)}
            {problems.length > 6 && <li>…and {problems.length - 6} more</li>}
          </ul>
        </div>
      )}
      {locked && hasSnapshot && (folded.holiday > 0.004 || folded.encash > 0.004) && (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          The accounts format has no holiday-pay or leave-encashment column, so in the export
          {folded.holiday > 0.004 && <> <b>ot_pay</b> includes holiday pay ({formatMoney(folded.holiday, c)})</>}
          {folded.holiday > 0.004 && folded.encash > 0.004 && " and"}
          {folded.encash > 0.004 && <> <b>bonus</b> includes leave encashment ({formatMoney(folded.encash, c)})</>}.
        </p>
      )}
      {drift && (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          Attendance or salaries changed after finalising (live total {formatMoney(livePayroll.totals.netPayable, c)} vs finalised {formatMoney(payroll.totals.netPayable, c)}). The table and the export use the finalised figures; un-finalise to recalculate.
        </p>
      )}
      {note && (
        <div role="status" className={`mt-2 rounded-lg px-3 py-2 text-sm ${note.tone === "ok" ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300" : "bg-rose-50 text-rose-800 dark:bg-rose-900/30 dark:text-rose-300"}`}>
          {note.text}
          {note.list?.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {note.list.slice(0, 6).map((p) => <li key={p}>{p}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
