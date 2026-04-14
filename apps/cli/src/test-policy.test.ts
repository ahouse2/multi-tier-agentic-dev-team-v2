import { describe, expect, test } from "bun:test";
import { classifyTestOutcome } from "./test-policy";

describe("classifyTestOutcome", () => {
  test("does not fail review mode when the target repository has no tests", () => {
    const result = classifyTestOutcome(
      "review",
      1,
      "No tests found, exiting with code 1\nRun with `--passWithNoTests` to exit with code 0"
    );

    expect(result.shouldFailRun).toBe(false);
    expect(result.status).toBe("skipped");
  });

  test("fails execute mode when the target repository test command exits non-zero", () => {
    const result = classifyTestOutcome(
      "execute",
      1,
      "AssertionError: boom"
    );

    expect(result.shouldFailRun).toBe(true);
    expect(result.status).toBe("failed");
  });
});
