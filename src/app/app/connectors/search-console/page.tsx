// Delete this folder: the generic /app/connectors/[key] page serves the same
// URL. Until then this static segment would shadow it, so it delegates.
import ConnectorPage from "@/app/app/connectors/[key]/page";

export default function SearchConsoleConnectorPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    connected?: string;
    synced?: string;
    saved?: string;
    warning?: string;
  }>;
}) {
  return ConnectorPage({ params: Promise.resolve({ key: "search-console" }), searchParams });
}
