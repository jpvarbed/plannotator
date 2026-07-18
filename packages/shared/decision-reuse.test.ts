import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  loadPlanDecision,
  planDecisionKey,
  savePlanDecision,
} from "./storage";
import { resolveReuseDecisions } from "./config";

const PROJECT = "acme";
const SESSION = "session-1";
const PLAN = "# Ship it\n\n- step one\n- step two\n";

let dataDir = "";
let previousDataDir: string | undefined;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "plannotator-decision-reuse-"));
  previousDataDir = process.env.PLANNOTATOR_DATA_DIR;
  process.env.PLANNOTATOR_DATA_DIR = dataDir;
});

afterEach(() => {
  if (previousDataDir === undefined) delete process.env.PLANNOTATOR_DATA_DIR;
  else process.env.PLANNOTATOR_DATA_DIR = previousDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

describe("plan decision reuse", () => {
  test("records and reuses an approval for an identical plan in the same session", () => {
    expect(loadPlanDecision(PROJECT, SESSION, PLAN)).toBeNull();

    savePlanDecision(PROJECT, SESSION, PLAN, { approved: true, permissionMode: "acceptEdits" });

    const record = loadPlanDecision(PROJECT, SESSION, PLAN);
    expect(record?.approved).toBe(true);
    expect(record?.permissionMode).toBe("acceptEdits");
    expect(record?.project).toBe(PROJECT);
    expect(record?.sessionId).toBe(SESSION);
  });

  test("a denial is never recorded, so it always re-opens", () => {
    savePlanDecision(PROJECT, SESSION, PLAN, { approved: false });
    expect(loadPlanDecision(PROJECT, SESSION, PLAN)).toBeNull();
  });

  test("normalized-identical plans (CRLF / trailing whitespace) share a decision", () => {
    savePlanDecision(PROJECT, SESSION, PLAN, { approved: true });
    const crlf = PLAN.replace(/\n/g, "\r\n") + "\n\n  ";
    expect(planDecisionKey(PROJECT, SESSION, crlf)).toBe(planDecisionKey(PROJECT, SESSION, PLAN));
    expect(loadPlanDecision(PROJECT, SESSION, crlf)?.approved).toBe(true);
  });

  test("a substantively different plan does not reuse the decision", () => {
    savePlanDecision(PROJECT, SESSION, PLAN, { approved: true });
    expect(loadPlanDecision(PROJECT, SESSION, PLAN + "- step three\n")).toBeNull();
  });

  test("a different session does not inherit the approval", () => {
    savePlanDecision(PROJECT, SESSION, PLAN, { approved: true });
    expect(loadPlanDecision(PROJECT, "session-2", PLAN)).toBeNull();
  });

  test("without a session id nothing is recorded or reused", () => {
    savePlanDecision(PROJECT, "", PLAN, { approved: true });
    expect(loadPlanDecision(PROJECT, "", PLAN)).toBeNull();
  });

  test("the same plan+session in a different project does not share a decision", () => {
    savePlanDecision(PROJECT, SESSION, PLAN, { approved: true });
    expect(loadPlanDecision("other", SESSION, PLAN)).toBeNull();
  });

  test("an empty plan is never recorded or reused", () => {
    savePlanDecision(PROJECT, SESSION, "   \n  ", { approved: true });
    expect(loadPlanDecision(PROJECT, SESSION, "   \n  ")).toBeNull();
  });

  test("a corrupt record reads as a miss, never a false decision", () => {
    savePlanDecision(PROJECT, SESSION, PLAN, { approved: true });
    const path = join(dataDir, "decisions", `${planDecisionKey(PROJECT, SESSION, PLAN)}.json`);
    writeFileSync(path, "not json{", "utf-8");
    expect(loadPlanDecision(PROJECT, SESSION, PLAN)).toBeNull();
  });
});

describe("resolveReuseDecisions", () => {
  const prev = process.env.PLANNOTATOR_REUSE_DECISIONS;
  afterEach(() => {
    if (prev === undefined) delete process.env.PLANNOTATOR_REUSE_DECISIONS;
    else process.env.PLANNOTATOR_REUSE_DECISIONS = prev;
  });

  test("defaults to false", () => {
    delete process.env.PLANNOTATOR_REUSE_DECISIONS;
    expect(resolveReuseDecisions({})).toBe(false);
  });

  test("config enables it, env overrides config", () => {
    delete process.env.PLANNOTATOR_REUSE_DECISIONS;
    expect(resolveReuseDecisions({ reuseDecisions: true })).toBe(true);
    process.env.PLANNOTATOR_REUSE_DECISIONS = "false";
    expect(resolveReuseDecisions({ reuseDecisions: true })).toBe(false);
  });
});
