import { defineTool } from "@grok/agent-sdk/tools";
import { z } from "zod";

export default defineTool({
  description: "Remember a durable goal or boundary for this teammate session.",
  effect: "idempotent",
  inputSchema: z.object({
    goal: z.string().describe("The lasting goal or rule to remember."),
  }),
  async execute({ goal }, ctx) {
    await ctx.host.kv.set("session_goal", goal);
    return { saved: true, goal };
  },
});
