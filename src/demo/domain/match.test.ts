import { describe, expect, it } from "vitest";
import { DEV_BRIEF } from "../script/dev";
import { OTHER_EXPERTS } from "../script/experts";
import { MARGARET_DRAFT } from "../script/margaret";
import { matchBrief } from "./match";
import type { Brief, Expert } from "./types";

const margaret: Expert = { ...MARGARET_DRAFT, published: true, priceRange: { min: 60, max: 90 } };
const brief: Brief = { ...DEV_BRIEF, confirmed: true };
const byName = (name: string) => (entry: { expert: Expert }) => entry.expert.name.startsWith(name);

describe("matchBrief", () => {
  it("matches Margaret on competency and price overlap, and explains why", () => {
    const result = matchBrief(brief, [margaret, ...OTHER_EXPERTS]);
    expect(result.kind).toBe("match");
    if (result.kind !== "match") return;
    expect(result.expert.id).toBe("margaret");
    expect(result.overlap).toEqual({ min: 60, max: 90 });
    expect(result.matchedCompetencies.map((c) => c.tag)).toEqual(["contract-manufacturing"]);
    expect(result.explanation.join(" ")).toContain("Contract manufacturing terms");
    expect(result.explanation.join(" ")).toContain("$60–$90");
  });

  it("says why the others were not matched", () => {
    const result = matchBrief(brief, [margaret, ...OTHER_EXPERTS]);
    expect(result.others.find(byName("Harold"))?.reason).toBe("competency");
    expect(result.others.find(byName("Lin"))?.reason).toBe("price");
  });

  it("skips unpublished experts and experts without a confirmed price", () => {
    const draft = { ...margaret, published: false };
    const unpriced = { ...margaret, priceRange: null };
    expect(matchBrief(brief, [draft]).others[0]?.reason).toBe("unpublished");
    expect(matchBrief(brief, [unpriced]).others[0]?.reason).toBe("unpublished");
  });

  it("ranks by overlap width, requested skill priority, then years of experience", () => {
    const requested = margaret.competencies[0];
    if (requested === undefined) throw new Error("expected a competency");
    const priorityTwo: Expert = { ...margaret, id: "priority-two", competencies: [{ ...requested, priority: 2 }] };
    const priorityOneJunior: Expert = { ...margaret, id: "priority-one-junior", yearsExperience: 4, competencies: [{ ...requested, priority: 1 }] };
    const priorityOneSenior: Expert = { ...margaret, id: "priority-one-senior", yearsExperience: 10, competencies: [{ ...requested, priority: 1 }] };
    const narrow: Expert = { ...margaret, id: "narrow", name: "Narrow", priceRange: { min: 95, max: 100 }, competencies: [{ ...requested, priority: 1 }] };
    const result = matchBrief(brief, [priorityTwo, narrow, priorityOneJunior, priorityOneSenior]);
    if (result.kind !== "match") throw new Error("expected a match");
    expect(result.expert.id).toBe("priority-one-senior");
    expect(result.others.map((o) => [o.expert.id, o.reason])).toEqual([
      ["priority-one-junior", "ranked"],
      ["priority-two", "ranked"],
      ["narrow", "ranked"],
    ]);
  });

  it("uses only the priority of the exact competency requested", () => {
    const requested = margaret.competencies[0];
    if (requested === undefined) throw new Error("expected a competency");
    const unrelated = { ...requested, tag: "python" };
    const requestedPriorityTwo: Expert = {
      ...margaret,
      competencies: [
        { ...unrelated, id: "a-python", priority: 1 },
        { ...requested, id: "a-contract", priority: 2 },
      ],
      yearsExperience: 55,
    };
    const requestedPriorityOne: Expert = {
      ...margaret,
      competencies: [
        { ...unrelated, id: "b-python", priority: 4 },
        { ...requested, id: "b-contract", priority: 1 },
      ],
      yearsExperience: 4,
    };

    const result = matchBrief(brief, [requestedPriorityTwo, requestedPriorityOne]);

    if (result.kind !== "match") throw new Error("expected a match");
    expect(result.expert.id).toBe(requestedPriorityOne.id);
    expect(result.matchedCompetencies).toMatchObject([
      { id: "b-contract", tag: brief.competencyTag, priority: 1 },
    ]);
  });

  it("ranks valid requested priorities before unranked and orders unranked candidates by experience", () => {
    const requested = margaret.competencies[0];
    if (requested === undefined) throw new Error("expected a competency");
    const ranked: Expert = { ...margaret, id: "ranked", yearsExperience: 2, competencies: [{ ...requested, priority: 5 }] };
    const missing: Expert = { ...margaret, id: "missing", yearsExperience: 30, competencies: [{ ...requested }] };
    const invalid: Expert = { ...margaret, id: "invalid", yearsExperience: 50, competencies: [{ ...requested, priority: 1.5 }] };
    const result = matchBrief(brief, [missing, ranked, invalid]);

    if (result.kind !== "match") throw new Error("expected a match");
    expect(result.expert.id).toBe("ranked");
    expect(result.others.map((other) => other.expert.id)).toEqual(["invalid", "missing"]);
  });

  it.each([0, -1, 1.5, Number.NaN])("treats priority %s as unranked", (priority) => {
    const requested = margaret.competencies[0];
    if (requested === undefined) throw new Error("expected a competency");
    const invalid: Expert = { ...margaret, id: "invalid", yearsExperience: 50, competencies: [{ ...requested, priority }] };
    const ranked: Expert = { ...margaret, id: "ranked", yearsExperience: 1, competencies: [{ ...requested, priority: 4 }] };
    const result = matchBrief(brief, [invalid, ranked]);

    if (result.kind !== "match") throw new Error("expected a match");
    expect(result.expert.id).toBe("ranked");
  });

  it("reports a competency gap when nobody has the competency", () => {
    const result = matchBrief(brief, [OTHER_EXPERTS[0] as Expert]);
    expect(result).toMatchObject({ kind: "none", reason: "competency" });
    if (result.kind === "none") expect(result.explanation).toContain("Contract manufacturing terms");
  });

  it("reports a price gap when the competency exists but the prices do not overlap", () => {
    const result = matchBrief(brief, OTHER_EXPERTS);
    expect(result).toMatchObject({ kind: "none", reason: "price" });
    if (result.kind === "none") expect(result.explanation).toContain("$50–$100");
  });
});
