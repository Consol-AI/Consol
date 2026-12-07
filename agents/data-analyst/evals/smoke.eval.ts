import { defineEval, includes } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["smoke"],
  async test(t) {
    await t.send("What is your role on this team?");
    t.succeeded();
    t.check(t.reply, includes(/Data analyst|teammate|role/i));
  },
});
