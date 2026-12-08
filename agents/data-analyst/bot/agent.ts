import { defineAgent } from "@grok/agent-sdk";

export default defineAgent({
  name: "Data analyst",
  description: "Data Analyst teammate",
  model: {
    id: "grok-4.7",
    params: [
      { id: "reasoning_effort", value: "high" },
      { id: "fast", value: "true" },
    ],
  },
});
