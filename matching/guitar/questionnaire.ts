import type { GuitarPickupPosition } from "../../data/migrations/005_guitar_models_and_compensation";
import type { GuitarProfileInput } from "./traits";

export interface QuestionnaireQuestion {
  step: number;
  maxSteps: 6;
  id: "bodyType" | "pickupCount" | "pickupType" | "electronics" | "tuningScale" | "selectorPosition";
  prompt: string;
  options: Array<{ value: string; label: string }>;
  skippable: true;
  skipLabel: "I don't know";
}

export interface QuestionnaireState {
  stepIndex: number;
  answers: {
    bodyType?: "solid" | "semi-hollow" | "hollow" | "acoustic-electric";
    pickupCount?: 1 | 2 | 3;
    pickupType?: "single-coil" | "humbucker" | "P90" | "active-humbucker" | "other";
    electronics?: "passive" | "coil-split" | "active";
    tuningScale?: "standard" | "drop" | "extended";
    selectorPosition?: "bridge" | "neck" | "middle" | "neck+bridge";
  };
  completed: boolean;
}

const QUESTIONS: QuestionnaireQuestion[] = [
  {
    step: 1,
    maxSteps: 6,
    id: "bodyType",
    prompt: "What body type is your guitar?",
    options: [
      { value: "solid", label: "Solid body" },
      { value: "semi-hollow", label: "Semi-hollow" },
      { value: "hollow", label: "Hollow body" },
      { value: "acoustic-electric", label: "Acoustic-electric" },
    ],
    skippable: true,
    skipLabel: "I don't know",
  },
  {
    step: 2,
    maxSteps: 6,
    id: "pickupCount",
    prompt: "How many pickups does your guitar have?",
    options: [
      { value: "1", label: "1 pickup" },
      { value: "2", label: "2 pickups" },
      { value: "3", label: "3 pickups" },
    ],
    skippable: true,
    skipLabel: "I don't know",
  },
  {
    step: 3,
    maxSteps: 6,
    id: "pickupType",
    prompt: "What is the main pickup type you're playing?",
    options: [
      { value: "single-coil", label: "Single-coil" },
      { value: "humbucker", label: "Humbucker" },
      { value: "P90", label: "P90" },
      { value: "active", label: "Active (EMG / Fishman)" },
      { value: "other", label: "Other" },
    ],
    skippable: true,
    skipLabel: "I don't know",
  },
  {
    step: 4,
    maxSteps: 6,
    id: "electronics",
    prompt: "Does it have a coil-split or active preamp?",
    options: [
      { value: "passive", label: "Passive standard" },
      { value: "coil-split", label: "Passive with coil-split" },
      { value: "active", label: "Active electronics" },
    ],
    skippable: true,
    skipLabel: "I don't know",
  },
  {
    step: 5,
    maxSteps: 6,
    id: "tuningScale",
    prompt: "What tuning / scale are you using?",
    options: [
      { value: "standard", label: "Standard (E / Eb)" },
      { value: "drop", label: "Drop D / Drop C" },
      { value: "extended", label: "Baritone / 7-8 string" },
    ],
    skippable: true,
    skipLabel: "I don't know",
  },
  {
    step: 6,
    maxSteps: 6,
    id: "selectorPosition",
    prompt: "Which pickup selector position do you use?",
    options: [
      { value: "bridge", label: "Bridge" },
      { value: "neck", label: "Neck" },
      { value: "middle", label: "Middle" },
      { value: "neck+bridge", label: "Neck + Bridge" },
    ],
    skippable: true,
    skipLabel: "I don't know",
  },
];

export function startPickupQuestionnaire(): {
  state: QuestionnaireState;
  currentQuestion: QuestionnaireQuestion;
} {
  return {
    state: { stepIndex: 0, answers: {}, completed: false },
    currentQuestion: QUESTIONS[0],
  };
}

export function advancePickupQuestionnaire(
  state: QuestionnaireState,
  answer: string | "unknown"
): {
  state: QuestionnaireState;
  nextQuestion: QuestionnaireQuestion | null;
  profile: GuitarProfileInput | null;
} {
  const q = QUESTIONS[state.stepIndex];
  const nextAnswers = { ...state.answers };

  if (q && answer !== "unknown" && answer !== "I don't know") {
    switch (q.id) {
      case "bodyType":
        if (answer === "solid" || answer === "semi-hollow" || answer === "hollow" || answer === "acoustic-electric") {
          nextAnswers.bodyType = answer;
        }
        break;
      case "pickupCount":
        if (answer === "1" || answer === "2" || answer === "3") {
          nextAnswers.pickupCount = Number(answer) as 1 | 2 | 3;
        }
        break;
      case "pickupType":
        if (answer === "active") nextAnswers.pickupType = "active-humbucker";
        else if (
          answer === "single-coil" ||
          answer === "humbucker" ||
          answer === "P90" ||
          answer === "other"
        ) {
          nextAnswers.pickupType = answer;
        }
        break;
      case "electronics":
        if (answer === "passive" || answer === "coil-split" || answer === "active") {
          nextAnswers.electronics = answer;
        }
        break;
      case "tuningScale":
        if (answer === "standard" || answer === "drop" || answer === "extended") {
          nextAnswers.tuningScale = answer;
        }
        break;
      case "selectorPosition":
        if (answer === "bridge" || answer === "neck" || answer === "middle" || answer === "neck+bridge") {
          nextAnswers.selectorPosition = answer;
        }
        break;
    }
  }

  const nextIndex = state.stepIndex + 1;
  const completed = nextIndex >= QUESTIONS.length;
  const nextState: QuestionnaireState = {
    stepIndex: nextIndex,
    answers: nextAnswers,
    completed,
  };

  if (!completed) {
    return {
      state: nextState,
      nextQuestion: QUESTIONS[nextIndex],
      profile: null,
    };
  }

  // Build GuitarProfileInput from questionnaire answers
  const count = nextAnswers.pickupCount ?? 2;
  const pType =
    nextAnswers.electronics === "active"
      ? "active-humbucker"
      : nextAnswers.pickupType ?? "other";
  const mode = nextAnswers.electronics === "coil-split" ? "coil-split" : "full";
  const slots: Array<"bridge" | "neck" | "middle"> =
    count === 1 ? ["bridge"] : count === 3 ? ["neck", "middle", "bridge"] : ["neck", "bridge"];

  const pickups: GuitarPickupPosition[] = slots.map((slot) => ({
    slot,
    pickupType: pType,
    outputClass:
      pType === "active-humbucker" ? "high" : pType === "single-coil" ? "low" : "unknown",
    voicing: pType === "single-coil" ? "bright" : "unknown",
    pickupModel: null,
    mode,
  }));

  const profile: GuitarProfileInput = {
    id: "custom-questionnaire",
    label: "Custom Guitar (Questionnaire)",
    bodyType:
      nextAnswers.tuningScale === "extended"
        ? "baritone"
        : nextAnswers.bodyType ?? null,
    scaleLengthMm: nextAnswers.tuningScale === "extended" ? 686 : null,
    activeElectronics:
      nextAnswers.electronics === "active"
        ? true
        : nextAnswers.electronics === "passive" || nextAnswers.electronics === "coil-split"
          ? false
          : null,
    strings: nextAnswers.tuningScale === "extended" ? 7 : 6,
    tuning: nextAnswers.tuningScale === "drop" ? "Drop D" : "E Standard",
    selectedPosition: nextAnswers.selectorPosition ?? "bridge",
    pickups,
  };

  return {
    state: nextState,
    nextQuestion: null,
    profile,
  };
}
