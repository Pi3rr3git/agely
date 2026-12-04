// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExpertProfile, Skill } from "../model/types";
import { chooseRole } from "../usecases/account";
import type { ScreenProps } from "./shared";
import { ExpertSkillPriorityScreen } from "./ExpertSkillPriorityScreen";
import { testWorld } from "../usecases/testing";

const mounted: { readonly root: Root; readonly container: HTMLDivElement }[] = [];

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.restoreAllMocks();
});

function makeSkills(count: number, priorities?: readonly number[]): Skill[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `skill-${index + 1}`,
    tag: `skill-tag-${index + 1}`,
    label: `Reviewed skill ${index + 1}`,
    description: `Description ${index + 1}`,
    source: { kind: "edited" as const },
    ...(priorities === undefined ? {} : { priority: priorities[index] }),
  }));
}

async function renderPriorityScreen(skills: readonly Skill[], state: ExpertProfile["state"] = "draft") {
  const world = testWorld();
  const id = await world.signInAs("expert@example.com");
  await chooseRole(world.ctx, "expert");
  const account = await world.ctx.ports.store.get("account", id);
  if (account === null) throw new Error("no account");

  const profile: ExpertProfile = {
    id,
    headline: "Expert",
    location: "",
    yearsExperience: 10,
    skills,
    exampleProblems: [],
    priceRange: null,
    priceConfirmed: false,
    state,
    selfDeclared: true,
  };
  await world.ctx.ports.store.put("profile", profile);

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mounted.push({ root, container });

  const props: ScreenProps = {
    ctx: world.ctx,
    account,
    params: {},
    route: "expert-skill-priority",
    go: vi.fn(),
    refresh: async () => {},
  };
  await act(async () => {
    root.render(<ExpertSkillPriorityScreen {...props} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  return { container, world, id, go: props.go };
}

function rowLabels(container: HTMLDivElement): string[] {
  return [...container.querySelectorAll("ol > li .competency__label")].map((node) => node.textContent ?? "");
}

describe("ExpertSkillPriorityScreen", () => {
  it("shows all saved skills, starts with their current order, and saves a reordered ranking", async () => {
    const skills = makeSkills(6);
    const { container, world, id } = await renderPriorityScreen(skills);

    expect(rowLabels(container)).toEqual(skills.map((skill) => skill.label));
    expect(container.querySelectorAll("ol > li")).toHaveLength(6);
    const rows = container.querySelectorAll("ol > li");
    const firstRowButtons = rows[0]?.querySelectorAll("button");
    expect(firstRowButtons?.[0]?.disabled).toBe(true);
    expect(rows[5]?.querySelectorAll("button")[1]?.disabled).toBe(true);

    await act(async () => {
      rows[0]?.querySelectorAll("button")[1]?.click();
    });
    expect(rowLabels(container)).toEqual(["Reviewed skill 2", "Reviewed skill 1", "Reviewed skill 3", "Reviewed skill 4", "Reviewed skill 5", "Reviewed skill 6"]);

    const confirmButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Save ranking");
    await act(async () => {
      confirmButton?.click();
    });

    const saved = await world.ctx.ports.store.get("profile", id);
    if (saved === null) throw new Error("no saved profile");
    expect(saved.state).toBe("draft");
    expect(Object.fromEntries(saved.skills.map((skill) => [skill.id, skill.priority]))).toEqual({
      "skill-1": 2,
      "skill-2": 1,
      "skill-3": 3,
      "skill-4": 4,
      "skill-5": 5,
      "skill-6": 6,
    });
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Skill ranking saved.");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Publish my profile")).toBe(true);
  });

  it("uses an existing confirmed ranking as the initial order", async () => {
    const skills = makeSkills(3, [3, 1, 2]);
    const { container } = await renderPriorityScreen(skills);

    expect(rowLabels(container)).toEqual(["Reviewed skill 2", "Reviewed skill 3", "Reviewed skill 1"]);
    expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Publish my profile")).toBe(true);
  });

  it("returns to the profile when asked", async () => {
    const { container, go } = await renderPriorityScreen(makeSkills(2));
    const backButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Back to my profile");

    await act(async () => {
      backButton?.click();
    });

    expect(go).toHaveBeenCalledWith("expert-profile");
  });

  it("does not publish when the ranking cannot be saved", async () => {
    const { container, world } = await renderPriorityScreen(makeSkills(2));
    vi.spyOn(world.ctx.ports.store, "put").mockRejectedValue(new Error("storage unavailable"));
    const confirmButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Save ranking");

    await act(async () => {
      confirmButton?.click();
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Your skill ranking could not be saved. Please try again.");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Publish my profile")).toBe(false);
  });

  it("publishes only after saving the ranking, then navigates to price", async () => {
    const { container, world, id, go } = await renderPriorityScreen(makeSkills(2));
    expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Publish my profile")).toBe(false);

    const saveButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Save ranking");
    await act(async () => {
      saveButton?.click();
    });
    const publishButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Publish my profile");
    await act(async () => {
      publishButton?.click();
    });

    expect(await world.ctx.ports.store.get("profile", id)).toMatchObject({ state: "published" });
    expect(go).toHaveBeenCalledWith("expert-price");
  });

  it("can retry publication after failure without saving the ranking again", async () => {
    const { container, world, id, go } = await renderPriorityScreen(makeSkills(2));
    const originalPut = world.ctx.ports.store.put.bind(world.ctx.ports.store);
    let failPublication = true;
    const put = vi.spyOn(world.ctx.ports.store, "put").mockImplementation(async (kind, entity) => {
      if (kind === "profile" && "state" in entity && entity.state === "published" && failPublication) {
        failPublication = false;
        throw new Error("storage unavailable");
      }
      await originalPut(kind, entity);
    });

    const saveButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Save ranking");
    await act(async () => {
      saveButton?.click();
    });
    const publishButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Publish my profile");
    await act(async () => {
      publishButton?.click();
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Your profile could not be published. Please try again.");
    expect(await world.ctx.ports.store.get("profile", id)).toMatchObject({ state: "draft" });

    const retryButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Publish my profile");
    await act(async () => {
      retryButton?.click();
    });

    expect(put).toHaveBeenCalledTimes(3);
    expect(await world.ctx.ports.store.get("profile", id)).toMatchObject({ state: "published" });
    expect(go).toHaveBeenCalledWith("expert-price");
  });

  it("does not publish when the saved ranking no longer covers the current skills", async () => {
    const { container, world, id, go } = await renderPriorityScreen(makeSkills(2));
    const saveButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Save ranking");
    await act(async () => {
      saveButton?.click();
    });

    const saved = await world.ctx.ports.store.get("profile", id);
    if (saved === null) throw new Error("no saved profile");
    await world.ctx.ports.store.put("profile", {
      ...saved,
      skills: makeSkills(2).map((skill) => ({ ...skill, id: `replacement-${skill.id}` })),
    });

    const publishButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Publish my profile");
    await act(async () => {
      publishButton?.click();
    });

    expect(go).not.toHaveBeenCalled();
    expect(await world.ctx.ports.store.get("profile", id)).toMatchObject({ state: "draft", skills: [{ id: "replacement-skill-1" }, { id: "replacement-skill-2" }] });
    expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Publish my profile")).toBe(false);
  });

  it("continues an already-published profile without publishing again", async () => {
    const { container, world, id, go } = await renderPriorityScreen(makeSkills(2, [1, 2]), "published");
    const put = vi.spyOn(world.ctx.ports.store, "put");
    const continueButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Set my price");

    await act(async () => {
      continueButton?.click();
    });

    expect(put).not.toHaveBeenCalled();
    expect(await world.ctx.ports.store.get("profile", id)).toMatchObject({ state: "published" });
    expect(go).toHaveBeenCalledWith("expert-price");
  });
});
