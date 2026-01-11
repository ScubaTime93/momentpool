"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";

type Question = {
  id: string;
  label: string;
  kind: string;
  options_json: any;
};

type GuessRow = {
  participant_id: string;
  value_json: any;
  participants: { display_name: string }[] | { display_name: string } | null;
};

type PoolRow = {
  id: string;
  is_revealed: boolean;
};

function getWeight(q: Question) {
  return q.options_json?.scoring?.weight ?? 1;
}

function getStep(q: Question) {
  return q.options_json?.step ?? 1;
}

function scoringHint(q: Question) {
  const w = getWeight(q);

  if (q.kind === "choice" || q.kind === "text") {
    return `Exact match scores 0, otherwise 1 (weight ${w}).`;
  }

  if (q.kind === "date") {
    return `Scored by days away (weight ${w}). Tie-break #1.`;
  }

  if (q.kind === "number") {
    const step = getStep(q);
    return `Scored by distance in steps of ${step} (weight ${w}). Tie-break #2.`;
  }

  return `Weight ${w}.`;
}

function daysBetween(a: string, b: string) {
  // expects YYYY-MM-DD
  const A = new Date(a + "T00:00:00");
  const B = new Date(b + "T00:00:00");
  const ms = 24 * 60 * 60 * 1000;
  if (Number.isNaN(A.getTime()) || Number.isNaN(B.getTime())) return null;
  return Math.abs(Math.round((A.getTime() - B.getTime()) / ms));
}

function normalise(x: any) {
  return String(x ?? "").trim().toLowerCase();
}

function getParticipantName(p: GuessRow["participants"]) {
  if (!p) return "Unknown";
  if (Array.isArray(p)) return p[0]?.display_name ?? "Unknown";
  return p.display_name ?? "Unknown";
}

function formatDelta(kind: string, outcome: any, guess: any, q: Question) {
  if (outcome == null || outcome === "") return "Outcome not set";
  if (guess == null || guess === "") return "—";

  if (kind === "choice" || kind === "text") {
    return normalise(outcome) === normalise(guess) ? "✅ Correct" : "❌ Incorrect";
  }

  if (kind === "date") {
    const d = daysBetween(String(outcome), String(guess));
    if (d === null) return "Invalid date";
    return d === 0 ? "✅ Exact" : `${d} day(s) away`;
  }

  if (kind === "number") {
    const o = Number(outcome);
    const g = Number(guess);
    if (Number.isNaN(o) || Number.isNaN(g)) return "Invalid number";

    const diff = Math.abs(o - g);
    return diff === 0 ? "✅ Exact" : `${diff.toFixed(2)} away`;
  }

  return "—";
}

function computeClosenessScore(kind: string, outcome: any, guess: any, q: Question) {
  // Used to find "best guess" per question (lower is better)
  if (outcome == null || outcome === "" || guess == null || guess === "") return 999999;

  if (kind === "choice" || kind === "text") {
    return normalise(outcome) === normalise(guess) ? 0 : 1;
  }

  if (kind === "date") {
    const d = daysBetween(String(outcome), String(guess));
    return d == null ? 999999 : d;
  }

  if (kind === "number") {
    const o = Number(outcome);
    const g = Number(guess);
    if (Number.isNaN(o) || Number.isNaN(g)) return 999999;

    const step = q.options_json?.step ?? 1;
    const diff = Math.abs(o - g);
    return Math.round(diff / step);
  }

  return 999999;
}

export default function RevealPage({ params }: any) {
  const router = useRouter();

  const [poolId, setPoolId] = useState<string>("");
  const [pool, setPool] = useState<PoolRow | null>(null);

  const [questions, setQuestions] = useState<Question[]>([]);
  const [outcomes, setOutcomes] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);

  // Results data after reveal
  const [guessesByQuestion, setGuessesByQuestion] = useState<Record<string, GuessRow[]>>({});

  async function loadResults(pId: string, qs: Question[]) {
    // Load outcomes
    const { data: os, error: oErr } = await supabase
      .from("outcomes")
      .select("question_id,value_json")
      .eq("pool_id", pId);

    if (!oErr && os) {
      const map: Record<string, any> = {};
      for (const row of os as any[]) {
        map[row.question_id] = row.value_json?.value ?? "";
      }
      setOutcomes(map);
    }

    // Load guesses per question
    const result: Record<string, GuessRow[]> = {};
    for (const q of qs) {
      const { data: g, error: gErr } = await supabase
        .from("guesses")
        .select("participant_id,value_json,participants(display_name)")
        .eq("pool_id", pId)
        .eq("question_id", q.id);

      if (!gErr && g) {
        result[q.id] = g as GuessRow[];
      } else {
        result[q.id] = [];
      }
    }

    setGuessesByQuestion(result);
  }

  useEffect(() => {
    async function load() {
      const p = await params;
      setPoolId(p.poolId);

      // Pool status
      const { data: poolData, error: poolErr } = await supabase
        .from("pools")
        .select("id,is_revealed")
        .eq("id", p.poolId)
        .single();

      if (poolErr) {
        alert("Failed to load pool: " + poolErr.message);
        setLoading(false);
        return;
      }
      setPool(poolData as PoolRow);

      // Questions
      const { data: qs, error: qErr } = await supabase
        .from("questions")
        .select("id,label,kind,options_json")
        .eq("pool_id", p.poolId)
        .order("created_at", { ascending: true });

      if (qErr) {
        alert("Failed to load questions: " + qErr.message);
        setLoading(false);
        return;
      }

      const qList = (qs || []) as Question[];
      setQuestions(qList);

      // Existing outcomes
      const { data: os, error: oErr } = await supabase
        .from("outcomes")
        .select("question_id,value_json")
        .eq("pool_id", p.poolId);

      if (!oErr && os) {
        const map: Record<string, any> = {};
        for (const row of os as any[]) {
          map[row.question_id] = row.value_json?.value ?? "";
        }
        setOutcomes(map);
      }

      // If already revealed, load the results view
      if ((poolData as PoolRow).is_revealed) {
        await loadResults(p.poolId, qList);
      }

      setLoading(false);
    }

    load();
  }, [params]);

  async function handleReveal(e: React.FormEvent) {
    e.preventDefault();

    // Save outcomes
    const rows = questions.map((q) => ({
      pool_id: poolId,
      question_id: q.id,
      value_json: { value: outcomes[q.id] ?? null },
    }));

    const { error: upsertErr } = await supabase
      .from("outcomes")
      .upsert(rows, { onConflict: "pool_id,question_id" });

    if (upsertErr) {
      alert("Failed to save outcomes: " + upsertErr.message);
      return;
    }

    // Mark revealed
    const { error: poolErr } = await supabase
      .from("pools")
      .update({ is_revealed: true, revealed_at: new Date().toISOString() })
      .eq("id", poolId);

    if (poolErr) {
      alert("Saved outcomes, but failed to mark pool revealed: " + poolErr.message);
      return;
    }

    alert("Outcome revealed! Results and winner are now visible.");

    setPool({ id: poolId, is_revealed: true });
    await loadResults(poolId, questions);

    // optional: go back to pool page
    // router.push(`/p/${poolId}`);
  }

  const questionsSorted = useMemo(() => {
    return [...questions].sort((a, b) => getWeight(b) - getWeight(a));
  }, [questions]);

  if (loading) {
    return (
      <main style={{ padding: "40px", fontFamily: "sans-serif" }}>
        <p>Loading…</p>
      </main>
    );
  }

  return (
    <main style={{ padding: "40px", fontFamily: "sans-serif", maxWidth: "900px" }}>
      <h1>Reveal outcome</h1>

      <p style={{ color: "#666", marginTop: "8px" }}>
        Enter the actual outcome values. This will reveal results and calculate the winner.
      </p>

      <div
        style={{
          marginTop: "16px",
          padding: "14px",
          border: "1px solid #ddd",
          borderRadius: "8px",
          background: "#fafafa",
        }}
      >
        <strong>Scoring rules (Baby Pool)</strong>
        <ul style={{ marginTop: "10px", paddingLeft: "18px" }}>
          <li><strong>Total score:</strong> weighted sum across questions (lower is better).</li>
          <li><strong>Tie-breakers:</strong> closest birth date → closest birth weight → earliest submission.</li>
        </ul>
      </div>

      <form onSubmit={handleReveal} style={{ marginTop: "24px" }}>
        {questionsSorted.map((q) => (
          <div
            key={q.id}
            style={{
              marginBottom: "18px",
              border: "1px solid #eee",
              borderRadius: "8px",
              padding: "14px",
            }}
          >
            <div style={{ fontWeight: 800, marginBottom: "6px" }}>
              {q.label}{" "}
              <span style={{ color: "#666", fontWeight: 600 }}>
                (weight {getWeight(q)})
              </span>
            </div>

            <div style={{ color: "#666", fontSize: "14px", marginBottom: "10px" }}>
              {scoringHint(q)}
            </div>

            {q.kind === "choice" ? (
              <select
                value={outcomes[q.id] ?? ""}
                onChange={(e) =>
                  setOutcomes((prev) => ({ ...prev, [q.id]: e.target.value }))
                }
                style={{ width: "100%", padding: "10px", fontSize: "16px" }}
              >
                <option value="">Select…</option>
                {(q.options_json?.options || []).map((opt: string) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            ) : q.kind === "date" ? (
              <input
                type="date"
                value={outcomes[q.id] ?? ""}
                onChange={(e) =>
                  setOutcomes((prev) => ({ ...prev, [q.id]: e.target.value }))
                }
                style={{ width: "100%", padding: "10px", fontSize: "16px" }}
              />
            ) : (
              <input
                type="number"
                step={q.options_json?.step ?? 1}
                min={q.options_json?.min ?? undefined}
                max={q.options_json?.max ?? undefined}
                value={outcomes[q.id] ?? ""}
                onChange={(e) =>
                  setOutcomes((prev) => ({ ...prev, [q.id]: e.target.value }))
                }
                style={{ width: "100%", padding: "10px", fontSize: "16px" }}
              />
            )}
          </div>
        ))}

        <button
          type="submit"
          style={{
            marginTop: "8px",
            padding: "12px 20px",
            fontSize: "16px",
            cursor: "pointer",
          }}
        >
          Save & Reveal outcome
        </button>

        <p style={{ marginTop: "12px", color: "#666" }}>
          After revealing, the detailed results will appear below.
        </p>

        <p style={{ marginTop: "12px" }}>
          <a href={`/p/${poolId}`} style={{ textDecoration: "underline" }}>
            Back to pool page
          </a>
        </p>
      </form>

      {/* RESULTS VIEW */}
      {pool?.is_revealed && (
        <div style={{ marginTop: "36px" }}>
          <hr style={{ margin: "28px 0" }} />

          <h2>Results summary</h2>
          <p style={{ color: "#666" }}>
            These are the final outcomes compared to everyone’s guesses.
          </p>

          {questionsSorted.map((q) => {
            const outcomeValue = outcomes[q.id] ?? "";
            const rows = guessesByQuestion[q.id] ?? [];

            // find best guess(es) for this question
            let best = 999999;
            const scored = rows.map((r) => {
              const guess = r.value_json?.value ?? "";
              const s = computeClosenessScore(q.kind, outcomeValue, guess, q);
              if (s < best) best = s;
              return { ...r, guess, score: s };
            });

            const bestIds = new Set(
              scored.filter((r) => r.score === best).map((r) => r.participant_id)
            );

            return (
              <div key={q.id} style={{ marginTop: "26px" }}>
                <h3 style={{ marginBottom: "6px" }}>{q.label}</h3>
                <p style={{ marginTop: 0 }}>
                  <strong>Outcome:</strong>{" "}
                  {outcomeValue === "" ? <span style={{ color: "crimson" }}>Not set</span> : String(outcomeValue)}
                </p>

                {rows.length === 0 ? (
                  <p style={{ color: "#666" }}>No guesses submitted for this question.</p>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table
                      style={{
                        width: "100%",
                        borderCollapse: "collapse",
                        border: "1px solid #eee",
                      }}
                    >
                      <thead>
                        <tr style={{ background: "#fafafa" }}>
                          <th style={{ textAlign: "left", padding: "10px", borderBottom: "1px solid #eee" }}>
                            Participant
                          </th>
                          <th style={{ textAlign: "left", padding: "10px", borderBottom: "1px solid #eee" }}>
                            Guess
                          </th>
                          <th style={{ textAlign: "left", padding: "10px", borderBottom: "1px solid #eee" }}>
                            Delta
                          </th>
                          <th style={{ textAlign: "left", padding: "10px", borderBottom: "1px solid #eee" }}>
                            Best?
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {scored.map((r) => {
                          const name = getParticipantName(r.participants);
                          const delta = formatDelta(q.kind, outcomeValue, r.guess, q);
                          const isBest = bestIds.has(r.participant_id);

                          return (
                            <tr key={r.participant_id}>
                              <td style={{ padding: "10px", borderBottom: "1px solid #eee" }}>{name}</td>
                              <td style={{ padding: "10px", borderBottom: "1px solid #eee" }}>
                                {r.guess === "" ? "—" : String(r.guess)}
                              </td>
                              <td style={{ padding: "10px", borderBottom: "1px solid #eee" }}>{delta}</td>
                              <td style={{ padding: "10px", borderBottom: "1px solid #eee" }}>
                                {isBest ? "🏆" : ""}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
