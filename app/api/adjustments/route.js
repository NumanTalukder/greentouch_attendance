import { NextResponse } from "next/server"
import { dbConfigured } from "@/lib/db"
import { getState, setState, patchState, lockedMonths } from "@/lib/dbState"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const noDb = () =>
  NextResponse.json({ ok: false, error: "no-db" }, { status: 503 })
const fail = (e) =>
  NextResponse.json({ ok: false, error: e?.message || "error" }, { status: 503 })

export async function GET() {
  if (!dbConfigured()) return noDb()
  try {
    return NextResponse.json({ ok: true, data: await getState("adjustments", {}) })
  } catch (e) {
    return fail(e)
  }
}

export async function PUT(req) {
  if (!dbConfigured()) return noDb()
  try {
    const next = (await req.json()) || {}
    // a finalised month keeps exactly what is stored — a whole-object save
    // from any tab can't change it
    const locked = await lockedMonths()
    if (locked.size) {
      const current = await getState("adjustments", {})
      for (const m of locked) {
        if (current[m] !== undefined) next[m] = current[m]
        else delete next[m]
      }
    }
    await setState("adjustments", next)
    return NextResponse.json({ ok: true, locked: [...locked] })
  } catch (e) {
    return fail(e)
  }
}

// PATCH [{ month, field, key, value }]  — value null = remove.
// Only the changed month/field/employee values are written, so two people
// editing at once never overwrite each other's numbers.
const FIELDS = new Set([
  "ot", "penalty", "bonus", "advance", "leaveEarned", "leaveSick", "leaveMonthly",
  "ait", "otAdjust", "days", "otDays", "lateCut", "corrections", "holidayWork",
])
export async function PATCH(req) {
  if (!dbConfigured()) return noDb()
  try {
    const ops = await req.json()
    if (!Array.isArray(ops) || ops.length > 500)
      return NextResponse.json({ ok: false, error: "expected a list of changes" }, { status: 400 })
    const set = {}
    const unset = []
    const locked = await lockedMonths()
    const refused = new Set()
    for (const o of ops) {
      if (!/^\d{4}-\d{2}$/.test(o?.month || "") || !FIELDS.has(o?.field) || !/^[\w-]{1,40}$/.test(String(o?.key ?? "")))
        return NextResponse.json({ ok: false, error: "bad change" }, { status: 400 })
      // finalised months are read-only (OT approvals, leave, bonus, penalty, advance …)
      if (locked.has(o.month)) {
        refused.add(o.month)
        continue
      }
      const path = `${o.month}.${o.field}.${o.key}`
      if (o.value === null || o.value === undefined) unset.push(path)
      else set[path] = o.value
    }
    if (Object.keys(set).length || unset.length) await patchState("adjustments", set, unset)
    return NextResponse.json({
      ok: true,
      applied: ops.length - [...ops].filter((o) => refused.has(o.month)).length,
      locked: [...refused],
    })
  } catch (e) {
    return fail(e)
  }
}
