/** How each AI tool is connected. The guide (docs/AGENTS.md) has the same, word for word, and more about each. */
export interface AiTool {
  name: string;
  /** Its logo, from Simple Icons, and its colour. */
  logo: string;
  colour: string;
  /** What to do with the code, and then. */
  says: string;
  code: string;
  /** Its heading in the guide. */
  at: string;
}
const ADDRESS = "https://pentest.example.com/api/mcp";
export const AI_TOOLS: AiTool[] = [
  { name: "Claude Code", logo: "simple-icons:claude", colour: "text-[#d97757]", at: "sign-in-from-your-tool", code: `claude mcp add --transport http flawtrail ${ADDRESS}`, says: "Then type /mcp, choose flawtrail and Authenticate." },
  { name: "Codex", logo: "simple-icons:openai", colour: "text-ink", at: "in-codex", code: `[mcp_servers.flawtrail]\nurl = "${ADDRESS}"`, says: "In ~/.codex/config.toml. Then run codex mcp login flawtrail." },
  { name: "ChatGPT", logo: "simple-icons:openai", colour: "text-ink", at: "in-chatgpt", code: ADDRESS, says: "Under Plugins on the web, add a custom MCP server with this address and OAuth. It connects from the internet, so yours has to be there." },
  { name: "Cursor", logo: "simple-icons:cursor", colour: "text-ink", at: "in-cursor", code: `{\n  "mcpServers": {\n    "flawtrail": { "url": "${ADDRESS}" }\n  }\n}`, says: "In ~/.cursor/mcp.json. Then sign in from Cursor's settings for MCP." },
  { name: "VS Code", logo: "simple-icons:visualstudiocode", colour: "text-[#0a7bd0] dark:text-[#3d9ee6]", at: "in-vs-code", code: ADDRESS, says: "Run MCP: Add Server from the Command Palette, choose HTTP and give it this address." },
  { name: "Gemini CLI", logo: "simple-icons:googlegemini", colour: "text-[#5b7ff0]", at: "in-gemini-cli", code: `gemini mcp add --transport http -s user flawtrail ${ADDRESS}`, says: "Then type /mcp auth flawtrail in Gemini." },
  { name: "Zed", logo: "simple-icons:zedindustries", colour: "text-[#2f6cf0] dark:text-[#6a97f8]", at: "in-zed", code: `{\n  "context_servers": {\n    "flawtrail": { "url": "${ADDRESS}" }\n  }\n}`, says: "In the settings file. Zed asks you to sign in when it connects." },
];
