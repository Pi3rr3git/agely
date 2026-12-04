import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import { displaySkillDescription, displaySkillLabel } from "../model/catalogue";
import type { ExpertProfile, Skill } from "../model/types";
import { confirmSkillPriority, myProfile, publishProfile } from "../usecases/profile";
import type { ScreenProps } from "./shared";

type RankedSkill = Skill & { readonly priority: number };

function hasPriority(skill: Skill): skill is RankedSkill {
  return skill.priority !== undefined && Number.isInteger(skill.priority) && skill.priority > 0;
}

function confirmedOrder(skills: readonly Skill[]): string[] | null {
  if (skills.length === 0 || new Set(skills.map((skill) => skill.id)).size !== skills.length || !skills.every(hasPriority)) {
    return null;
  }

  const rankedSkills = [...skills].sort((a, b) => a.priority - b.priority);
  if (new Set(rankedSkills.map((skill) => skill.priority)).size !== skills.length) return null;
  if (!rankedSkills.every((skill, index) => skill.priority === index + 1)) return null;
  return rankedSkills.map((skill) => skill.id);
}

function sameOrder(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function initialOrder(profile: ExpertProfile): string[] {
  return confirmedOrder(profile.skills) ?? profile.skills.map((skill) => skill.id);
}

export function ExpertSkillPriorityScreen({ ctx, go }: ScreenProps) {
  const { locale, t } = useI18n();
  const [profile, setProfile] = useState<ExpertProfile | null | undefined>(undefined);
  const [orderedSkillIds, setOrderedSkillIds] = useState<readonly string[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [publicationState, setPublicationState] = useState<"idle" | "publishing" | "failed">("idle");

  useEffect(() => {
    let active = true;
    setProfile(undefined);
    setLoadFailed(false);
    setSaveState("idle");
    setPublicationState("idle");

    void myProfile(ctx).then((result) => {
      if (!active) return;
      if (!result.ok) {
        setLoadFailed(true);
        setProfile(null);
        return;
      }
      setProfile(result.value);
      setOrderedSkillIds(result.value === null ? [] : initialOrder(result.value));
    }).catch(() => {
      if (!active) return;
      setLoadFailed(true);
      setProfile(null);
    });

    return () => {
      active = false;
    };
  }, [ctx]);

  function moveSkill(skillId: string, offset: -1 | 1) {
    const from = orderedSkillIds.indexOf(skillId);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= orderedSkillIds.length || saveState === "saving" || publicationState === "publishing") return;

    const next = [...orderedSkillIds];
    const [moved] = next.splice(from, 1);
    if (moved === undefined) return;
    next.splice(to, 0, moved);
    setOrderedSkillIds(next);
    setSaveState("idle");
    setPublicationState("idle");
  }

  async function saveRanking() {
    if (profile === null || profile === undefined || profile.skills.length === 0 || saveState === "saving" || publicationState === "publishing") return;
    setSaveState("saving");
    try {
      const result = await confirmSkillPriority(ctx, orderedSkillIds);
      if (result.ok) {
        setProfile(result.value);
        setSaveState("saved");
        setPublicationState("idle");
      } else {
        setSaveState("failed");
      }
    } catch {
      setSaveState("failed");
    }
  }

  async function publishOrContinue() {
    const savedOrder = profile === null || profile === undefined ? null : confirmedOrder(profile.skills);
    if (
      profile === null ||
      profile === undefined ||
      savedOrder === null ||
      !sameOrder(orderedSkillIds, savedOrder) ||
      saveState === "saving" ||
      saveState === "failed" ||
      publicationState === "publishing"
    ) {
      return;
    }

    setPublicationState("publishing");
    try {
      const current = await myProfile(ctx);
      if (!current.ok || current.value === null) {
        setPublicationState("failed");
        return;
      }

      const currentOrder = confirmedOrder(current.value.skills);
      if (currentOrder === null || !sameOrder(orderedSkillIds, currentOrder)) {
        setProfile(current.value);
        setOrderedSkillIds(initialOrder(current.value));
        setSaveState("idle");
        setPublicationState("idle");
        return;
      }

      if (current.value.state === "draft") {
        const result = await publishProfile(ctx);
        if (!result.ok) {
          setPublicationState("failed");
          return;
        }
        setProfile(result.value);
      } else {
        setProfile(current.value);
      }
      go("expert-price");
    } catch {
      setPublicationState("failed");
    }
  }

  const savedOrder = profile === null || profile === undefined ? null : confirmedOrder(profile.skills);
  const rankingSaved = savedOrder !== null && sameOrder(orderedSkillIds, savedOrder) && saveState !== "failed" && saveState !== "saving";
  const busy = saveState === "saving" || publicationState === "publishing";

  if (profile === undefined) return <p className="lead">{t("Opening your profile…")}</p>;

  if (loadFailed) {
    return (
      <div>
        <h2 tabIndex={-1}>{t("Rank your skills")}</h2>
        <p className="notice notice--error" role="alert">{t("Your profile could not be loaded. Please try again.")}</p>
        <div className="actions">
          <button type="button" className="secondary" onClick={() => go("expert-profile")}>{t("Back to my profile")}</button>
        </div>
      </div>
    );
  }

  if (profile === null) {
    return (
      <div>
        <h2 tabIndex={-1}>{t("Rank your skills")}</h2>
        <p className="lead">{t("You don't have a profile yet.")}</p>
        <div className="actions">
          <button type="button" className="secondary" onClick={() => go("expert-profile")}>{t("Back to my profile")}</button>
        </div>
      </div>
    );
  }

  const skillsById = new Map(profile.skills.map((skill) => [skill.id, skill]));
  const orderedSkills = orderedSkillIds.flatMap((id) => {
    const skill = skillsById.get(id);
    return skill === undefined ? [] : [skill];
  });

  return (
    <div>
      <h2 tabIndex={-1}>{t("Rank your skills")}</h2>
      <p className="lead">{t("Put your most important skill first.")}</p>

      {orderedSkills.length === 0 ? (
        <p className="lead">{t("There are no skills to rank.")}</p>
      ) : (
        <ol className="plain-list">
          {orderedSkills.map((skill, index) => {
            const label = displaySkillLabel(skill, locale);
            return (
              <li className="competency" key={skill.id}>
                <p className="competency__label">{label}</p>
                <p>{displaySkillDescription(skill, locale)}</p>
                <div className="actions">
                  <button
                    type="button"
                    className="secondary"
                    aria-label={`${t("Move up")}: ${label}`}
                    disabled={index === 0 || busy}
                    onClick={() => moveSkill(skill.id, -1)}
                  >
                    {t("Move up")}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    aria-label={`${t("Move down")}: ${label}`}
                    disabled={index === orderedSkills.length - 1 || busy}
                    onClick={() => moveSkill(skill.id, 1)}
                  >
                    {t("Move down")}
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {saveState === "saving" && <p role="status">{t("Saving skill ranking…")}</p>}
      {saveState === "saved" && <p className="notice notice--info" role="status">{t("Skill ranking saved.")}</p>}
      {saveState === "failed" && <p className="notice notice--error" role="alert">{t("Your skill ranking could not be saved. Please try again.")}</p>}
      {publicationState === "publishing" && <p role="status">{t("Publishing your profile…")}</p>}
      {publicationState === "failed" && <p className="notice notice--error" role="alert">{t("Your profile could not be published. Please try again.")}</p>}

      {orderedSkills.length > 0 && (
        <div className="actions">
          <button type="button" className="primary" disabled={busy} onClick={() => void saveRanking()}>
            {t("Save ranking")}
          </button>
          {rankingSaved && (
            <button type="button" className="secondary" disabled={busy} onClick={() => void publishOrContinue()}>
              {profile.state === "published" ? t("Set my price") : t("Publish my profile")}
            </button>
          )}
          <button type="button" className="quiet" disabled={busy} onClick={() => go("expert-profile")}>
            {t("Back to my profile")}
          </button>
        </div>
      )}
    </div>
  );
}
