import assert from "node:assert/strict";
import { test } from "node:test";

import { MissingFieldError } from "../fields.ts";
import { renderHtml, renderText } from "../render.ts";
import { reportReady } from "./report-ready.ts";

const fields = {
  name: "Mia",
  title: "Sales in March",
  report: "r-88",
};

test("builds the message", () => {
  const message = reportReady.build(fields);

  assert.equal(message.subject, "Your report is ready: Sales in March");
  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "The report “Sales in March” is ready to download.",
    "The link works for 24 hours.",
  ]);
});

test("adds the rows when it is known", () => {
  const message = reportReady.build({ ...fields, rows: "1200" });

  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "The report “Sales in March” is ready to download.",
    "It has 1200 rows.",
    "The link works for 24 hours.",
  ]);
});

test("links to the right page", () => {
  assert.deepEqual(reportReady.build(fields).action, {
    label: "Download the report",
    path: "/reports/r-88",
    expiresInHours: 24,
  });
});

test("encodes the report in the link", () => {
  const message = reportReady.build({ ...fields, report: "a/b c" });

  assert.equal(message.action?.path, "/reports/a%2Fb%20c");
});

test("renders as plain text", () => {
  const text = renderText(reportReady.build({ ...fields, rows: "1200" }), "https://desk.example.com");

  assert.deepEqual(text.split("\n\n"), [
    "Hi Mia,",
    "The report “Sales in March” is ready to download.",
    "It has 1200 rows.",
    "The link works for 24 hours.",
    "Download the report: https://desk.example.com/reports/r-88",
  ]);
});

test("renders as HTML", () => {
  const html = renderHtml(reportReady.build({ ...fields, rows: "1200" }), "https://desk.example.com");

  assert.deepEqual(html.split("\n"), [
    "<p>Hi Mia,</p>",
    "<p>The report “Sales in March” is ready to download.</p>",
    "<p>It has 1200 rows.</p>",
    "<p>The link works for 24 hours.</p>",
    "<p><a href=\"https://desk.example.com/reports/r-88\">Download the report</a></p>",
  ]);
});

test("needs every field", () => {
  for (const name of Object.keys(fields)) {
    assert.throws(() => reportReady.build({ ...fields, [name]: undefined }), MissingFieldError, name);
  }
});

test("goes to customers", () => {
  assert.equal(reportReady.audience, "customer");
  assert.deepEqual(reportReady.channels, ["email", "app"]);
  assert.equal(reportReady.mandatory, false);
});
