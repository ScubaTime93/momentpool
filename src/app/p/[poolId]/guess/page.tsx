"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";

type Question = {
  id: string;
  label: string;
  kind: string;
  options_json: any;
};

export default function GuessPage({ params }: any) {
  const router = useRouter();

  const [poolId, setPoolId] = useState<string>("");
  const [lockDate, setLockDate] = useState<string>("");

  const [displayName, setDisplayName] = useState("");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);

  // -------------------------
  // Load pool + questions
  // -------------------------
  useEffect(() => {
    async function load() {
      const p = await params;
      setPoolId(p.poolId);

      // Load pool lock date
      const { data: poolData, error: poolError } = await supabase
        .from("pools")
        .select("lock_date")
        .eq("id", p.poolId)
        .single();

      if (poolError) {
        alert("Failed to load pool: " + poolError.message);
        setLoading(false);
        return;
      }

      setLockDate(poolData.lock_date);

      // Load questions
      const { data, error } = await supabase
        .from("questions")
        .select("id,label,kind,options_json")
        .eq("pool_id", p.poolId)
        .order("created_at", { ascending: true });

      if (error) {
        alert("Failed to load questions: " + error.message);
        setLoading(false);
        return;
      }

      setQuestions(data || []);
      setLoading(false);
    }

    load();
  }, [params]);

  // -------------------------
  // Lock check
  // -------------------------
  const today = new Date();
  const lock = lockDate ? new Date(lockDate + "T00:00:00") : null;
  const isLocked = lock ? today > lock : false;

  // -------------------------
  // Submit guesses
  // -------------------------
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    // Hard lock enforcement
    const { data: poolData, error: poolError } = await supabase
      .from("pools")
      .select("lock_date")
      .eq("id", poolId)
      .single();

    if (poolError) {
      alert("Could not verify lock date: " + poolError.message);
      return;
    }

    const now = new Date();
    const lockCheck = new Date(poolData.lock_date + "T00:00:00");

    if (now > lockCheck) {
      alert("Sorry, guesses are closed for this pool.");
      return;
    }

    if (!displayName.trim()) {
      alert("Please enter your name.");
      return;
    }

    // Create participant
    const { data: participant, error: participantError } = await supabase
      .from("participants")
      .insert([{ pool_id: poolId, display_name: displayName.trim() }])
      .select("id")
      .single();

    if (participantError) {
      alert("Failed to save participant: " + participantError.message);
      return;
    }

    // Save guesses
    const guessRows = questions.map((q) => ({
      pool_id: poolId,
      question_id: q.id,
      participant_id: participant.id,
      value_json: { value: answers[q.id] ?? null },
    }));

    const { error: guessesError } = await supabase
      .from("guesses")
      .insert(guessRows);

    if (guessesError) {
      alert("Failed to save guesses: " + guessesError.message);
      return;
    }

    alert("Thank you for submitting your guesses!");
    router.push(`/p/${poolId}`);
  }

  // -------------------------
  // UI states
  // -------------------------
  if (loading) {
    return (
      <main style={{ padding: "40px", fontFamily: "sans-serif" }}>
        <p>Loading…</p>
      </main>
    );
  }

  if (isLocked) {
    return (
      <main style={{ padding: "40px", fontFamily: "sans-serif" }}>
        <h1>Guesses are closed</h1>
        <p>This pool locked on <strong>{lockDate}</strong>.</p>
        <p>You can still view the pool and submitted guesses.</p>

        <p style={{ marginTop: "16px" }}>
          <a href={`/p/${poolId}`} style={{ textDecoration: "underline" }}>
            Back to pool
          </a>
        </p>
      </main>
    );
  }

  // -------------------------
  // Guess form
  // -------------------------
  return (
    <main style={{ padding: "40px", fontFamily: "sans-serif", maxWidth: "600px" }}>
      <h1>Make your guesses</h1>

      <form onSubmit={handleSubmit} style={{ marginTop: "24px" }}>
        <label style={{ display: "block", marginBottom: "16px" }}>
          <div style={{ fontWeight: 600, marginBottom: "6px" }}>Your name</div>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            style={{ width: "100%", padding: "10px", fontSize: "16px" }}
            placeholder="e.g. David"
          />
        </label>

        {questions.map((q) => (
          <div key={q.id} style={{ marginBottom: "16px" }}>
            <div style={{ fontWeight: 600, marginBottom: "6px" }}>{q.label}</div>

            {q.kind === "choice" ? (
              <select
                value={answers[q.id] ?? ""}
                onChange={(e) =>
                  setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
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
                value={answers[q.id] ?? ""}
                onChange={(e) =>
                  setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                }
                style={{ width: "100%", padding: "10px", fontSize: "16px" }}
              />
            ) : (
              <input
                type="number"
                step={q.options_json?.step ?? 1}
                min={q.options_json?.min ?? undefined}
                max={q.options_json?.max ?? undefined}
                value={answers[q.id] ?? ""}
                onChange={(e) =>
                  setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                }
                style={{ width: "100%", padding: "10px", fontSize: "16px" }}
              />
            )}
          </div>
        ))}

        <button
          type="submit"
          style={{ marginTop: "8px", padding: "12px 20px", fontSize: "16px" }}
        >
          Submit guesses
        </button>
      </form>
    </main>
  );
}
