// The compact per-month summary shown in Records (list + month detail).
// Used both by "Save this month" (Records) and "Finalise month" (Payroll).
export const recordSummary = (payroll) => {
  const rows = payroll.rows.map((r) => ({
    id: r.id,
    employee_code: r.employee_code || "",
    name: r.name,
    department: r.department,
    salary: r.salary,
    presentDays: r.presentDays,
    absentDays: r.absentDays,
    lateDays: r.lateDays,
    halfDays: r.halfDays,
    otPay: Math.round(r.otPay),
    totalDeductions: Math.round(r.totalDeductions),
    bonus: Math.round(r.bonus),
    penalty: Math.round(r.penalty),
    netPayable: Math.round(r.netPayable),
  }))
  return {
    employees: rows.length,
    totals: {
      salary: Math.round(payroll.totals.salary),
      otPay: Math.round(payroll.totals.otPay),
      totalDeductions: Math.round(payroll.totals.totalDeductions),
      bonus: Math.round(payroll.totals.bonus),
      penalty: Math.round(payroll.totals.penalty),
      netPayable: Math.round(payroll.totals.netPayable),
    },
    rows,
  }
}
