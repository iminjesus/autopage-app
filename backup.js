/**
 * Everything on this device, in one file, and back again.
 *
 * The markings are the only part of this app that cannot be got back. A
 * score can be opened again, a tempo set again in ten seconds, a key worked
 * out from the chords — but a year of a teacher writing on a pupil's music,
 * and the pupil writing back, exists nowhere else. It lives in this
 * browser's own storage, in a tab, on a phone. Browsers clear site data when
 * they are short of room and they do not ask first.
 *
 * So: one file, holding everything, readable without this app if it ever
 * comes to that. JSON, because a backup nobody can open is a backup nobody
 * can trust, and because a format with no build step behind it will still
 * open in five years.
 *
 * What is not in it: the YouTube key. It is a credential, the file is going
 * to be emailed to somebody or parked in a shared folder, and a key that can
 * be spent is not markings.
 */

export const FORMAT = 1;
export const NOT_SAVED = ["autopage-yt-key"];

/** Base64 in chunks, because a megabyte of arguments is not a function call. */
export function toBase64(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  // 32k at a time. String.fromCharCode(...a) with a whole PDF behind the
  // spread is a stack overflow on every engine — and it is a stack overflow
  // that only happens to people with something worth backing up.
  const CHUNK = 0x8000;
  let s = "";
  for (let i = 0; i < b.length; i += CHUNK) {
    s += String.fromCharCode.apply(null, b.subarray(i, i + CHUNK));
  }
  return btoa(s);
}

export function fromBase64(text) {
  const s = atob(String(text ?? ""));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/**
 * One value, made of things JSON has.
 *
 * Written against the *kinds* of value rather than the shape of any record,
 * on purpose. A packer that knows a score has `bytes` and a take has a blob
 * is a packer that silently drops the next field anybody adds — and the way
 * you find that out is the day you need the backup.
 */
export async function pack(value) {
  if (value === null || value === undefined) return null;
  const t = typeof value;
  if (t === "string" || t === "number" || t === "boolean") return value;
  if (Array.isArray(value)) return Promise.all(value.map(pack));
  if (value instanceof Date) return { $date: value.getTime() };
  if (typeof Blob !== "undefined" && value instanceof Blob) {
    return { $blob: toBase64(new Uint8Array(await value.arrayBuffer())), type: value.type || "" };
  }
  if (value instanceof ArrayBuffer) return { $bytes: toBase64(new Uint8Array(value)) };
  if (ArrayBuffer.isView(value)) {
    return { $bytes: toBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
  }
  if (t === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = await pack(v);
    return out;
  }
  // A function, a symbol: nothing that was ever stored. Dropping it quietly
  // is right — it cannot have been data.
  return null;
}

/** And back. Synchronous: a Blob can be built from bytes without waiting. */
export function unpack(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(unpack);
  if (typeof value.$date === "number") return new Date(value.$date);
  if (typeof value.$blob === "string") {
    const bytes = fromBase64(value.$blob);
    return typeof Blob !== "undefined"
      ? new Blob([bytes], { type: value.type || "" })
      : bytes;
  }
  if (typeof value.$bytes === "string") return fromBase64(value.$bytes).buffer;
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = unpack(v);
  return out;
}

/** The file, from what was read off the device. */
export async function packBackup({ local = {}, stores = {}, build = "" } = {}) {
  const kept = {};
  for (const [k, v] of Object.entries(local)) {
    if (!NOT_SAVED.includes(k)) kept[k] = v;
  }
  const packedStores = {};
  for (const [name, rows] of Object.entries(stores)) {
    packedStores[name] = await Promise.all(
      rows.map(async (row) => ({ key: row.key, value: await pack(row.value) }))
    );
  }
  return { volti: FORMAT, at: Date.now(), build, local: kept, stores: packedStores };
}

/**
 * What is in a file, or why it is not a backup.
 *
 * Throws rather than returning something half-read: a restore that half
 * works is worse than one that refuses, because the half it did is now
 * mixed in with what was there.
 */
export function readBackup(text) {
  let got;
  try {
    got = JSON.parse(text);
  } catch (err) {
    throw new Error("that file is not a Volti backup");
  }
  if (!got || typeof got !== "object" || typeof got.volti !== "number") {
    throw new Error("that file is not a Volti backup");
  }
  if (got.volti > FORMAT) {
    throw new Error("that backup was made by a newer version of Volti");
  }
  return {
    at: got.at ?? 0,
    build: got.build ?? "",
    local: got.local && typeof got.local === "object" ? got.local : {},
    stores: got.stores && typeof got.stores === "object" ? got.stores : {},
  };
}

/** How much there is, for saying so before and after. */
export function countBackup({ local = {}, stores = {} }) {
  const rows = Object.values(stores).reduce((n, list) => n + (list?.length ?? 0), 0);
  return { keys: Object.keys(local).length, rows };
}
