import Link from "next/link";
import { ArrowLeft, CheckCircle2, Circle } from "lucide-react";
import { ConnectorLogoTile } from "@/components/connector-logo";
import { requirePageViewer } from "@/lib/auth";
import { discordBotConfigured } from "@/lib/discord/config";

export default async function DiscordConnectorPage() {
  await requirePageViewer();
  const ready = discordBotConfigured();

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
          <ConnectorLogoTile connectorKey="discord" size="lg" />
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
              Discord
            </h1>
            <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
              {ready ? (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <CheckCircle2 className="size-3.5" />
                  Bot env configured on this server
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <Circle className="size-3.5" />
                  Not configured yet
                </span>
              )}
            </p>
          </div>
        </div>
        <p className="mt-3 max-w-xl text-[13px] leading-relaxed text-[var(--console-muted)]">
          Invite a Consol bot to your Discord server so teammates can talk to{" "}
          <strong>Forge</strong> with{" "}
          <code className="rounded bg-[var(--console-hover)] px-1 py-0.5 text-[12px]">
            /consol ask
          </code>
          . Replies land in Discord; work and knowledge proposals still need a
          confirm in Consol.
        </p>
      </div>

      <ol className="space-y-4 text-[13px] leading-relaxed text-[var(--console-ink)]">
        <li className="space-y-1">
          <p className="font-medium">1. Create a Discord application</p>
          <p className="text-[var(--console-muted)]">
            In the{" "}
            <a
              href="https://discord.com/developers/applications"
              className="text-[var(--console-accent)] underline-offset-2 hover:underline"
              target="_blank"
              rel="noreferrer"
            >
              Discord Developer Portal
            </a>
            , create an application, open <strong>Bot</strong>, and copy the
            token. On <strong>General Information</strong>, copy the Application
            ID and Public Key.
          </p>
        </li>
        <li className="space-y-1">
          <p className="font-medium">2. Point Interactions at Consol</p>
          <p className="text-[var(--console-muted)]">
            Set{" "}
            <strong>Interactions Endpoint URL</strong> to:
          </p>
          <pre className="overflow-x-auto rounded-md bg-[var(--console-hover)] px-3 py-2 text-[12px]">
            https://&lt;your-consol-host&gt;/api/discord/interactions
          </pre>
        </li>
        <li className="space-y-1">
          <p className="font-medium">3. Set server env</p>
          <pre className="overflow-x-auto rounded-md bg-[var(--console-hover)] px-3 py-2 text-[12px] leading-snug">{`DISCORD_PUBLIC_KEY=
DISCORD_APPLICATION_ID=
DISCORD_BOT_TOKEN=
CONSOL_DISCORD_ORG_ID=          # workspace org id
CONSOL_DISCORD_ACTOR_SUB=       # membership user_sub (e.g. google:…)
CONSOL_PUBLIC_URL=https://…     # optional, for session links`}</pre>
        </li>
        <li className="space-y-1">
          <p className="font-medium">4. Register slash commands & invite</p>
          <pre className="overflow-x-auto rounded-md bg-[var(--console-hover)] px-3 py-2 text-[12px]">
            npm run discord:register
          </pre>
          <p className="text-[var(--console-muted)]">
            The script prints an invite URL. Grant{" "}
            <strong>applications.commands</strong> and basic Send Messages
            permission, then try{" "}
            <code className="rounded bg-[var(--console-hover)] px-1 py-0.5 text-[12px]">
              /consol ask message: what needs me?
            </code>
            .
          </p>
        </li>
      </ol>

      <div className="rounded-md border border-[var(--console-line)] px-4 py-3 text-[12px] text-[var(--console-muted)]">
        <p className="font-medium text-[var(--console-ink)]">Commands</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          <li>
            <code>/consol ask message:&lt;text&gt;</code> — talk to Forge
            (continues the thread for this Discord user + channel)
          </li>
          <li>
            <code>/consol reset</code> — start a fresh Forge session
          </li>
        </ul>
      </div>

      <Link
        href="/app"
        className="inline-flex h-8 w-fit items-center rounded-md bg-primary px-3 text-[12px] text-primary-foreground hover:bg-[var(--console-accent-hover)]"
      >
        Back to Home
      </Link>
    </div>
  );
}
