import { redirect } from "next/navigation";

/** Models moved out of Connectors into their own section. */
export default function LegacyModelsConnectorPage() {
  redirect("/app/models");
}
