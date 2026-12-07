// Delete this folder: the generic /api/connectors/[key]/oauth/callback route
// serves the same URL. Until then this static segment would shadow it, so it
// delegates to the generic handler.
import { GET as genericCallback } from "@/app/api/connectors/[key]/oauth/callback/route";

export function GET(request: Request) {
  return genericCallback(request, { params: Promise.resolve({ key: "search-console" }) });
}
