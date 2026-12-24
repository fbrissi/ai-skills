// nfse-technical-note-analysis helpers. The issue fixtures are bodies the fbrissi/github-actions nfse-watch watcher
// wrote for each change type (one issue per official item, later changes as comments).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { deflateRawSync } from "node:zlib";
import { METHOD, KINDS, diffRows, main, parseIssue, readFiles, unzip, xlsxDiff, xlsxRows, xsdComponents, xsdDiff } from "../../.rulesync/skills/nfse-technical-note-analysis/scripts/nfse-change.mjs";

const FIXTURES = join(import.meta.dirname, "..", "fixtures", "nfse");
const issue = (name) => JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));

// Minimal zip writer (stored or deflated entries).
function zip(entries, { deflate = false } = {}) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const raw = Buffer.from(content);
    const data = deflate ? deflateRawSync(raw) : raw;
    const fileName = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(deflate ? 8 : 0, 10);
    header.writeUInt32LE(data.length, 20);
    header.writeUInt32LE(raw.length, 24);
    header.writeUInt16LE(fileName.length, 28);
    header.writeUInt32LE(offset, 42);
    parts.push(local, fileName, data);
    central.push(header, fileName);
    offset += 30 + fileName.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

const SCHEMA_V1 = `<?xml version="1.0"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <!-- DPS v1.02 -->
  <xs:complexType name="TCServ">
    <xs:sequence>
      <xs:element name="cServ" type="TSCodServ"/>
      <xs:element name="xDescServ" type="TSDesc" minOccurs="0"/>
    </xs:sequence>
  </xs:complexType>
  <xs:simpleType name="TSTpMoeda">
    <xs:restriction base="xs:string">
      <xs:enumeration value="986"/>
      <xs:enumeration value="840"/>
      <xs:maxLength value="3"/>
    </xs:restriction>
  </xs:simpleType>
</xs:schema>`;
const SCHEMA_V2 = SCHEMA_V1.replace('minOccurs="0"', 'minOccurs="1"')
  .replace('<xs:enumeration value="840"/>', '<xs:enumeration value="978"/>')
  .replace("</xs:sequence>", '  <xs:element name="vAjusteBC" type="TSDec"/>\n    </xs:sequence>')
  .replace('<xs:attribute name="x"/>', "");

const workbook = (rows) => {
  const strings = [...new Set(rows.flat())];
  const sheet = rows.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="s"><v>${strings.indexOf(value)}</v></c>`).join("")}</row>`).join("");
  return zip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="DPS" sheetId="1"/></sheets></workbook>',
    "xl/sharedStrings.xml": `<sst>${strings.map((value) => `<si><t>${value}</t></si>`).join("")}</sst>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheet}</sheetData></worksheet>`
  }, { deflate: true });
};

describe("watcher issues", () => {
  it("reads a technical note issue and its later version from the comments", () => {
    const parsed = parseIssue(issue("technical-note-updated"));
    assert.deepEqual(parsed.items, ["nt:015"]);
    assert.deepEqual(parsed.changes.map((change) => [change.kind, change.change, change.source]), [
      ["annex", "added", "body"],
      ["technical-note", "added", "body"],
      ["technical-note", "added", "comment 1"]
    ]);
    assert.equal(parsed.changes[2].version, "1.01");
    assert.ok(parsed.changes.every((change) => change.item === "nt:015"));
  });

  it("reads a follow-up issue with only the delta and the issue it follows", () => {
    const parsed = parseIssue(issue("technical-note-follow-up"));
    assert.equal(parsed.follows, 2);
    assert.deepEqual(parsed.changes.map((change) => change.version), ["1.02"]);
  });

  it("reads a schedule item with its deadline and before/after dates", () => {
    const parsed = parseIssue(issue("schedule-changed"));
    assert.deepEqual(parsed.items, ["schedule:nt-009:release-4"]);
    assert.deepEqual(parsed.deadline, { restricted: "2027-01-22", production: "2027-02-08" });
    const latest = parsed.changes.at(-1);
    assert.deepEqual([latest.kind, latest.change, latest.dates.production], ["schedule", "changed", "2027-02-08"]);
    assert.match(latest.before.cells[2].text, /01\/02\/2027/);
  });

  it("flags an issue whose only pending change is cosmetic", () => {
    const fixture = issue("xsd-cosmetic");
    const parsed = parseIssue(fixture);
    assert.equal(parsed.cosmeticOnly, false);
    const handled = parsed.changes.filter((change) => !change.cosmetic).map((change) => change.id);
    const after = parseIssue({ ...fixture, comments: [...fixture.comments, { author: { login: "maintainer" }, authorAssociation: "COLLABORATOR", body: `<!-- nfse-compliance handled ids=${handled.join(",")} -->\nTracked.` }] });
    assert.equal(after.cosmeticOnly, true);
    assert.deepEqual(after.changes.filter((change) => !change.handled).map((change) => change.cosmetic), [true]);
  });

  it("does not flag an issue whose changes are all handled as cosmetic", () => {
    const fixture = issue("api-reverted");
    const ids = parseIssue(fixture).changes.map((change) => change.id);
    const handled = parseIssue({ ...fixture, comments: [...fixture.comments, { author: { login: "maintainer" }, authorAssociation: "MEMBER", body: `<!-- nfse-compliance handled ids=${ids.join(",")} -->\nTracked.` }] });
    assert.equal(handled.changes.every((change) => change.handled), true);
    assert.equal(handled.cosmeticOnly, false);
  });

  it("ignores a handled marker from an untrusted commenter", () => {
    const fixture = issue("api-reverted");
    const ids = parseIssue(fixture).changes.map((change) => change.id);
    const marker = `<!-- nfse-compliance handled ids=${ids.join(",")} -->`;
    const outsider = parseIssue({ ...fixture, comments: [...fixture.comments, { author: { login: "stranger" }, authorAssociation: "NONE", body: marker }] });
    assert.equal(outsider.changes.some((change) => change.handled), false);
    const anonymous = parseIssue({ ...fixture, comments: [...fixture.comments, { body: marker }] });
    assert.equal(anonymous.changes.some((change) => change.handled), false);
    // The real `gh issue view --json comments` shape of an app: login without `[bot]`, association NONE.
    const app = { author: { login: "github-actions" }, authorAssociation: "NONE", body: marker };
    const withApp = { ...fixture, comments: [...fixture.comments, app] };
    assert.equal(parseIssue(withApp).changes.some((change) => change.handled), false);
    assert.equal(parseIssue(withApp, { handledBy: ["other-app"] }).changes.some((change) => change.handled), false);
    assert.equal(parseIssue(withApp, { handledBy: ["github-actions"] }).changes.every((change) => change.handled), true);
    assert.equal(parseIssue(withApp, { handledBy: ["github-actions[bot]"] }).changes.every((change) => change.handled), true);
    const rest = { ...fixture, comments: [...fixture.comments, { ...app, author: { login: "github-actions[bot]" } }] };
    assert.equal(parseIssue(rest, { handledBy: ["github-actions"] }).changes.every((change) => change.handled), true);
  });

  it("reads API and removal changes", () => {
    const api = parseIssue(issue("api-reverted"));
    assert.deepEqual(api.changes.map((change) => [change.kind, change.change]), [["api", "changed"], ["api", "changed"]]);
    const removed = parseIssue(issue("technical-note-removed"));
    assert.deepEqual(removed.changes.map((change) => change.change), ["added", "removed"]);
    assert.equal(removed.changes[1].after, null);
  });

  it("refuses unknown versions and kinds, and has an analysis method for every kind", () => {
    assert.throws(() => parseIssue({ body: '<!-- nfse-watch-data {"v":2,"id":"a","kind":"news"} -->' }), /version 2/);
    assert.throws(() => parseIssue({ body: '<!-- nfse-watch-data {"v":1,"id":"a","kind":"tweet"} -->' }), /unknown change kind/);
    assert.deepEqual(Object.keys(METHOD).sort(), [...KINDS].sort());
    assert.deepEqual(parseIssue({ body: "" }).changes, []);
  });
});

describe("xsd-diff", () => {
  it("lists component paths with type, occurrences, and facets, without comments", () => {
    const components = xsdComponents(SCHEMA_V1);
    assert.deepEqual(components.get("TCServ/xDescServ"), { kind: "element", facets: {}, type: "TSDesc", minOccurs: "0" });
    assert.deepEqual(components.get("TSTpMoeda").facets, { enumeration: ["986", "840"], maxLength: ["3"] });
    assert.equal(components.get("TSTpMoeda").base, "xs:string");
  });

  it("diffs two packages field by field, zip or directory", () => {
    const dir = mkdtempSync(join(tmpdir(), "nfse-xsd-"));
    mkdirSync(join(dir, "new"));
    writeFileSync(join(dir, "new", "DPS_v1.02.xsd"), SCHEMA_V2);
    writeFileSync(join(dir, "new", "evento.xsd"), '<xs:schema><xs:element name="evt"/></xs:schema>');
    writeFileSync(join(dir, "old.zip"), zip({ "schemas/DPS_v1.02.xsd": SCHEMA_V1, "schemas/tipos.xsd": "<xs:schema/>" }, { deflate: true }));
    const result = xsdDiff(readFiles(join(dir, "old.zip"), ".xsd"), readFiles(join(dir, "new"), ".xsd"));
    assert.deepEqual(result.files.map((file) => [file.file, file.change]), [["DPS_v1.02.xsd", "changed"], ["evento.xsd", "added"], ["tipos.xsd", "removed"]]);
    const dps = result.files[0].components;
    assert.deepEqual(dps.find((entry) => entry.path === "TCServ/xDescServ").differences, { minOccurs: { before: "0", after: "1" } });
    assert.deepEqual(dps.find((entry) => entry.path === "TSTpMoeda").differences, { enumeration: { added: ["978"], removed: ["840"] } });
    assert.equal(dps.find((entry) => entry.path === "TCServ/vAjusteBC").change, "added");
    assert.equal(xsdDiff(new Map([["a.xsd", SCHEMA_V1]]), new Map([["a.xsd", SCHEMA_V1.replace("<!-- DPS v1.02 -->", "")]])).unchanged, true);
    const removed = xsdDiff(new Map([["a.xsd", SCHEMA_V2]]), new Map([["a.xsd", SCHEMA_V1]]));
    assert.ok(removed.files[0].components.some((entry) => entry.change === "removed" && entry.path === "TCServ/vAjusteBC"));
  });
});

describe("xlsx-diff", () => {
  it("reads rows per sheet and diffs them, counting repeated rows", () => {
    const before = workbook([["Campo", "Tipo"], ["tpMoeda", "N"], ["cServ", "C"]]);
    const after = workbook([["Campo", "Tipo"], ["tpMoeda", "C"], ["cServ", "C"], ["vAjusteBC", "N"]]);
    assert.deepEqual(xlsxRows(before), { DPS: ["Campo\tTipo", "tpMoeda\tN", "cServ\tC"] });
    assert.deepEqual(xlsxDiff(before, after).sheets, [{ sheet: "DPS", change: "changed", added: ["tpMoeda\tC", "vAjusteBC\tN"], removed: ["tpMoeda\tN"] }]);
    assert.equal(xlsxDiff(before, before).unchanged, true);
    assert.deepEqual(diffRows(["a", "a", "b"], ["a", "b", "b"]), { added: ["b"], removed: ["a"] });
  });

  it("reports added and removed sheets", () => {
    const other = zip({ "xl/workbook.xml": '<workbook><sheets><sheet name="Eventos"/></sheets></workbook>', "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>' });
    const result = xlsxDiff(workbook([["Campo"]]), other);
    assert.deepEqual(result.sheets.map((sheet) => [sheet.sheet, sheet.change]), [["DPS", "removed"], ["Eventos", "added"]]);
  });
});

describe("cli", () => {
  it("prints the changes, the diffs, and the usage", () => {
    const dir = mkdtempSync(join(tmpdir(), "nfse-cli-"));
    writeFileSync(join(dir, "old.xlsx"), workbook([["a"]]));
    writeFileSync(join(dir, "new.xlsx"), workbook([["b"]]));
    writeFileSync(join(dir, "old.zip"), zip({ "a.xsd": SCHEMA_V1 }));
    writeFileSync(join(dir, "new.zip"), zip({ "a.xsd": SCHEMA_V2 }));
    let out = "";
    const write = (text) => (out = text);
    const changes = main(["changes", join(FIXTURES, "technical-note-updated.json"), "--handled", "d7a911103d16"], write);
    assert.equal(changes.changes[0].handled, true);
    assert.match(changes.changes[0].method, /xlsx-diff/);
    assert.equal(JSON.parse(out).number, 2);
    assert.equal(main(["xlsx-diff", join(dir, "old.xlsx"), join(dir, "new.xlsx")], write).unchanged, false);
    assert.equal(main(["xsd-diff", join(dir, "old.zip"), join(dir, "new.zip")], write).files.length, 1);
    const byAgent = main(["changes", join(FIXTURES, "technical-note-updated.json"), "--handled-by", "github-actions"], write);
    assert.equal(byAgent.changes.some((change) => change.handled), false);
    assert.throws(() => main(["changes"], write), /usage/);
    assert.throws(() => main(["xsd-diff", "a"], write), /usage/);
    assert.throws(() => main(["xlsx-diff"], write), /usage/);
    assert.throws(() => main(["nope"], write), /usage/);
    assert.throws(() => unzip(Buffer.from("no")), /not a zip/);
  });
});
