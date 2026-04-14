export interface TestOutcome {
  shouldFailRun: boolean;
  status: "passed" | "skipped" | "failed";
  reason?: string;
}

export function classifyTestOutcome(
  mode: "review" | "execute" | "validate" | "doctor",
  exitCode: number,
  output: string
): TestOutcome {
  if (exitCode === 0) {
    return { shouldFailRun: false, status: "passed" };
  }

  const normalized = output.toLowerCase();
  if (mode === "review" && normalized.includes("no tests found")) {
    return {
      shouldFailRun: false,
      status: "skipped",
      reason: "Target repository does not define matching tests for the detected command"
    };
  }

  return {
    shouldFailRun: true,
    status: "failed"
  };
}
