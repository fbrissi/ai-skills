// Deterministic scoring of a review: no model and no network.

const SEVERITY = "critical|high|medium|low";
const FINDING = new RegExp(`^\\s*(?:#+\\s*)?(?:\\d+[.)]|[-*])\\s*[*_\`\\[]+(${SEVERITY})[\\]*_\`:]+\\s*\\S`, "i");
const FIELD = /^\s*[*_`]*(?:Review|Grade|Findings|Coverage|Covered|Not covered|Ticket|Not confirmed|Published|review-verdict)[*_`]*\s*:/i;
const VERDICT = /^review-verdict: (approve|changes|partial)$/;

const field = (lines, name) => {
  const pattern = new RegExp(`^\\s*[*_\`]*${name}[*_\`]*\\s*:[*_\`]*\\s*(.*)$`, "i");
  return lines.map((line) => line.match(pattern)?.[1]).find((value) => value !== undefined);
};

/** Reads the output format of the skill, with or without Markdown around it. */
export function parseReview(text) {
  const lines = text.replace(/\r/g, "").split("\n");
  const findings = [];
  let current = null;
  for (const [index, line] of lines.entries()) {
    const start = line.match(FINDING);
    // Text at the margin after a blank line is no longer part of a list item. Under a heading it is.
    const leavesList = current?.inList && index > 0 && lines[index - 1].trim() === "" && /^\S/.test(line);
    if (start) {
      current = { severity: start[1].toLowerCase(), text: line.trim(), inList: !line.trim().startsWith("#") };
      findings.push(current);
    } else if (FIELD.test(line) || leavesList) {
      current = null;
    } else if (current) {
      current.text += `\n${line}`;
    }
  }

  const stars = field(lines, "Grade")?.match(/★+/)?.[0].length ?? null;
  const declared = field(lines, "Findings")?.match(/\d+/)?.[0];
  const last = lines.filter((line) => line.trim() !== "").at(-1) ?? "";
  return {
    findings: findings.map(({ severity, text: body }) => ({ severity, text: body.trim() })),
    declaredFindings: declared === undefined ? null : Number(declared),
    stars,
    partial: /^[*_`]*partial/i.test(field(lines, "Coverage") ?? ""),
    published: field(lines, "Published") ?? null,
    verdictLine: last.match(VERDICT)?.[1] ?? null,
  };
}

/** The verdict line, or for a skill version that has none, what its grade and coverage mean. */
export function conclusion(review) {
  if (review.verdictLine) return review.verdictLine;
  if (review.partial) return "partial";
  if (review.stars === null) return null;
  return review.stars === 5 ? "approve" : "changes";
}

function matches(finding, defect) {
  const names = defect.paths.flatMap((path) => [path, path.split("/").at(-1)]);
  return names.some((name) => finding.text.includes(name)) && defect.keywords.every((keyword) => new RegExp(keyword, "i").test(finding.text));
}

export function scoreReview(text, expected) {
  const review = parseReview(text);
  const material = review.findings.filter((finding) => finding.severity !== "low");
  const reported = (defect, findings) => findings.some((finding) => matches(finding, defect));
  const found = expected.planted.filter((defect) => reported(defect, material));
  const reached = conclusion(review);
  return {
    planted: expected.planted.length,
    found: found.length,
    foundAsLow: expected.planted.filter((defect) => !found.includes(defect) && reported(defect, review.findings)).length,
    falseFindings: material.filter((finding) => !expected.planted.some((defect) => matches(finding, defect))).length,
    verdictLineValid: review.verdictLine !== null,
    conclusion: reached,
    conclusionCorrect: reached === expected.verdict,
    // The parser missed something when the review declares another number of findings.
    parsedAll: review.declaredFindings === null || review.declaredFindings === review.findings.length,
  };
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** One row for a group of runs. Failed runs are counted, and left out of every other number. */
export function summarize(runs) {
  const valid = runs.filter((run) => !run.error);
  const sum = (value) => valid.reduce((total, run) => total + value(run), 0);
  return {
    runs: valid.length,
    failed: runs.length - valid.length,
    planted: sum((run) => run.score.planted),
    found: sum((run) => run.score.found),
    foundAsLow: sum((run) => run.score.foundAsLow),
    falseFindings: sum((run) => run.score.falseFindings),
    verdictLineValid: valid.filter((run) => run.score.verdictLineValid).length,
    conclusionCorrect: valid.filter((run) => run.score.conclusionCorrect).length,
    medianSeconds: valid.length ? median(valid.map((run) => run.durationMs)) / 1000 : 0,
    costUsd: sum((run) => run.costUsd),
    tokens: sum((run) => run.tokens),
    unparsed: valid.filter((run) => !run.score.parsedAll).length,
  };
}

export function report(runs, versions, cases) {
  const of = (version, id) => summarize(runs.filter((run) => run.version === version && (id === undefined || run.case === id)));
  const total = (title, value) => `| ${title} | ${versions.map((version) => value(of(version))).join(" | ")} |`;
  const lines = [
    `| | ${versions.join(" | ")} |`,
    `| --- |${versions.map(() => " --- |").join("")}`,
    total("Runs (failed)", (row) => `${row.runs} (${row.failed})`),
    total("Planted defects found", (row) => `${row.found}/${row.planted}`),
    total("Planted defects reported only as low", (row) => row.foundAsLow),
    total("False findings", (row) => row.falseFindings),
    total("Valid verdict line", (row) => `${row.verdictLineValid}/${row.runs}`),
    total("Correct conclusion", (row) => `${row.conclusionCorrect}/${row.runs}`),
    total("Median duration", (row) => `${row.medianSeconds.toFixed(0)} s`),
    total("Mean cost", (row) => `$${(row.runs ? row.costUsd / row.runs : 0).toFixed(3)}`),
    total("Mean tokens", (row) => (row.runs ? Math.round(row.tokens / row.runs) : 0)),
    total("Findings line that does not match the list", (row) => row.unparsed),
    "",
    "Per case: defects found, false findings, correct conclusions, median seconds, mean cost.",
    "",
    `| Case | ${versions.join(" | ")} |`,
    `| --- |${versions.map(() => " --- |").join("")}`,
  ];
  for (const id of cases) {
    const cells = versions.map((version) => {
      const row = of(version, id);
      if (row.runs === 0) return "-";
      return [row.planted ? `${row.found}/${row.planted}` : "n/a", row.falseFindings, `${row.conclusionCorrect}/${row.runs}`, `${row.medianSeconds.toFixed(0)} s`, `$${(row.costUsd / row.runs).toFixed(2)}`].join(" · ");
    });
    lines.push(`| ${id} | ${cells.join(" | ")} |`);
  }
  return lines.join("\n");
}
