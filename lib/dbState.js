// Server-only data access for MongoDB. Collections:
//   employees   — one document per employee (_id = employee id as string)
//   state       — singletons: _id "settings", _id "adjustments"
//   records      — one document per finalised month (_id = "YYYY-MM")
//   projects     — one document per work site (_id = project id)
import { getDb } from "./db"

// ---- singletons (settings, adjustments) ----
export async function getState(id, fallback = null) {
  const db = await getDb()
  const doc = await db.collection("state").findOne({ _id: id })
  return doc ? doc.data : fallback
}

export async function setState(id, data) {
  const db = await getDb()
  await db
    .collection("state")
    .updateOne(
      { _id: id },
      { $set: { data, updatedAt: new Date() } },
      { upsert: true },
    )
  return data
}

// Fine-grained update of a singleton: $set / $unset dotted paths under `data`,
// so concurrent editors only ever touch the values they changed.
export async function patchState(id, set = {}, unset = []) {
  const db = await getDb()
  const update = { $set: { updatedAt: new Date() } }
  for (const [path, v] of Object.entries(set)) update.$set[`data.${path}`] = v
  if (unset.length) update.$unset = Object.fromEntries(unset.map((p) => [`data.${p}`, ""]))
  await db.collection("state").updateOne({ _id: id }, update, { upsert: true })
}

// ---- employees (document per employee) ----
export async function getEmployees() {
  const db = await getDb()
  const docs = await db.collection("employees").find({}).toArray()
  const map = {}
  for (const d of docs) {
    const { _id, updatedAt, ...fields } = d
    map[_id] = fields
  }
  return map
}

export async function setEmployees(map) {
  const db = await getDb()
  const col = db.collection("employees")
  const ids = Object.keys(map || {})
  const ops = ids.map((id) => ({
    updateOne: {
      filter: { _id: id },
      update: { $set: { ...map[id], updatedAt: new Date() } },
      upsert: true,
    },
  }))
  // Remove employees that no longer exist in the map.
  ops.push({ deleteMany: { filter: { _id: { $nin: ids } } } })
  await col.bulkWrite(ops)
  return map
}

// ---- monthly payroll snapshots ("previous month records") ----
export async function listRecords() {
  const db = await getDb()
  const docs = await db
    .collection("records")
    .find({}, { projection: { rows: 0 } })
    .sort({ _id: -1 })
    .toArray()
  return docs.map(({ _id, ...rest }) => ({ month: _id, ...rest }))
}

export async function getRecord(month) {
  const db = await getDb()
  const doc = await db.collection("records").findOne({ _id: month })
  if (!doc) return null
  const { _id, ...rest } = doc
  return { month: _id, ...rest }
}

export async function saveRecord(month, data) {
  const db = await getDb()
  await db.collection("records").updateOne(
    { _id: month },
    { $set: { ...data, month, savedAt: new Date() } },
    { upsert: true },
  )
  return { month, ...data }
}

// Is a saved month frozen? (cheap check — no rows fetched)
export async function isRecordLocked(month) {
  const db = await getDb()
  const doc = await db
    .collection("records")
    .findOne({ _id: month }, { projection: { locked: 1 } })
  return !!doc?.locked
}

// Freeze / unfreeze a finalised month so a re-paste can't overwrite it.
// "Locked" and "finalised" are the same state; finalised_at / finalised_by
// record who froze it and when.
export async function setRecordLock(month, locked, by) {
  const db = await getDb()
  const now = new Date()
  await db.collection("records").updateOne(
    { _id: month },
    {
      $set: {
        locked: !!locked,
        lockedAt: locked ? now : null,
        lockedBy: locked ? by || null : null,
        finalised_at: locked ? now : null,
        finalised_by: locked ? by || null : null,
      },
    },
  )
  return { month, locked: !!locked }
}

// Finalise from the Payroll tab: store the full payroll snapshot (what the
// accounts export reads) and freeze the month in one write. Refuses a month
// that is already finalised. Returns false if it was already locked.
export async function finaliseRecord(month, data, by) {
  const db = await getDb()
  const now = new Date()
  try {
    const res = await db.collection("records").updateOne(
      { _id: month, locked: { $ne: true } },
      {
        $set: {
          ...data,
          month,
          savedAt: now,
          locked: true,
          lockedAt: now,
          lockedBy: by || null,
          finalised_at: now,
          finalised_by: by || null,
        },
      },
      { upsert: true },
    )
    return res.matchedCount + res.upsertedCount > 0
  } catch (e) {
    if (e?.code === 11000) return false // exists and is locked
    throw e
  }
}

// Months that are finalised (locked) — edits to them are refused.
export async function lockedMonths() {
  const db = await getDb()
  const docs = await db
    .collection("records")
    .find({ locked: true }, { projection: { _id: 1 } })
    .toArray()
  return new Set(docs.map((d) => d._id))
}

// ---- projects (work sites with a geofence) ----
export async function listProjects() {
  const db = await getDb()
  const docs = await db
    .collection("projects")
    .find({})
    .sort({ name: 1 })
    .toArray()
  return docs.map(({ _id, ...rest }) => ({ id: _id, ...rest }))
}

export async function saveProject(id, data) {
  const db = await getDb()
  const now = new Date()
  await db.collection("projects").updateOne(
    { _id: id },
    {
      $set: { ...data, updatedAt: now },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true },
  )
  return { id, ...data }
}

export async function getProject(id) {
  const db = await getDb()
  const doc = await db.collection("projects").findOne({ _id: id })
  if (!doc) return null
  const { _id, ...rest } = doc
  return { id: _id, ...rest }
}

export async function deleteProject(id) {
  const db = await getDb()
  await db.collection("projects").deleteOne({ _id: id })
  return { id }
}

// ---- attendance sessions (app check-in/out) ----
// One doc per work segment (check-in → check-out) on a project. String _id.
const cleanSession = (d) => {
  if (!d) return null
  const { _id, ...rest } = d
  return { id: _id, ...rest }
}

export async function getOpenSession(uid) {
  const db = await getDb()
  return cleanSession(
    await db.collection("attendance").findOne({ uid, checkOutAt: null }),
  )
}

export async function createSession(doc) {
  const db = await getDb()
  const _id =
    globalThis.crypto?.randomUUID?.() || `a_${Date.now()}${Math.random()}`
  await db.collection("attendance").insertOne({ _id, ...doc, createdAt: new Date() })
  return { id: _id }
}

export async function closeOpenSession(uid, fields) {
  const db = await getDb()
  const open = await db.collection("attendance").findOne({ uid, checkOutAt: null })
  if (!open) return null
  await db.collection("attendance").updateOne({ _id: open._id }, { $set: fields })
  return cleanSession({ ...open, ...fields })
}

export async function sessionsOn(uid, workDate) {
  const db = await getDb()
  const docs = await db
    .collection("attendance")
    .find({ uid, workDate })
    .sort({ checkInAt: 1 })
    .toArray()
  return docs.map(cleanSession)
}

// ---- admin review of pending (off-site / no-GPS) sessions ----
export async function listPending() {
  const db = await getDb()
  const docs = await db
    .collection("attendance")
    .find({ status: "pending" })
    .sort({ checkInAt: -1 })
    .toArray()
  return docs.map(cleanSession)
}

export async function countPending() {
  const db = await getDb()
  return db.collection("attendance").countDocuments({ status: "pending" })
}

// Currently-open sessions (checked in, not yet out) — the live board.
export async function openSessions() {
  const db = await getDb()
  const docs = await db
    .collection("attendance")
    .find({ checkOutAt: null })
    .sort({ checkInAt: 1 })
    .toArray()
  return docs.map(cleanSession)
}

// Approved sessions within a work-date range (for per-project hours & cost).
export async function approvedSessionsInRange(from, to) {
  const db = await getDb()
  const q = { status: "approved" }
  if (from && to) q.workDate = { $gte: from, $lte: to }
  const docs = await db.collection("attendance").find(q).sort({ checkInAt: 1 }).toArray()
  return docs.map(cleanSession)
}

// One employee's approved sessions for a month (for their self-view).
export async function sessionsForMonth(uid, month) {
  const db = await getDb()
  const docs = await db
    .collection("attendance")
    .find({ uid, status: "approved", workDate: { $gte: `${month}-01`, $lte: `${month}-31` } })
    .sort({ checkInAt: 1 })
    .toArray()
  return docs.map(cleanSession)
}

// Approved sessions that can feed payroll (linked to a real employee).
export async function listApprovedSessions() {
  const db = await getDb()
  const docs = await db
    .collection("attendance")
    .find({ status: "approved", employeeId: { $ne: null } })
    .sort({ checkInAt: 1 })
    .toArray()
  return docs.map(cleanSession)
}

export async function reviewSession(id, status, by) {
  const db = await getDb()
  await db
    .collection("attendance")
    .updateOne(
      { _id: id },
      { $set: { status, reviewedBy: by, reviewedAt: new Date() } },
    )
  return { id, status }
}

// ---- users / logins (_id = lowercased username) ----
// Full doc incl. passwordHash — server-only, used by the login route.
export async function getUser(username) {
  const db = await getDb()
  return db.collection("users").findOne({ _id: String(username).toLowerCase() })
}

// Safe list for the admin UI — never includes password hashes.
export async function listUsers() {
  const db = await getDb()
  const docs = await db
    .collection("users")
    .find({}, { projection: { passwordHash: 0 } })
    .sort({ _id: 1 })
    .toArray()
  return docs.map(({ _id, ...rest }) => ({ username: _id, ...rest }))
}

export async function saveUser(username, fields) {
  const db = await getDb()
  const id = String(username).toLowerCase()
  const now = new Date()
  await db.collection("users").updateOne(
    { _id: id },
    { $set: { ...fields, updatedAt: now }, $setOnInsert: { createdAt: now } },
    { upsert: true },
  )
  return { username: id }
}

export async function deleteUser(username) {
  const db = await getDb()
  await db.collection("users").deleteOne({ _id: String(username).toLowerCase() })
  return { username }
}

// ---- employees: fine-grained edits (no whole-map overwrite) ----
export async function patchEmployee(id, fields) {
  const db = await getDb()
  const { _id, ...rest } = fields || {}
  await db
    .collection("employees")
    .updateOne({ _id: String(id) }, { $set: { ...rest, updatedAt: new Date() } }, { upsert: true })
}

export async function removeEmployee(id) {
  const db = await getDb()
  await db.collection("employees").deleteOne({ _id: String(id) })
}

// ---- machine punches (ZKTeco exports), one document per month ----
// Stored as "id|date|time" strings so $addToSet de-duplicates atomically:
// pasting the same export twice (or overlapping exports) never doubles a punch.
export async function listMachineMonths() {
  const db = await getDb()
  const docs = await db
    .collection("machine")
    .find({}, { projection: { punches: 0 } })
    .sort({ _id: -1 })
    .toArray()
  return docs.map(({ _id, count, updatedAt, updatedBy }) => ({
    month: _id,
    count: count || 0,
    updatedAt,
    updatedBy: updatedBy || null,
  }))
}

export async function getMachineMonth(month) {
  const db = await getDb()
  const doc = await db.collection("machine").findOne({ _id: month })
  return (doc?.punches || []).map((s) => {
    const [id, date, time] = s.split("|")
    return { id: Number(id), date, time }
  })
}

export async function addMachinePunches(month, keys, by) {
  const db = await getDb()
  const col = db.collection("machine")
  const before = (await col.findOne({ _id: month }, { projection: { count: 1 } }))?.count || 0
  await col.updateOne(
    { _id: month },
    { $addToSet: { punches: { $each: keys } }, $set: { updatedAt: new Date(), updatedBy: by || null } },
    { upsert: true },
  )
  const [row] = await col
    .aggregate([{ $match: { _id: month } }, { $project: { n: { $size: "$punches" } } }])
    .toArray()
  const total = row?.n || 0
  await col.updateOne({ _id: month }, { $set: { count: total } })
  return { month, added: total - before, total }
}

export async function deleteMachineMonth(month) {
  const db = await getDb()
  await db.collection("machine").deleteOne({ _id: month })
}
