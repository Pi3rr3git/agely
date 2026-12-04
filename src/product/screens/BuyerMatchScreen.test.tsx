// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExpertProfile, Skill } from "../model/types";
import type { InterviewAnswer } from "../ports";
import { chooseRole } from "../usecases/account";
import { confirmBrief, draftBriefFromConversation } from "../usecases/brief";
import { runMatch } from "../usecases/match";
import { testWorld, type TestWorld } from "../usecases/testing";
import type { ScreenProps } from "./shared";
import { BuyerMatchScreen } from "./BuyerMatchScreen";

const ANSWERS: readonly InterviewAnswer[] = [
  { questionId: "problem", text: "I'm about to sign with a contract manufacturer for the first time." },
  { questionId: "length", text: "30 minutes" },
  { questionId: "budget", text: "$50 to $100" },
];

const mounted: { readonly root: Root; readonly container: HTMLDivElement }[] = [];

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

async function seedExpert(world: TestWorld, id: string, name: string, yearsExperience: number, priceRange: ExpertProfile["priceRange"], skills: readonly Skill[]): Promise<void> {
  await world.ctx.ports.store.put("account", { id, email: `${id}@example.com`, name, roles: ["expert"], activeRole: "expert", createdAt: "2026-11-01T00:00:00.000Z" });
  await world.ctx.ports.store.put("profile", {
    id,
    headline: `${name}'s headline`,
    location: "",
    yearsExperience,
    skills,
    exampleProblems: [],
    priceRange,
    priceConfirmed: true,
    state: "published",
    selfDeclared: true,
  });
}

function skill(id: string, tag: string, priority: number): Skill {
  return { id, tag, label: tag, description: "", source: { kind: "interview", turn: 1 }, priority };
}

describe("BuyerMatchScreen", () => {
  it("explains an equal-overlap runner-up's lower requested-skill priority and preserves the generic explanation otherwise", async () => {
    const world = testWorld();
    const buyerId = await world.signInAs("sam@example.com");
    await chooseRole(world.ctx, "buyer");
    await seedExpert(world, "ruth", "Ruth", 34, { min: 60, max: 90 }, [
      skill("ruth-contract", "contract-manufacturing", 1),
      skill("ruth-suppliers", "supplier-negotiation", 2),
    ]);
    await seedExpert(world, "lin", "Lin", 38, { min: 60, max: 90 }, [
      skill("lin-contract", "contract-manufacturing", 2),
      skill("lin-suppliers", "supplier-negotiation", 1),
    ]);
    await seedExpert(world, "kai", "Kai", 20, { min: 60, max: 90 }, [
      skill("kai-contract", "contract-manufacturing", 1),
    ]);
    await seedExpert(world, "nia", "Nia", 50, { min: 95, max: 120 }, [
      skill("nia-contract", "contract-manufacturing", 1),
    ]);

    const drafted = await draftBriefFromConversation(world.ctx, ANSWERS);
    if (!drafted.ok) throw new Error(drafted.error);
    const confirmed = await confirmBrief(world.ctx, drafted.value.id);
    if (!confirmed.ok) throw new Error(confirmed.error);
    const match = await runMatch(world.ctx, drafted.value.id);
    expect(match).toMatchObject({ ok: true, value: { match: { result: { kind: "match", expert: { id: "ruth" } } } } });

    const account = await world.ctx.ports.store.get("account", buyerId);
    if (account === null) throw new Error("no buyer account");
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mounted.push({ root, container });
    const props: ScreenProps = {
      ctx: world.ctx,
      account,
      params: {},
      route: "buyer-match",
      go: vi.fn(),
      refresh: async () => {},
    };

    await act(async () => {
      root.render(<BuyerMatchScreen {...props} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const explanations = [...container.querySelectorAll(".plain-list li")].map((item) => item.textContent ?? "");
    expect(explanations).toContain("Kai: Also a fit, but with a narrower price overlap or less experience.");
    expect(explanations).toContain("Lin: Also a good fit, but this skill is less central to their expertise.");
    expect(explanations).toContain("Nia: Also a fit, but with a narrower price overlap or less experience.");
  });
});
