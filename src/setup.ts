import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type IndividualSetupTarget = "opencode" | "claude" | "codex" | "pi" | "agents";
export type SetupTarget = IndividualSetupTarget | "all";

export const SETUP_TARGETS: readonly SetupTarget[] = [
  "pi",
  "claude",
  "codex",
  "opencode",
  "agents",
  "all",
];

export interface SetupActionResult {
  target: IndividualSetupTarget;
  skillPath: string;
  written: boolean;
  mcpSnippet: string;
}

export function getBundledSkillPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // Works both from src/setup.ts (dev) and dist/setup.js (built/npm)
  const candidate = path.resolve(here, "..", "skills", "agentink", "SKILL.md");
  if (!fs.existsSync(candidate)) {
    throw new Error(`Bundled SKILL.md not found at ${candidate}`);
  }
  return candidate;
}

function resolveSkillDestination(
  target: IndividualSetupTarget,
  projectDir?: string
): string {
  if (projectDir) {
    const base = path.resolve(projectDir);
    switch (target) {
      case "opencode":
        return path.join(base, ".opencode", "skills", "agentink", "SKILL.md");
      case "claude":
        return path.join(base, ".claude", "skills", "agentink", "SKILL.md");
      case "codex":
        return path.join(base, ".codex", "skills", "agentink", "SKILL.md");
      case "pi":
        return path.join(base, ".pi", "skills", "agentink", "SKILL.md");
      case "agents":
        return path.join(base, ".agents", "skills", "agentink", "SKILL.md");
    }
  }

  const home = os.homedir();
  switch (target) {
    case "opencode":
      return path.join(home, ".config", "opencode", "skills", "agentink", "SKILL.md");
    case "claude":
      return path.join(home, ".claude", "skills", "agentink", "SKILL.md");
    case "codex":
      return path.join(home, ".codex", "skills", "agentink", "SKILL.md");
    case "pi":
      return path.join(home, ".pi", "agent", "skills", "agentink", "SKILL.md");
    case "agents":
      return path.join(home, ".agents", "skills", "agentink", "SKILL.md");
  }
}

export function buildMcpSnippet(
  target: IndividualSetupTarget,
  command: string[] = ["npx", "-y", "agentink", "mcp"]
): string {
  if (target === "opencode") {
    return JSON.stringify(
      {
        mcp: {
          servers: {
            agentink: {
              type: "local",
              command,
            },
          },
        },
      },
      null,
      2
    );
  }

  const [cmd, ...args] = command;
  return JSON.stringify(
    {
      mcpServers: {
        agentink: {
          command: cmd,
          args,
        },
      },
    },
    null,
    2
  );
}

export function installAgentSetup(options: {
  target: SetupTarget;
  projectDir?: string;
  dryRun?: boolean;
  mcpCommand?: string[];
}): SetupActionResult[] {
  const targets: IndividualSetupTarget[] =
    options.target === "all"
      ? ["opencode", "claude", "codex", "pi", "agents"]
      : [options.target];

  const skillContent = fs.readFileSync(getBundledSkillPath(), "utf8");
  const results: SetupActionResult[] = [];

  for (const t of targets) {
    const destPath = resolveSkillDestination(t, options.projectDir);
    if (!options.dryRun) {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, skillContent, "utf8");
    }
    results.push({
      target: t,
      skillPath: destPath,
      written: !options.dryRun,
      mcpSnippet: buildMcpSnippet(t, options.mcpCommand),
    });
  }

  return results;
}
