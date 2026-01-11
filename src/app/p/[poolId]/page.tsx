import Link from "next/link";
import ShareBar from "@/components/ShareBar";
import { supabase } from "@/lib/supabaseClient";
import { scoreQuestion } from "@/lib/scoring";

interface PageProps {
  params: Promise<{
    poolId: string;
  }>;
}

type GuessRow = {
  participant_id: string;
  created_at: string;
  question_id: string;
  value_json: any;
  participants: any; // Supabase may return object or array
  questions: { id: string; label: string; kind: string; options_json: any } | null;
};

type OutcomeRow = {
  question_id: string;
  value_json: any;
};

function normalise(x: any) {
  return String(x ?? "").trim().toLowerCase();
}

function daysBetween(a: string, b: string) {
  const A = new Date(a + "T00:00:00");
  const B = new Date(b + "T00:00:00");
  const ms = 24 * 60 * 60 * 1000;
  if (Number.isNaN(A.getTime()) || Number.isNaN(B.getTime())) return null;
  return Math.abs(Math.round((A.getTime() - B.getTime()) / ms));
}

function getParticipantName(p: any) {
  if (!p) return "Unknown";
  if (Array.isArray(p)) return p[0]?.display_name ?? "Unknown";
  return p.display_name ?? "Unknown";
}

function formatDelta(kind: string, outcome: any, guess: any, q: any) {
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

function computeClosenessScore(kind: string, outcome: any, guess: any, q: any) {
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

    const step = q?.options_json?.step ?? 1;
    const diff = Math.abs(o - g);
    return Math.round(diff / step);
  }

  return 999999;
}

export default async function PoolPage({ params }: PageProps) {
  const { poolId } = await params;

  // Load pool
  const { data: pool, error: poolError } = await supabase
    .from("pools")
    .select("*")
    .eq("id", poolId)
    .single();

  if (poolError || !pool) {
    return (
      <main style={{ padding: "40px", fontFamily: "sans-serif" }}>
        <h1>Pool not found</h1>
        <p>This pool does not exist or may have been removed.</p>
      </main>
    );
  }

  // Guess count
  const { count: guessCount } = await supabase
    .from("participants")
    .select("id", { count: "exact", head: true })
    .eq("pool_id", poolId);

  const lockDateStr = pool.lock_date as string;
  const now = new Date();
  const lockDate = new Date(lockDateStr + "T00:00:00");
  const isLocked = now > lockDate;

  // Load outcomes if revealed
  let outcomeMap = new Map<string, any>();
  if (pool.is_revealed) {
    const { data: outcomesData } = await supabase
      .from("outcomes")
      .select("question_id,value_json")
      .eq("pool_id", poolId);

    const outcomes = (outcomesData as OutcomeRow[] | null) ?? [];
    outcomes.forEach((o) => outcomeMap.set(o.question_id, o.value_json?.value ?? null));
  }

  // Load guesses only when locked OR revealed
  let guesses: GuessRow[] = [];
  let guessesErrorMsg: string | null = null;

  if (isLocked || pool.is_revealed) {
    const { data, error } = await supabase
      .from("guesses")
      .select(
        `
        participant_id,
        created_at,
        question_id,
        value_json,
        participants ( display_name ),
        questions ( id, label, kind, options_json )
      `
      )
      .eq("pool_id", poolId);

    if (error) guessesErrorMsg = error.message;
    guesses = (data as GuessRow[] | null) ?? [];
  }

  // Group guesses by participant for the general guesses list
  const groupedByName: Record<string, { label: string; value: any }[]> = {};
  guesses.forEach((g) => {
    const name = getParticipantName(g.participants);
    const label = g.questions?.label ?? "Unknown question";
    const value = g.value_json?.value ?? null;

    if (!groupedByName[name]) groupedByName[name] = [];
    groupedByName[name].push({ label, value });
  });
  const participantNames = Object.keys(groupedByName);

  // Winner + leaderboard (only if revealed)
  let winnerBlock = null;

  if (pool.is_revealed) {
    const participantMap: Record<
      string,
      {
        name: string;
        total: number;
        dateScore: number;
        weightScore: number;
        earliestAt: string;
        breakdown: { label: string; explanation: string; weighted: number }[];
      }
    > = {};

    for (const g of guesses) {
      const pid = g.participant_id;
      const q = g.questions;
      if (!q) continue;

      if (!participantMap[pid]) {
        participantMap[pid] = {
          name: getParticipantName(g.participants),
          total: 0,
          dateScore: 999999,
          weightScore: 999999,
          earliestAt: g.created_at,
          breakdown: [],
        };
      }

      if (new Date(g.created_at).getTime() < new Date(participantMap[pid].earliestAt).getTime()) {
        participantMap[pid].earliestAt = g.created_at;
      }

      const outcome = outcomeMap.get(q.id) ?? null;
      const guess = g.value_json?.value ?? null;

      const res = scoreQuestion({
        kind: q.kind,
        outcome,
        guess,
        options: q.options_json,
      });

      participantMap[pid].total += res.weighted;

      participantMap[pid].breakdown.push({
        label: q.label,
        explanation: res.explanation,
        weighted: res.weighted,
      });

      if (q.kind === "date") participantMap[pid].dateScore = res.raw;
      if (q.kind === "number") participantMap[pid].weightScore = res.raw;
    }

    const leaderboard = Object.entries(participantMap)
      .map(([id, p]) => ({ id, ...p }))
      .sort((a, b) => {
        if (a.total !== b.total) return a.total - b.total;
        if (a.dateScore !== b.dateScore) return a.dateScore - b.dateScore;
        if (a.weightScore !== b.weightScore) return a.weightScore - b.weightScore;
        return new Date(a.earliestAt).getTime() - new Date(b.earliestAt).getTime();
      });

    const winner = leaderboard[0];

    winnerBlock = (
      <div style={{ marginTop: "16px" }}>
        <h2>Winner</h2>

        {winner ? (
          <div
            style={{
              border: "1px solid #ddd",
              borderRadius: "8px",
              padding: "14px",
              marginTop: "10px",
            }}
          >
            <div style={{ fontWeight: 800, fontSize: "18px" }}>{winner.name}</div>
            <div style={{ marginTop: "6px" }}>
              <strong>Total score:</strong> {winner.total}
            </div>

            <p style={{ marginTop: "10px", color: "#666" }}>
              Tie-breakers: closest birth date → closest birth weight → earliest submission.
            </p>

            <h3 style={{ marginTop: "14px" }}>Winner breakdown</h3>
            <ul style={{ margin: 0, paddingLeft: "18px" }}>
              {winner.breakdown.map((b, i) => (
                <li key={i}>
                  <strong>{b.label}:</strong> {b.explanation} (weighted: {b.weighted})
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p style={{ color: "#666" }}>No guesses submitted yet.</p>
        )}

        <h3 style={{ marginTop: "18px" }}>Leaderboard</h3>
        {leaderboard.length === 0 ? (
          <p style={{ color: "#666" }}>No guesses submitted yet.</p>
        ) : (
          <div style={{ marginTop: "10px" }}>
            {leaderboard.map((row) => (
              <div
                key={row.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  borderBottom: "1px solid #eee",
                  padding: "8px 0",
                }}
              >
                <span>{row.name}</span>
                <span>
                  <strong>{row.total}</strong>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Build results summary per question (server-side)
  const guessesByQuestion: Record<string, GuessRow[]> = {};
  for (const g of guesses) {
    if (!guessesByQuestion[g.question_id]) guessesByQuestion[g.question_id] = [];
    guessesByQuestion[g.question_id].push(g);
  }

  const questions = Array.from(
    new Map(
      guesses
        .filter((g) => g.questions)
        .map((g) => [g.questions!.id, g.questions!])
    ).values()
  );

  return (
    <main style={{ padding: "40px", fontFamily: "sans-serif", maxWidth: "900px" }}>
      <h1>{pool.name}</h1>
      <p>{pool.description}</p>

      <p style={{ marginTop: "16px" }}>
        <strong>Guesses lock on:</strong> {lockDateStr}
      </p>

      <p style={{ marginTop: "10px" }}>
        <strong>{guessCount ?? 0}</strong> people have guessed
      </p>

      <ShareBar poolId={poolId} />

      <p style={{ marginTop: "20px" }}>
        <Link href={`/p/${poolId}/guess`} style={{ textDecoration: "underline" }}>
          Make a guess
        </Link>
      </p>

      <p style={{ marginTop: "10px" }}>
        <Link href={`/p/${poolId}/reveal`} style={{ textDecoration: "underline" }}>
          Reveal outcome (admin)
        </Link>
      </p>

      <hr style={{ margin: "28px 0" }} />

      {/* Results */}
      {pool.is_revealed ? (
        <>
          {winnerBlock}

          <hr style={{ margin: "28px 0" }} />

          <h2>Results summary</h2>
          <p style={{ color: "#666" }}>
            The final outcomes compared to everyone’s guesses.
          </p>

          {questions.length === 0 ? (
            <p style={{ color: "#666" }}>No questions/guesses found.</p>
          ) : (
            questions.map((q) => {
              const outcomeValue = outcomeMap.get(q.id) ?? "";
              const rows = guessesByQuestion[q.id] ?? [];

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
                    {outcomeValue === "" ? (
                      <span style={{ color: "crimson" }}>Not set</span>
                    ) : (
                      String(outcomeValue)
                    )}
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
                              <tr key={r.participant_id + q.id}>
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
            })
          )}
        </>
      ) : (
        <div>
          <h2>Results</h2>
          <p style={{ color: "#666" }}>Results will appear once the outcome is revealed.</p>
        </div>
      )}

      <hr style={{ margin: "28px 0" }} />

      {/* Guesses */}
      <h2>Guesses</h2>

      {!isLocked && !pool.is_revealed ? (
        <p style={{ color: "#666" }}>Guesses are hidden until the lock date.</p>
      ) : guessesErrorMsg ? (
        <p style={{ color: "crimson" }}>Could not load guesses: {guessesErrorMsg}</p>
      ) : participantNames.length === 0 ? (
        <p style={{ color: "#666" }}>No guesses yet. Be the first!</p>
      ) : (
        <div style={{ marginTop: "16px" }}>
          {participantNames.map((name) => (
            <div
              key={name}
              style={{
                border: "1px solid #ddd",
                padding: "14px",
                borderRadius: "8px",
                marginBottom: "12px",
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: "8px" }}>{name}</div>
              <ul style={{ margin: 0, paddingLeft: "18px" }}>
                {groupedByName[name].map((item, idx) => (
                  <li key={idx}>
                    <strong>{item.label}:</strong> {String(item.value)}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <p style={{ marginTop: "24px", color: "#666" }}>
        Share this page with friends and family so they can take part.
      </p>
    </main>
  );
}
