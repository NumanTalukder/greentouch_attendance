"use client"

import { useMemo, useState } from "react"
import Modal from "./Modal"
import { Badge, Icon } from "../ui"
import { blankEmployee, officeFirst } from "@/lib/constants"

const inputCls =
  "rounded-md border border-slate-200 bg-white px-2 py-1 text-sm outline-none focus:border-emerald-400 dark:border-slate-700 dark:bg-slate-950"

export default function EmployeesModal({
  employees,
  setEmployees,
  unknownIds = [],
  currency = "৳",
  onClose,
}) {
  const [search, setSearch] = useState("")
  const [newId, setNewId] = useState("")
  const [newName, setNewName] = useState("")

  const ids = useMemo(() => {
    const q = search.trim().toLowerCase()
    return Object.keys(employees)
      .filter((id) => {
        const e = employees[id]
        return (
          !q ||
          `${e.name} ${id} ${e.employee_code || ""} ${e.department} ${e.designation}`
            .toLowerCase()
            .includes(q)
        )
      })
      .sort((a, b) => officeFirst(employees[a], employees[b]) || Number(a) - Number(b))
  }, [employees, search])

  const patch = (id, key, value) =>
    setEmployees((prev) => ({ ...prev, [id]: { ...prev[id], [key]: value } }))

  // employee_code: required and unique (case-insensitive) — needed to finalise a month
  const codeOwners = useMemo(() => {
    const m = {}
    for (const [id, e] of Object.entries(employees)) {
      const k = String(e.employee_code || "").trim().toUpperCase()
      if (k) (m[k] ||= []).push(id)
    }
    return m
  }, [employees])
  const codeIssue = (id, e) => {
    const k = String(e.employee_code || "").trim().toUpperCase()
    if (!k) return e.active === false ? "" : "Required to finalise a month"
    const others = (codeOwners[k] || []).filter((x) => x !== id)
    return others.length ? `Also used by ${others.map((x) => employees[x]?.name || `#${x}`).join(", ")}` : ""
  }
  const missingCodes = Object.entries(employees).filter(
    ([, e]) => e.active !== false && !String(e.employee_code || "").trim(),
  ).length
  const dupCodes = Object.values(codeOwners).filter((v) => v.length > 1).length

  const remove = (id) =>
    setEmployees((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })

  const add = (id, name = "") => {
    const key = String(id).trim()
    if (!key) return alert("ID is required")
    if (employees[key]) return alert("That ID already exists")
    setEmployees((prev) => ({ ...prev, [key]: blankEmployee(name) }))
    setNewId("")
    setNewName("")
  }

  return (
    <Modal
      title="Employees"
      subtitle="Names, departments and salaries used across attendance & payroll"
      width="max-w-4xl"
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between">
          <span className="text-sm text-slate-400">
            {Object.keys(employees).length} employees · saved automatically
          </span>
          <button
            onClick={onClose}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-600"
          >
            Done
          </button>
        </div>
      }
    >
      {(missingCodes > 0 || dupCodes > 0) && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-300">
          <Icon.alert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {missingCodes > 0 && <><b>{missingCodes}</b> active employee{missingCodes > 1 ? "s have" : " has"} no employee code. </>}
            {dupCodes > 0 && <><b>{dupCodes}</b> code{dupCodes > 1 ? "s are" : " is"} used twice. </>}
            Every employee in a month&apos;s payroll needs a unique code (e.g. GT-001) before the month can be finalised for Accounts.
          </span>
        </div>
      )}

      {/* Unregistered IDs from the pasted data */}
      {unknownIds.length > 0 && (
        <div className="mb-4 rounded-lg border border-violet-200 bg-violet-50 p-3 dark:border-violet-900/50 dark:bg-violet-900/20">
          <p className="mb-2 text-sm font-medium text-violet-800 dark:text-violet-300">
            IDs in your data without a name
          </p>
          <div className="flex flex-wrap gap-2">
            {unknownIds.map((id) => (
              <button
                key={id}
                onClick={() => add(id)}
                className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-violet-700 shadow-sm hover:bg-violet-100 dark:bg-slate-800 dark:text-violet-300"
              >
                <Icon.plus className="w-3 h-3" /> Add #{id}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search + quick add */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400">
            <Icon.search className="w-4 h-4" />
          </span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search employees…"
            className={`${inputCls} w-full py-1.5 pl-8`}
          />
        </div>
        <input
          value={newId}
          onChange={(e) => setNewId(e.target.value.replace(/\D/g, ""))}
          placeholder="ID"
          className={`${inputCls} w-20`}
        />
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New employee name"
          className={`${inputCls} w-48`}
        />
        <button
          onClick={() => add(newId, newName)}
          className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-600"
        >
          <Icon.plus className="w-4 h-4" /> Add
        </button>
      </div>

      {/* Employee cards */}
      <div className="space-y-2">
        {ids.map((id) => {
          const e = employees[id]
          return (
            <div
              key={id}
              className={`rounded-lg border p-3 ${
                e.active === false
                  ? "border-slate-200 bg-slate-50 opacity-70 dark:border-slate-800 dark:bg-slate-950/40"
                  : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/40"
              }`}
            >
              <div className="flex items-center gap-2">
                <Badge tone="slate">#{id}</Badge>
                {e.payGroup && (
                  <Badge tone={e.payGroup === "director" ? "violet" : "green"}>
                    {e.payGroup === "director" ? "Director" : "Staff"}
                  </Badge>
                )}
                {e.onMachine && (
                  <Badge tone="blue">machine{e.machineId ? ` ${e.machineId}` : ""}</Badge>
                )}
                <input
                  value={e.name}
                  onChange={(ev) => patch(id, "name", ev.target.value)}
                  className={`${inputCls} flex-1 font-medium`}
                  placeholder="Full name"
                />
                <label className="flex items-center gap-1 text-xs text-slate-500">
                  <input
                    type="checkbox"
                    checked={e.active !== false}
                    onChange={(ev) => patch(id, "active", ev.target.checked)}
                    className="accent-emerald-500"
                  />
                  Active
                </label>
                <button
                  onClick={() => remove(id)}
                  className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-900/20"
                  title="Remove employee"
                >
                  <Icon.trash className="w-4 h-4" />
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Field label="Employee code *">
                  {(() => {
                    const issue = codeIssue(id, e)
                    return (
                      <>
                        <input
                          value={e.employee_code || ""}
                          onChange={(ev) => patch(id, "employee_code", ev.target.value.replace(/[\t\r\n]/g, "").toUpperCase())}
                          placeholder="GT-001"
                          aria-invalid={!!issue}
                          className={`${inputCls} w-full font-mono ${issue ? "border-rose-400 focus:border-rose-500 dark:border-rose-700" : ""}`}
                        />
                        {issue && <span className="mt-0.5 block text-[11px] text-rose-600 dark:text-rose-400">{issue}</span>}
                      </>
                    )
                  })()}
                </Field>
                <Field label="Designation">
                  <input
                    value={e.designation || ""}
                    onChange={(ev) => patch(id, "designation", ev.target.value)}
                    className={`${inputCls} w-full`}
                  />
                </Field>
                <Field label="Department">
                  <input
                    value={e.department || ""}
                    onChange={(ev) => patch(id, "department", ev.target.value)}
                    className={`${inputCls} w-full`}
                  />
                </Field>
                <Field label="Category">
                  <select
                    value={e.category || "office"}
                    onChange={(ev) => patch(id, "category", ev.target.value)}
                    className={`${inputCls} w-full`}
                  >
                    <option value="office">Office (Fri off, 10+7/yr)</option>
                    <option value="field">Field (no weekend, 10+7/yr + 3/mo)</option>
                  </select>
                </Field>
                <Field label={`Salary (${currency})`}>
                  <input
                    type="number"
                    value={e.salary || 0}
                    onChange={(ev) => patch(id, "salary", Number(ev.target.value))}
                    className={`${inputCls} w-full tabular-nums`}
                  />
                </Field>
                <Field label="Join date">
                  <input
                    type="date"
                    value={e.joinDate || ""}
                    onChange={(ev) => patch(id, "joinDate", ev.target.value)}
                    className={`${inputCls} w-full`}
                  />
                </Field>
                <Field label="Phone">
                  <input
                    value={e.phone || ""}
                    onChange={(ev) => patch(id, "phone", ev.target.value)}
                    className={`${inputCls} w-full`}
                  />
                </Field>
              </div>
              {/* Salary sheet + attendance source */}
              <div className="mt-2 grid grid-cols-2 gap-2 rounded-md bg-slate-50 p-2 sm:grid-cols-6 dark:bg-slate-900/60">
                <Field label="Pay group">
                  <select
                    value={e.payGroup || ""}
                    onChange={(ev) => patch(id, "payGroup", ev.target.value)}
                    className={`${inputCls} w-full`}
                  >
                    <option value="">Not on sheet</option>
                    <option value="staff">Staff</option>
                    <option value="director">Director</option>
                  </select>
                </Field>
                <Field label="S.L order">
                  <input
                    type="number"
                    value={e.sheetOrder || ""}
                    onChange={(ev) => patch(id, "sheetOrder", Number(ev.target.value))}
                    className={`${inputCls} w-full tabular-nums`}
                  />
                </Field>
                <Field label="Attendance">
                  <label className="flex h-[30px] cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={!!e.onMachine}
                      onChange={(ev) => patch(id, "onMachine", ev.target.checked)}
                      className="accent-emerald-500"
                    />
                    On machine
                  </label>
                  <span className="mt-0.5 block text-[10px] leading-tight text-slate-400">
                    Ticked: pay uses attendance (absent, late, half day, OT)
                  </span>
                </Field>
                <Field label="Machine ID">
                  <input
                    value={e.machineId || ""}
                    disabled={!e.onMachine}
                    placeholder={e.onMachine ? "e.g. 12345" : "—"}
                    onChange={(ev) => patch(id, "machineId", ev.target.value.replace(/\D/g, ""))}
                    className={`${inputCls} w-full tabular-nums disabled:opacity-50`}
                  />
                </Field>
                <Field label="No. of increments">
                  <input
                    type="number"
                    value={e.incCount || ""}
                    onChange={(ev) => patch(id, "incCount", Number(ev.target.value))}
                    className={`${inputCls} w-full tabular-nums`}
                  />
                </Field>
                <Field label="Special inc.">
                  <input
                    type="number"
                    value={e.specialInc || ""}
                    onChange={(ev) => patch(id, "specialInc", Number(ev.target.value))}
                    className={`${inputCls} w-full tabular-nums`}
                  />
                </Field>
              </div>
            </div>
          )
        })}
        {ids.length === 0 && (
          <p className="py-8 text-center text-sm text-slate-400">
            No employees match “{search}”.
          </p>
        )}
      </div>
    </Modal>
  )
}

const Field = ({ label, children }) => (
  <label className="block">
    <span className="mb-0.5 block text-[11px] font-medium uppercase tracking-wide text-slate-400">
      {label}
    </span>
    {children}
  </label>
)
