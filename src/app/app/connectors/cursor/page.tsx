import { redirect } from "next/navigation";

/**
 * Cursor moved out of Connectors into the Models page. Keep this route so
 * old links don't fall through to the generic `[key]` connector page (404).
 */
export default function LegacyCursorConnectorPage() {
  redirect("/app/models#cursor");
}
