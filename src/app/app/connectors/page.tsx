import {
  ConnectorsCatalog,
  type ConnectorStatus,
} from "@/components/connectors-catalog";
import { requirePageViewer } from "@/lib/auth";
import { discordBotConfigured } from "@/lib/discord/config";
import { ensureWorkspace } from "@/lib/factory";
import { listConnectorsByCategory } from "@/lib/integrations/catalog";
import { listOrganizationConnections } from "@/lib/integrations/connections";
import { localCliConnectedConnectors } from "@/lib/integrations/local-clis";
import { getGithubTokenWithSource } from "@/lib/integrations/local";

export default async function ConnectorsPage() {
  const viewer = await requirePageViewer();

  const org = await ensureWorkspace(viewer);
  const [connections, localCli, githubToken] = await Promise.all([
    listOrganizationConnections(org.id),
    localCliConnectedConnectors(),
    getGithubTokenWithSource(org.id),
  ]);
  const connected = new Map(
    connections
      .filter((row) => row.status === "connected")
      .map((row) => [row.provider, row] as const),
  );

  const statuses: Record<string, ConnectorStatus> = {};

  if (githubToken?.source === "oauth") {
    const login = connected.get("github")?.account_login;
    statuses.github = {
      connected: true,
      via: "GitHub account",
      account: login ? `@${login}` : null,
    };
  } else if (githubToken?.source === "env") {
    statuses.github = { connected: true, via: "Server token", account: null };
  } else if (githubToken || localCli.github) {
    statuses.github = {
      connected: true,
      via: "GitHub CLI",
      account: localCli.github?.accountLabel ?? null,
    };
  }

  const searchConsole = connected.get("search-console");
  if (searchConsole) {
    statuses["search-console"] = {
      connected: true,
      via: "Google account",
      account: searchConsole.account_login || null,
    };
  }

  const analytics = connected.get("google-analytics");
  if (analytics) {
    statuses["google-analytics"] = {
      connected: true,
      via: "Google account",
      account: analytics.account_login || null,
    };
  }

  const calendar = connected.get("google-calendar");
  if (calendar) {
    statuses["google-calendar"] = {
      connected: true,
      via: "Google account",
      account: calendar.account_login || null,
    };
  }

  if (discordBotConfigured()) {
    statuses.discord = {
      connected: true,
      via: "Server env",
      account: null,
    };
  }

  return (
    <ConnectorsCatalog
      groups={listConnectorsByCategory()}
      statuses={statuses}
    />
  );
}
