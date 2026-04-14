import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Dashboard } from "./App";

describe("Dashboard", () => {
  test("renders orchestrator, teams, and run summaries", () => {
    const html = renderToStaticMarkup(
      <Dashboard
        health="ready"
        orchestrator="Atlas"
        teams={[
          { name: "Architecture", lead: "Kepler", specialists: ["Lattice", "Vector", "Relay"] },
          { name: "Verification", lead: "Sentinel", specialists: ["Probe", "Shield", "Gauge"] }
        ]}
        runs={[
          { id: "run-1", status: "running", title: "Improve the platform" },
          { id: "run-2", status: "completed", title: "Validate the runtime" }
        ]}
      />
    );

    expect(html).toContain("Atlas");
    expect(html).toContain("Architecture");
    expect(html).toContain("Improve the platform");
    expect(html).toContain("running");
  });
});
