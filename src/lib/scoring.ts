export function normalise(x: any) {
  return String(x ?? "").trim().toLowerCase();
}

export function daysBetween(a: string, b: string) {
  // expects YYYY-MM-DD
  const A = new Date(a + "T00:00:00");
  const B = new Date(b + "T00:00:00");
  const ms = 24 * 60 * 60 * 1000;

  if (Number.isNaN(A.getTime()) || Number.isNaN(B.getTime())) return 999999;
  return Math.abs(Math.round((A.getTime() - B.getTime()) / ms));
}

export function scoreQuestion({
  kind,
  outcome,
  guess,
  options,
}: {
  kind: string;
  outcome: any;
  guess: any;
  options: any;
}) {
  const weight = options?.scoring?.weight ?? 1;

  // Blank guesses: treat as "wrong" with small penalty (keeps leaderboard stable)
  const blank = guess === null || guess === undefined || String(guess).trim() === "";
  const blankPenaltyRaw = 2; // raw penalty before weighting

  if (outcome === null || outcome === undefined || String(outcome).trim() === "") {
    return { raw: 0, weighted: 0, explanation: "Outcome not set" };
  }

  if (kind === "choice" || kind === "text") {
    if (blank) {
      return {
        raw: blankPenaltyRaw,
        weighted: blankPenaltyRaw * weight,
        explanation: "No answer submitted",
      };
    }

    const correct = normalise(outcome) === normalise(guess);
    const raw = correct ? 0 : 1;

    return {
      raw,
      weighted: raw * weight,
      explanation: correct ? "Correct" : "Incorrect",
    };
  }

  if (kind === "date") {
    if (blank) {
      return {
        raw: blankPenaltyRaw,
        weighted: blankPenaltyRaw * weight,
        explanation: "No date submitted",
      };
    }

    const diffDays = daysBetween(String(outcome), String(guess));
    return {
      raw: diffDays,
      weighted: diffDays * weight,
      explanation: diffDays === 0 ? "Exact date" : `${diffDays} day(s) away`,
    };
  }

  if (kind === "number") {
    if (blank) {
      return {
        raw: blankPenaltyRaw,
        weighted: blankPenaltyRaw * weight,
        explanation: "No number submitted",
      };
    }

    const step = options?.step ?? 1; // e.g. 0.1 for kg
    const o = Number(outcome);
    const g = Number(guess);

    if (Number.isNaN(o) || Number.isNaN(g)) {
      return {
        raw: blankPenaltyRaw,
        weighted: blankPenaltyRaw * weight,
        explanation: "Invalid number",
      };
    }

    const diff = Math.abs(o - g);
    const stepsAway = Math.round(diff / step);

    return {
      raw: stepsAway,
      weighted: stepsAway * weight,
      explanation: diff === 0 ? "Exact value" : `${diff.toFixed(2)} away`,
    };
  }

  return { raw: 0, weighted: 0, explanation: "Unsupported type" };
}
