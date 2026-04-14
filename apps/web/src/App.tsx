import React, { useEffect, useState } from "react";
import "./styles.css";

export interface TeamView {
  name: string;
  lead: string;
  specialists: string[];
}

export interface RunView {
  id: string;
  status: string;
  title: string;
}

interface DashboardProps {
  health: string;
  orchestrator: string;
  teams: TeamView[];
  runs: RunView[];
}

interface OrgResponse {
  orchestrator: {
    callsign: string;
  };
  teams: Array<{
    name: string;
    lead: {
      callsign: string;
    };
    specialists: Array<{
      callsign: string;
    }>;
  }>;
}

export function Dashboard(props: DashboardProps) {
  return (
    <main className="dashboard-shell">
      <section className="hero-card">
        <p className="eyebrow">Multi-Tier Agentic Dev Team v2</p>
        <h1>Atlas Control Surface</h1>
        <p className="hero-copy">
          Local-first orchestration with live team topology, SQLite-backed state, and Obsidian-aware knowledge flow.
        </p>
        <div className="status-row">
          <span className={`status-pill status-${props.health}`}>{props.health}</span>
          <span className="orchestrator-pill">Orchestrator: {props.orchestrator}</span>
        </div>
      </section>

      <section className="grid">
        <article className="panel">
          <h2>Teams</h2>
          <div className="team-list">
            {props.teams.map((team) => (
              <section key={team.name} className="team-card">
                <h3>{team.name}</h3>
                <p className="team-lead">Lead: {team.lead}</p>
                <p className="team-specialists">{team.specialists.join(", ")}</p>
              </section>
            ))}
          </div>
        </article>

        <article className="panel">
          <h2>Runs</h2>
          <div className="run-list">
            {props.runs.length > 0 ? props.runs.map((run) => (
              <section key={run.id} className="run-card">
                <p className="run-status">{run.status}</p>
                <h3>{run.title}</h3>
                <p className="run-id">{run.id}</p>
              </section>
            )) : <p className="empty-state">No runs loaded yet.</p>}
          </div>
        </article>
      </section>
    </main>
  );
}

export function App() {
  const [health, setHealth] = useState("loading");
  const [orchestrator, setOrchestrator] = useState("Atlas");
  const [teams, setTeams] = useState<TeamView[]>([]);
  const [runs, setRuns] = useState<RunView[]>([]);

  useEffect(() => {
    let disposed = false;

    async function load(): Promise<void> {
      try {
        const [healthResponse, orgResponse, runsResponse] = await Promise.all([
          fetch("/health"),
          fetch("/api/org"),
          fetch("/api/runs")
        ]);
        const healthPayload = await healthResponse.json() as { status?: string };
        const orgPayload = await orgResponse.json() as OrgResponse;
        const runsPayload = await runsResponse.json() as {
          runs?: Array<{ id: string; status: string; title: string }>;
        };

        if (disposed) {
          return;
        }

        setHealth(healthPayload.status ?? "unknown");
        setOrchestrator(orgPayload.orchestrator.callsign);
        setTeams(
          orgPayload.teams.map((team) => ({
            name: team.name,
            lead: team.lead.callsign,
            specialists: team.specialists.map((specialist) => specialist.callsign)
          }))
        );
        setRuns(runsPayload.runs ?? []);
      } catch {
        if (!disposed) {
          setHealth("degraded");
        }
      }
    }

    void load();
    return () => {
      disposed = true;
    };
  }, []);

  return (
    <Dashboard
      health={health}
      orchestrator={orchestrator}
      teams={teams}
      runs={runs}
    />
  );
}
