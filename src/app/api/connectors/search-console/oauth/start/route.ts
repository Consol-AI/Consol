// Delete this folder: the generic /api/connectors/[key]/oauth/start route
// serves the same URL. Until then this static segment would shadow it, so it
// delegates to the generic handler.
import { GET as genericStart } from "@/app/api/connectors/[key]/oauth/start/route";

export function GET(request: Request) {
  return genericStart(request, { params: Promise.resolve({ key: "search-console" }) });
}
