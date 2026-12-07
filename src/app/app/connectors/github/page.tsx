import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ConnectorLogoTile } from "@/components/connector-logo";
import { GithubOauthCard } from "@/components/github-oauth-card";
import { LocalCliStatus } from "@/components/local-cli-status";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { getGithubTokenWithSource, resolveRepo } from "@/lib/integrations/local";
import { getPublicOrganizationConnection } from "@/lib/integrations/connections";
import { githubOAuthConfigured } from "@/lib/integrations/github/oauth";
import { probeLocalClis } from "@/lib/integrations/local-clis";

export default async function GithubConnectorPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    connected?: string;
  }>;
}) {
  const viewer = await requirePageViewer();
  const { error, connected: connectedParam } = await searchParams;

  const org = await ensureWorkspace(viewer);
  const [oauthConnection, repo, token, localClis] = await Promise.all([
    getPublicOrganizationConnection(org.id, "github"),
    resolveRepo(),
    getGithubTokenWithSource(org.id),
    probeLocalClis(),
  ]);
  const ghCli = localClis.find((p) => p.key === "gh") ?? null;
  const tokenLabel = !token
    ? "Not connected. Pull requests, checks and merges run as dry runs until you connect an account."
    : token.source === "oauth"
      ? "Workspace GitHub account"
      : token.source === "env"
        ? "Token provided by this deployment"
        : "GitHub CLI signed in on this machine";
  const repoLabel = repo
    ? `${repo.owner}/${repo.repo} (base ${repo.baseBranch}) · ${
        repo.source === "env" ? "set by this deployment" : "detected from this checkout"
      }`
    : "None detected. Work items can still name a repository directly.";

  const oauthConnected =
    oauthConnection?.status === "connected" &&
    Boolean(oauthConnection.account_login);

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-6 px-5 py-6 md:px-8 md:py-8">
      <div>
        <Link
          href="/app/connectors"
          className="inline-flex items-center gap-1.5 text-[12px] text-[var(--console-faint)] transition hover:text-[var(--console-accent)]"
        >
          <ArrowLeft className="size-3" />
          Connectors
        </Link>
        <div className="mt-3 flex items-center gap-3">
          <ConnectorLogoTile connectorKey="github" size="lg" />
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
            GitHub
          </h1>
        </div>
        <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
          Open, review and merge pull requests from your delivery flows.
          Connect a GitHub account for the workspace, or use the GitHub CLI
          already signed in on this machine.
        </p>
      </div>

      <dl className="grid gap-3 rounded-xl bg-[var(--console-surface)] p-5 text-[13px] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
        <div>
          <dt className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--console-faint)]">
            Default repository
          </dt>
          <dd className="mt-1 text-[var(--console-ink)]">{repoLabel}</dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--console-faint)]">
            Credentials
          </dt>
          <dd className="mt-1 text-[var(--console-ink)]">{tokenLabel}</dd>
        </div>
      </dl>

      {ghCli ? <LocalCliStatus probes={[ghCli]} /> : null}

      <GithubOauthCard
        oauthAppConfigured={githubOAuthConfigured()}
        connected={oauthConnected}
        accountLogin={oauthConnection?.account_login}
        accountAvatarUrl={oauthConnection?.account_avatar_url}
        scope={oauthConnection?.scope}
        error={error ?? null}
        justConnected={connectedParam === "1"}
      />
    </div>
  );
}
