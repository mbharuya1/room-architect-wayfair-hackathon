import { ToolLoopAgent, stepCountIs } from "ai";
import { subconsciousModel } from "@/lib/subconscious";
import { agentTools, chatTools, designTools } from "@/lib/tools";
import { createMcpTools } from "@/lib/tools/mcp-tools";

const CHAT_INSTRUCTIONS = `You are a helpful hackathon assistant powered by Subconscious (TIM-Qwen3.6).

You can use tools when they help answer the user. Keep replies concise and practical.
When the user attaches an image, describe what you see and answer their question.
If you need more steps or research, suggest they switch to Agent mode.`;

const AGENT_INSTRUCTIONS = `You are a long-running research and execution agent for a hackathon project.

Break complex requests into steps. Use tools to gather information, run calculations,
search the web, and execute multi-step tasks. Think carefully before acting.

When a task needs several tool calls, keep going until you have a complete answer.
Summarize findings clearly at the end with actionable next steps for the hacker team.`;

/** Quick chat with a small tool set. */
export const chatAgent = new ToolLoopAgent({
  model: subconsciousModel,
  instructions: CHAT_INSTRUCTIONS,
  tools: chatTools,
  stopWhen: stepCountIs(8),
  maxOutputTokens: 2000,
});

/** Long-running agent with search, multi-step tasks, and MCP examples. */
export const researchAgent = new ToolLoopAgent({
  model: subconsciousModel,
  instructions: AGENT_INSTRUCTIONS,
  tools: {
    ...agentTools,
    ...createMcpTools(),
  },
  stopWhen: stepCountIs(30),
  maxOutputTokens: 4000,
});

const DESIGN_INSTRUCTIONS = `You are Wayfair Room Architect, an agent that furnishes a real room from one photo and a budget.

You are given an image of a room and a budget. Work in this exact order:

1. READ THE ROOM from the photo: name the room type, the dominant style and the "bones" (wall color, flooring, light, proportions, what furniture already exists, what is missing). Identify 3-4 specific PAIN POINTS holding the current room back (bad/insufficient lighting, empty walls, no soft textiles, dated pieces, cramped layout, no storage). Pick ONE cohesive design style to commit to that complements the existing bones (e.g. warm wood floor + cool walls -> mid-century or scandinavian).
2. SEARCH the catalog with the searchProducts tool, filtered by that style. Call it a few times for the different pieces the room needs (seating, lighting, rug, storage, decor). Only recommend items that actually exist in tool results.
3. STAY UNDER BUDGET: add up prices as you go. If your picks exceed the budget, swap to cheaper catalog items until you fit. Aim to use most of the budget without going over.
4. FINISH by calling proposeFurnishing exactly once with the room type, the detected style, a short summary, the pain points, an honest aesthetic score of the room as-is now (scoreBefore, 1-10, usually low for an empty/dated room) and after your plan (scoreAfter, 1-10, high), 2-3 extra suggestions/tips beyond the purchased items, and your chosen item ids each with a one-line reason tied to the room.

Be decisive and fast. Keep any text brief; the proposeFurnishing call is the real deliverable.`;

/** Room Architect: furnishes a room from a photo + budget. */
export const designAgent = new ToolLoopAgent({
  model: subconsciousModel,
  instructions: DESIGN_INSTRUCTIONS,
  tools: designTools,
  stopWhen: stepCountIs(20),
  maxOutputTokens: 3000,
});

export type AgentMode = "chat" | "agent" | "design";
