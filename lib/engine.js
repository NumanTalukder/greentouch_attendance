// The attendance engine: raw punches -> daily records -> per-employee summary.
// Pure functions, driven entirely by `settings` so rules are never hard-coded.

import {
  timeToMinutes,
  parseISODate,
  toISODate,
  weekdayName,
} from "./format"

export const STATUS = {
  PRESENT: "Present",
  LATE: "Late",
  HALF: "Half Day",
  INCOMPLETE: "Incomplete",
  ABSENT: "Absent",
}

const employeeName = (employees, id) =>
  employees[id]?.name || `Unknown #${id}`

// Punches before the day boundary (e.g. 5 AM) belong to the previous work day,
// so a 1 AM checkout is credited to the shift that started the evening before.
const resolveWorkDate = (date, time, boundaryMin) => {
  if (timeToMinutes(time) >= boundaryMin) return date
  const d = parseISODate(date)
  d.setDate(d.getDate() - 1)
  return toISODate(d)
}

const isWeekend = (iso, weekendDays) =>
  weekendDays.includes(parseISODate(iso).getDay())

const isHoliday = (iso, holidays) => holidays.includes(iso)

// Count scheduled working days in [startIso, endIso] inclusive.
// weekendDays defaults to none (field workers have no weekend).
export const workingDaysBetween = (
  startIso,
  endIso,
  weekendDays = [],
  holidays = [],
) => {
  if (!startIso || !endIso || startIso > endIso) return 0
  let count = 0
  const cur = parseISODate(startIso)
  const end = parseISODate(endIso)
  while (cur <= end) {
    const iso = toISODate(cur)
    if (!isWeekend(iso, weekendDays) && !isHoliday(iso, holidays)) count++
    cur.setDate(cur.getDate() + 1)
  }
  return count
}

// A field worker (works outside head office) has no weekend.
export const weekendFor = (category, settings) =>
  category === "field" ? [] : settings.weekendDays

// Group punches by employee + work day and classify each day.
export const buildDailyRecords = (punches, settings, employees) => {
  const start = timeToMinutes(settings.officeStart)
  const end = timeToMinutes(settings.officeEnd)
  const grace = Number(settings.graceMinutes) || 0
  const lateAfter = start + grace
  const halfAfter = timeToMinutes(settings.halfDayStart)
  const otStart = timeToMinutes(settings.otStart)
  const otThreshold = timeToMinutes(settings.otThreshold)
  const boundary = timeToMinutes(settings.dayBoundary)
  const standardMinutes = Math.max(0, end - start)

  const groups = {}
  for (const p of punches) {
    const date = resolveWorkDate(p.date, p.time, boundary)
    const key = `${p.id}|${date}`
    if (!groups[key])
      groups[key] = { id: p.id, date, times: [], sources: new Set(), projects: new Set() }
    groups[key].times.push(p.time)
    groups[key].sources.add(p.source || "machine")
    if (p.project) groups[key].projects.add(p.project)
  }

  return Object.values(groups).map((g) => {
    const sources = [...g.sources]
    const projects = [...g.projects]
    const times = g.times.slice().sort() // "HH:MM:SS" sorts lexically == chronologically
    const first = times[0]
    const last = times[times.length - 1]
    const firstMin = timeToMinutes(first)
    const lastMin = timeToMinutes(last)
    const punchCount = times.length
    const incomplete = punchCount < 2
    const workMinutes = incomplete ? 0 : Math.max(0, lastMin - firstMin)

    let status
    if (incomplete) status = STATUS.INCOMPLETE
    else if (firstMin > halfAfter) status = STATUS.HALF
    else if (firstMin > lateAfter) status = STATUS.LATE
    else status = STATUS.PRESENT

    const isLate = status === STATUS.LATE
    const isHalf = status === STATUS.HALF
    const lateMinutes = isLate || isHalf ? Math.max(0, firstMin - lateAfter) : 0
    const leftEarly = !incomplete && lastMin < end
    const earlyMinutes = leftEarly ? end - lastMin : 0
    const otMinutes = !incomplete && lastMin > otStart ? lastMin - otStart : 0
    const stayedLate = !incomplete && lastMin > otThreshold
    const undertime =
      incomplete || status === STATUS.HALF
        ? 0
        : Math.max(0, standardMinutes - workMinutes)

    const emp = employees[g.id]
    return {
      id: g.id,
      name: employeeName(employees, g.id),
      department: emp?.department || "—",
      designation: emp?.designation || "—",
      category: emp?.category === "field" ? "field" : "office",
      known: !!emp,
      date: g.date,
      weekday: weekdayName(g.date),
      first,
      last,
      firstMin,
      lastMin,
      punchCount,
      incomplete,
      status,
      isLate,
      isHalf,
      lateMinutes,
      leftEarly,
      earlyMinutes,
      otMinutes,
      stayedLate,
      workMinutes,
      undertime,
      sources,
      projects,
    }
  })
}

// Manual corrections with a note (machine faults, office work outside):
//   onTime      → came on time; clears a late / half-day arrival
//   excuseEarly → left early for office work; no early-leave deduction
//   present     → was at work but the machine missed it; adds the day
// corrections: { "<employeeId>|<YYYY-MM-DD>": { onTime, excuseEarly, present, note } }
export const applyCorrections = (records, corrections, employees = {}) => {
  if (!corrections || !Object.keys(corrections).length) return records
  const seen = new Set()
  const out = records.map((r) => {
    const k = `${r.id}|${r.date}`
    const c = corrections[k]
    if (!c) return r
    seen.add(k)
    const fixed = { ...r, corrected: c }
    if (c.onTime && (r.isLate || r.isHalf)) {
      fixed.status = STATUS.PRESENT
      fixed.isLate = false
      fixed.isHalf = false
      fixed.lateMinutes = 0
    }
    if (c.excuseEarly) fixed.earlyExcused = true
    return fixed
  })
  // "present" on a day with no punches at all → a manual record for that day
  for (const [k, c] of Object.entries(corrections)) {
    if (!c?.present || seen.has(k)) continue
    const [id, date] = k.split("|")
    const emp = employees[id]
    out.push({
      id: Number(id),
      name: employeeName(employees, id),
      department: emp?.department || "—",
      designation: emp?.designation || "—",
      category: emp?.category === "field" ? "field" : "office",
      known: !!emp,
      date,
      weekday: weekdayName(date),
      first: null,
      last: null,
      punchCount: 0,
      incomplete: false,
      status: STATUS.PRESENT,
      isLate: false,
      isHalf: false,
      lateMinutes: 0,
      leftEarly: false,
      earlyMinutes: 0,
      otMinutes: 0,
      stayedLate: false,
      workMinutes: 0,
      undertime: 0,
      sources: ["manual"],
      projects: [],
      corrected: c,
    })
  }
  return out
}

// A day off for this person? (field staff have no weekend; holidays apply to all)
export const isOffDayFor = (iso, category, settings) =>
  weekendFor(category, settings).includes(parseISODate(iso).getDay()) ||
  (settings.holidays || []).includes(iso)

// The pasted data's date span — drives "absent" math and report headers.
export const getPeriod = (records, settings) => {
  if (!records.length) return { from: null, to: null, workingDays: 0 }
  let from = records[0].date
  let to = records[0].date
  for (const r of records) {
    if (r.date < from) from = r.date
    if (r.date > to) to = r.date
  }
  return {
    from,
    to,
    workingDays: workingDaysBetween(from, to, settings.weekendDays, settings.holidays),
  }
}

// Per-employee monthly summary. Includes active employees with NO punches
// (fully absent) so the owner can see who never showed up.
export const buildSummary = (records, settings, employees, period) => {
  const map = {}

  const ensure = (id) => {
    if (!map[id]) {
      const emp = employees[id]
      map[id] = {
        id: Number(id),
        name: employeeName(employees, id),
        employee_code: String(emp?.employee_code || "").trim(),
        department: emp?.department || "—",
        designation: emp?.designation || "—",
        salary: emp?.salary || 0,
        joinDate: emp?.joinDate || "",
        category: emp?.category === "field" ? "field" : "office",
        active: emp ? emp.active !== false : true,
        known: !!emp,
        presentDays: 0,
        onTimeDays: 0,
        lateDays: 0,
        halfDays: 0,
        incompleteDays: 0,
        leftEarlyDays: 0,
        earlyHalfDays: 0, // left before office end on a working day → half day
        holidayWorkedDays: 0, // worked on a weekend / holiday → extra day's pay
        workDayPresent: 0, // present on scheduled working days (absence math)
        stayedLateDays: 0,
        workMinutes: 0,
        otMinutes: 0,
        lateMinutes: 0,
        dates: new Set(),
      }
    }
    return map[id]
  }

  for (const r of records) {
    const s = ensure(r.id)
    s.dates.add(r.date)
    s.presentDays++
    s.workMinutes += r.workMinutes
    s.otMinutes += r.otMinutes
    s.lateMinutes += r.lateMinutes
    if (r.status === STATUS.PRESENT) s.onTimeDays++
    if (r.isLate) s.lateDays++
    if (r.isHalf) s.halfDays++
    if (r.incomplete) s.incompleteDays++
    if (r.leftEarly) s.leftEarlyDays++
    if (r.stayedLate) s.stayedLateDays++
    const off = isOffDayFor(r.date, s.category, settings)
    if (off) s.holidayWorkedDays++
    else s.workDayPresent++
    // Leaving before office end costs half a day for office staff — on working
    // days AND on a worked Friday/holiday (that day still earns its extra day's
    // pay) — unless already a half-day arrival or excused (office work outside).
    if (
      settings.earlyLeaveHalfDay !== false &&
      s.category !== "field" &&
      r.leftEarly &&
      !r.isHalf &&
      !r.earlyExcused
    )
      s.earlyHalfDays++
  }

  // Add active employees who never punched in during the period.
  for (const id of Object.keys(employees)) {
    if (employees[id].active !== false) ensure(id)
  }

  const rows = Object.values(map).map((s) => {
    // Expected working days, respecting a mid-period join date.
    const effFrom =
      s.joinDate && s.joinDate > period.from ? s.joinDate : period.from
    // Field workers have no weekend, so every day in range is a working day.
    const weekend = weekendFor(s.category, settings)
    const expected =
      effFrom && effFrom <= period.to
        ? workingDaysBetween(effFrom, period.to, weekend, settings.holidays)
        : 0

    // Only compute absence for employees who actually appear in the data.
    // Punch logs can't tell "absent all month" from "not employed / on leave",
    // so a zero-punch active employee is flagged (noData), never auto-penalised.
    const noData = s.presentDays === 0
    // Only presence on working days covers working days — a worked Friday is
    // holiday work (paid extra), it must not cancel a weekday absence.
    const absentDays = noData ? 0 : Math.max(0, expected - s.workDayPresent)
    const scheduledDays = Math.max(s.presentDays, absentDays + s.presentDays)
    const attendanceRate = noData
      ? null
      : scheduledDays > 0
        ? s.presentDays / scheduledDays
        : 0
    const avgWorkMinutes =
      s.presentDays > 0 ? Math.round(s.workMinutes / s.presentDays) : 0

    return {
      ...s,
      dates: undefined,
      noData,
      expectedDays: expected,
      absentDays,
      attendanceRate,
      avgWorkMinutes,
      otHours: s.otMinutes / 60,
    }
  })

  return rows.sort((a, b) => a.id - b.id)
}

// Company-wide roll-up for the dashboard.
export const buildDashboard = (records, summary, period) => {
  const totals = {
    employees: summary.filter((s) => s.presentDays > 0 || s.active).length,
    activeWithData: summary.filter((s) => s.presentDays > 0).length,
    workingDays: period.workingDays,
    presentDays: 0,
    onTimeDays: 0,
    lateDays: 0,
    halfDays: 0,
    incompleteDays: 0,
    absentDays: 0,
    otMinutes: 0,
    workMinutes: 0,
  }

  for (const s of summary) {
    totals.presentDays += s.presentDays
    totals.onTimeDays += s.onTimeDays
    totals.lateDays += s.lateDays
    totals.halfDays += s.halfDays
    totals.incompleteDays += s.incompleteDays
    totals.absentDays += s.absentDays
    totals.otMinutes += s.otMinutes
    totals.workMinutes += s.workMinutes
  }

  totals.onTimeRate =
    totals.presentDays > 0 ? totals.onTimeDays / totals.presentDays : 0
  totals.attendanceRate =
    totals.presentDays + totals.absentDays > 0
      ? totals.presentDays / (totals.presentDays + totals.absentDays)
      : 0
  totals.otHours = totals.otMinutes / 60

  // Attendance volume per calendar date in the period (for the bar strip).
  const perDate = {}
  for (const r of records) {
    if (!perDate[r.date])
      perDate[r.date] = { date: r.date, present: 0, late: 0, absent: 0 }
    perDate[r.date].present++
    if (r.isLate || r.isHalf) perDate[r.date].late++
  }
  const byDate = Object.values(perDate).sort((a, b) =>
    a.date < b.date ? -1 : 1,
  )

  const ranked = summary.filter((s) => s.presentDays > 0 || s.absentDays > 0)
  const topLate = [...ranked]
    .filter((s) => s.lateDays > 0)
    .sort((a, b) => b.lateDays - a.lateDays)
    .slice(0, 6)
  const topAbsent = [...ranked]
    .filter((s) => s.absentDays > 0)
    .sort((a, b) => b.absentDays - a.absentDays)
    .slice(0, 6)
  const perfect = ranked
    .filter(
      (s) =>
        s.presentDays > 0 &&
        s.lateDays === 0 &&
        s.halfDays === 0 &&
        s.absentDays === 0 &&
        s.incompleteDays === 0,
    )
    .sort((a, b) => b.presentDays - a.presentDays)

  // Active employees with no punches at all this period — review, don't penalise.
  const noData = summary.filter((s) => s.noData && s.active)

  return { totals, byDate, topLate, topAbsent, perfect, noData }
}

// Employee IDs seen in the data but not in the directory — prompt to register.
export const findUnknownIds = (records, employees) => {
  const seen = new Set()
  for (const r of records) if (!employees[r.id]) seen.add(r.id)
  return [...seen].sort((a, b) => a - b)
}
