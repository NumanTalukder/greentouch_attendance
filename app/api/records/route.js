import { NextResponse } from "next/server"
import { dbConfigured } from "@/lib/db"
import {
  listRecords,
  getRecord,
  saveRecord,
  isRecordLocked,
  setRecordLock,
  finaliseRecord,
} from "@/lib/dbState"
import { buildAccountsExport } from "@/lib/accountsExport"
import { recordSummary } from "@/lib/records"
import { currentUser } from "@/lib/serverAuth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const noDb = () =>
  NextResponse.json({ ok: false, error: "no-db" }, { status: 503 })
const fail = (e) =>
  NextResponse.json({ ok: false, error: e?.message || "error" }, { status: 503 })

// GET /api/records            -> list of saved months (metadata only)
// GET /api/records?month=YYYY-MM -> one full month snapshot
export async function GET(req) {
  if (!dbConfigured()) return noDb()
  try {
    const month = new URL(req.url).searchParams.get("month")
    const data = month ? await getRecord(month) : await listRecords()
    return NextResponse.json({ ok: true, data })
  } catch (e) {
    return fail(e)
  }
}

// POST /api/records
//   { month, action: "finalise", period, payroll } -> store the full payroll
//        snapshot and freeze the month (refused if codes are missing/duplicated,
//        a row's net pay fails the accounts formula, or it is already final)
//   { month, action: "lock" | "unlock" | "unfinalise" } -> freeze / unfreeze
//   { month, period, totals, rows }              -> save/replace a snapshot
//                                                   (refused if the month is locked)
export async function POST(req) {
  if (!dbConfigured()) return noDb()
  try {
    const body = await req.json()
    if (!body?.month)
      return NextResponse.json(
        { ok: false, error: "month required" },
        { status: 400 },
      )

    if (body.action === "finalise") {
      if (!/^\d{4}-\d{2}$/.test(body.month) || !Array.isArray(body.payroll?.rows))
        return NextResponse.json({ ok: false, error: "month and payroll rows required" }, { status: 400 })
      // same checks the export makes — never finalise a month accounts can't import
      const check = buildAccountsExport({ month: body.month, rows: body.payroll.rows })
      if (!check.ok)
        return NextResponse.json({ ok: false, errors: check.errors, error: check.errors[0] }, { status: 422 })
      const user = await currentUser()
      const done = await finaliseRecord(
        body.month,
        { period: body.period || null, payroll: body.payroll, ...recordSummary(body.payroll) },
        user?.name || user?.uid || "admin",
      )
      if (!done)
        return NextResponse.json(
          { ok: false, locked: true, error: `${body.month} is already finalised. Un-finalise it first.` },
          { status: 409 },
        )
      return NextResponse.json({ ok: true, month: body.month, locked: true })
    }

    // Lock / unlock (un-finalise) a month.
    if (body.action === "lock" || body.action === "unlock" || body.action === "unfinalise") {
      const user = await currentUser()
      const res = await setRecordLock(
        body.month,
        body.action === "lock",
        user?.name || user?.uid || "admin",
      )
      return NextResponse.json({ ok: true, ...res })
    }

    // Never overwrite a locked (paid) month.
    if (await isRecordLocked(body.month))
      return NextResponse.json(
        {
          ok: false,
          locked: true,
          error: `${body.month} is locked. Unlock it before saving again.`,
        },
        { status: 409 },
      )

    const { month, ...rest } = body
    await saveRecord(month, rest)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return fail(e)
  }
}
