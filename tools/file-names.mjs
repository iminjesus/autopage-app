// What a file is called when it lands in somebody's folder.
//
// "학생별로 폴더가 있고… 대표 파일이름으로 곡과 날짜는 자동으로 부여되도록
// 해줘… 이름도 넣어줘."
//
// A teacher keeping a folder per student is the archive. What makes it one
// is that nothing has to be typed: the piece, who it is for, and the day,
// in that order, so a folder groups by song and then reads as a list of
// weeks. Year first, local day — a Tuesday evening lesson filed as Wednesday
// is one nobody can find on the day they remember it.
import { chromium } from "playwright-core";
import { executablePath } from "./browser.mjs";
import { stamp } from "../dates.js";

let bad = 0;
const check = (ok, line) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${line}`); };

const b = await chromium.launch({ executablePath });
const p = await (await b.newContext({ viewport: { width: 412, height: 915 } })).newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

await p.goto("http://localhost:8123/index.html", { waitUntil: "networkidle" });
await p.setInputFiles("#fileInput", `${new URL(".", import.meta.url).pathname}../fixtures/menuet-in-g.pdf`);
await p.waitForFunction(() => window.__autopage.state.pageCount === 4, null, { timeout: 25000 });
await p.waitForTimeout(600);

// Caught on the way out of the share sheet, which is where the name is used.
const names = await p.evaluate(async () => {
  const a = window.__autopage;
  const out = [];
  const canShare = navigator.canShare;
  const share = navigator.share;
  const picker = window.showSaveFilePicker;
  delete window.showSaveFilePicker;
  navigator.canShare = () => true;
  navigator.share = async (d) => { out.push(d.files[0].name); };
  const type = (id, v) => {
    const el = document.getElementById(id);
    el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  try {
    // Something to send.
    a.openLinkCard([0.4, 0.4]);
    document.getElementById("memoTabType").click();
    type("memoText", "watch the left hand");
    document.getElementById("linkSave").click();
    await new Promise((r) => setTimeout(r, 400));

    await a.sendMarks(null, { asFile: true }).catch(() => {});  // saved, addressed to nobody
    await a.backupEverything().catch(() => {});                 // before a name is set
    type("myName", "jayden");
    await a.sendMarks({ name: "caleb", mail: "" }, { asFile: true }).catch(() => {});
    await a.backupEverything().catch(() => {});
    return out;
  } finally {
    navigator.canShare = canShare;
    navigator.share = share;
    if (picker) window.showSaveFilePicker = picker;
  }
});

const today = stamp();
const [toNobody, backupPlain, toCaleb, backupNamed] = names;

check(toNobody === `menuet-in-g ${today} markings.txt`,
  `the piece and the day: "${toNobody}"`);
check(toCaleb === `menuet-in-g caleb ${today} markings.txt`,
  `and who it is for, when it is for somebody: "${toCaleb}"`);

// The one that caught the first go at this. plainName falls back to "score"
// for an empty name, so a send addressed to nobody came out as
// "menuet-in-g score 2026-12-22 markings.txt" — a file for a person called
// score. An absent name asks for nothing rather than for a default.
check(!toNobody.includes("score"),
  `a send addressed to nobody is not addressed to "score": "${toNobody}"`);

check(backupPlain === `volti backup ${today}.txt`,
  `a backup says the day: "${backupPlain}"`);
check(backupNamed === `volti backup jayden ${today}.txt`,
  `and whose it is, once that has been said: "${backupNamed}"`);

// The piece first, so a folder groups by song before it groups by week.
check(toCaleb.indexOf("menuet-in-g") < toCaleb.indexOf(today),
  "the song sorts before the date, not the other way round");

console.log("ERRORS:", errs.length ? errs : "none");
await b.close();
console.log(bad ? `${bad} FAILED` : "files name themselves, and a folder reads as a list of lessons");
process.exit(bad || errs.length ? 1 : 0);
