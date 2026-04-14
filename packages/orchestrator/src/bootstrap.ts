import type { OrgConfig } from "../../core/src/contracts";
import { RuntimeStore } from "../../core/src/db";

export interface RunTopologyResult {
  threadsCreated: number;
  assignmentsCreated: number;
}

export class OrchestratorEngine {
  public constructor(
    private readonly store: RuntimeStore,
    private readonly org: OrgConfig
  ) {}

  public bootstrapRun(runId: string, title: string, prompt: string): RunTopologyResult {
    const orchestratorThreadId = this.store.createThread(
      runId,
      "orchestrator",
      `${this.org.orchestrator.callsign} command thread`
    );

    let threadsCreated = 1;
    let assignmentsCreated = 0;

    for (const team of this.org.teams) {
      const channel = slugify(team.name);
      const teamThreadId = this.store.createThread(runId, channel, `${team.name} team thread`);
      threadsCreated += 1;

      const leadAssignmentId = this.store.createAssignment({
        runId,
        teamName: team.name,
        agentCallsign: team.lead.callsign,
        role: "lead",
        title: `${team.name} lead assignment for ${title}`
      });
      assignmentsCreated += 1;

      this.store.appendThreadMessage({
        threadId: orchestratorThreadId,
        assignmentId: leadAssignmentId,
        authorCallsign: this.org.orchestrator.callsign,
        kind: "delegation",
        body: `${this.org.orchestrator.callsign} delegated ${team.name} planning to ${team.lead.callsign}.`
      });
      this.store.appendThreadMessage({
        threadId: teamThreadId,
        assignmentId: leadAssignmentId,
        authorCallsign: team.lead.callsign,
        kind: "brief",
        body: `${team.lead.callsign} received: ${prompt}`
      });

      for (const specialist of team.specialists) {
        const specialistAssignmentId = this.store.createAssignment({
          runId,
          teamName: team.name,
          agentCallsign: specialist.callsign,
          role: "specialist",
          title: `${team.name} specialist assignment for ${title}`,
          parentAssignmentId: leadAssignmentId
        });
        assignmentsCreated += 1;

        this.store.appendThreadMessage({
          threadId: teamThreadId,
          assignmentId: specialistAssignmentId,
          authorCallsign: team.lead.callsign,
          kind: "delegation",
          body: `${team.lead.callsign} assigned ${specialist.callsign} to support ${team.name}.`
        });
      }
    }

    return {
      threadsCreated,
      assignmentsCreated
    };
  }
}

function slugify(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
}
