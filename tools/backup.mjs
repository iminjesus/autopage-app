// One file holding everything, and back again.
//
// The markings are the only part of this app that cannot be got back. A
// score can be opened again and a tempo set again in ten seconds; a year of
// a teacher writing on a pupil's music, and the pupil writing back, exists
// nowhere else. It lives in a browser's storage, in a tab, on a phone, and
// browsers clear site data when they are short of room without asking.
//
// The markings file that gets emailed is not this. It is one score, to one
// person, and it says so itself: "never the voice takes, which are
// megabytes… and never which folder it came from". Forty scores would be
// forty emails and would still carry no people, no folders, no per-score key
// or tempo, no practice, no recordings, and no record of which scores there
// were.
import {
  pack, unpack, toBase64, fromBase64, packBackup, readBackup, countBackup,
  FORMAT, NOT_SAVED,
} from "../backup.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// --- Bytes survive the trip ----------------------------------------------
{
  const bytes = new Uint8Array(1024);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7 + 13) % 256;
  const back = fromBase64(toBase64(bytes));
  check(back.length === bytes.length && back.every((v, i) => v === bytes[i]),
    "a thousand bytes come back as themselves");
}
{
  // Every byte value, including the ones that are not characters.
  const all = new Uint8Array(256);
  for (let i = 0; i < 256; i++) all[i] = i;
  const back = fromBase64(toBase64(all));
  check(back.every((v, i) => v === i), "and so does every value a byte can hold");
}
{
  // The chunking. A PDF behind a spread is a stack overflow on every engine,
  // and it is one that only happens to people with something worth keeping.
  const big = new Uint8Array(400_000);
  for (let i = 0; i < big.length; i++) big[i] = i % 251;
  let back = null;
  try {
    back = fromBase64(toBase64(big));
  } catch (err) {
    check(false, `four hundred kilobytes threw: ${err.message}`);
  }
  check(back && back.length === big.length && back[399_999] === big[399_999],
    "a four hundred kilobyte score does not blow the stack");
}

// --- The shapes that are actually stored ---------------------------------
//
// Checked against the kinds of value rather than any record's shape, which
// is how the packer is written: one that knows a score has `bytes` is one
// that silently drops the next field somebody adds, and the day you find
// out is the day you need the backup.
{
  const score = {
    id: "b11ff7eee7d77641",
    bytes: new Uint8Array([1, 2, 3, 250, 255]).buffer,
    name: "Joy to the World.pdf",
    page: 2,
    thumb: "data:image/png;base64,AAA",
    from: null,
    at: 1766000000000,
  };
  const back = unpack(await pack(score));
  check(back.id === score.id && back.name === score.name && back.page === 2,
    "a score record keeps its fields");
  check(back.from === null && back.at === score.at, "including the empty and numeric ones");
  const b = new Uint8Array(back.bytes);
  check(b.length === 5 && b[3] === 250 && b[4] === 255,
    `and its bytes, exactly: ${[...b].join(",")}`);
}
{
  // The store holds plain strings too — "last" is one — so a packer that
  // assumes objects loses the pointer to the score you had open.
  check(unpack(await pack("b11ff7eee7d77641")) === "b11ff7eee7d77641",
    "a value that is just a string survives");
  check(unpack(await pack(7)) === 7 && unpack(await pack(true)) === true,
    "and numbers and flags");
  check(unpack(await pack(null)) === null && unpack(await pack(undefined)) === null,
    "and nothing at all");
}
{
  const ink = {
    id: "abc", at: 1766000000000,
    pages: { 1: [{ p: [0.1, 0.2, 0.3], w: 0.003, c: "#f00" }], 3: [] },
  };
  const back = unpack(await pack(ink));
  check(same(back, ink), `ink comes back unchanged: ${JSON.stringify(back).slice(0, 60)}`);
}
{
  const when = new Date(1766000000000);
  const back = unpack(await pack({ when }));
  check(back.when instanceof Date && back.when.getTime() === when.getTime(),
    "a date is still a date");
}
{
  const take = { id: "t1", at: 1, ms: 2500, by: "Teacher", blob: new Blob([new Uint8Array([9, 8, 7])], { type: "audio/webm" }) };
  const back = unpack(await pack(take));
  check(back.blob instanceof Blob && back.blob.type === "audio/webm",
    `a voice take is still a blob of the same kind: ${back.blob?.type}`);
  const got = new Uint8Array(await back.blob.arrayBuffer());
  check(got.length === 3 && got[0] === 9 && got[2] === 7, `with its audio in it: ${[...got]}`);
}
{
  // Deep, because a pin's thread is a list of objects inside a record.
  const cue = { cues: [{ id: "p1", log: [{ memo: "louder", at: 1, by: "Teacher" }] }] };
  check(same(unpack(await pack(cue)), cue), "a pin's conversation survives the nesting");
}

// --- The file ------------------------------------------------------------
{
  const file = await packBackup({
    build: "2026-12-22a",
    local: { "autopage.people": "[{\"name\":\"caleb\"}]", "autopage-yt-key": "SECRET" },
    stores: {
      scores: [{ key: "abc", value: { id: "abc", bytes: new Uint8Array([1, 2]).buffer } }],
      takes: [{ key: "t1", value: { id: "t1", ms: 10 } }],
    },
  });
  check(file.volti === FORMAT, `the file says which format it is: ${file.volti}`);
  check(file.build === "2026-12-22a" && file.at > 0, "and which build wrote it, and when");
  check(file.local["autopage.people"].includes("caleb"), "the people are in it");

  // The one thing deliberately left out.
  check(!("autopage-yt-key" in file.local),
    `the YouTube key is not: ${JSON.stringify(Object.keys(file.local))}`);
  check(NOT_SAVED.includes("autopage-yt-key"), "and the file says which key that is");
  check(!JSON.stringify(file).includes("SECRET"),
    "and it is nowhere else in the file either");

  const text = JSON.stringify(file);
  const read = readBackup(text);
  check(read.local["autopage.people"].includes("caleb"), "and it reads back out again");
  const n = countBackup(read);
  check(n.keys === 1 && n.rows === 2, `counted for saying so: ${n.keys} settings, ${n.rows} records`);
  const score = unpack(read.stores.scores[0].value);
  check(new Uint8Array(score.bytes)[1] === 2, "with the bytes intact through JSON");
}

// --- A file that is not one ----------------------------------------------
//
// It throws rather than half-reading: a restore that half works is worse
// than one that refuses, because the half it did is now mixed in with what
// was there.
for (const [text, why] of [
  ["not json at all", "a text file"],
  ["{}", "json with nothing in it"],
  ['{"volti":"one"}', "a version that is not a number"],
  ['[1,2,3]', "a list"],
]) {
  let threw = "";
  try { readBackup(text); } catch (err) { threw = err.message; }
  check(threw.includes("not a Volti backup"), `${why} is refused: "${threw}"`);
}
{
  let threw = "";
  try { readBackup(JSON.stringify({ volti: FORMAT + 1 })); } catch (err) { threw = err.message; }
  check(threw.includes("newer version"), `a newer format says so rather than guessing: "${threw}"`);
}

console.log(bad ? `${bad} FAILED` : "everything goes into one file and comes back out");
process.exit(bad ? 1 : 0);
