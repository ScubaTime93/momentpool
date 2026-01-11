"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

export default function CreatePoolPage() {
  const router = useRouter();

  const [poolName, setPoolName] = useState("");
  const [description, setDescription] = useState("");
  const [lockDate, setLockDate] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    // 1) Create pool
    const { data: poolRow, error: poolError } = await supabase
      .from("pools")
      .insert([
        {
          name: poolName,
          description,
          lock_date: lockDate,
        },
      ])
      .select("id")
      .single();

    if (poolError) {
      alert("Something went wrong saving the pool: " + poolError.message);
      return;
    }

    const poolId = poolRow.id;

    // 2) Insert default Baby questions with weights + step
    const { error: questionsError } = await supabase.from("questions").insert([
      {
        pool_id: poolId,
        label: "Gender",
        kind: "choice",
        options_json: {
          options: ["Girl", "Boy", "Surprise"],
          scoring: { weight: 10 },
        },
      },
      {
        pool_id: poolId,
        label: "Birth date",
        kind: "date",
        options_json: {
          scoring: { weight: 3 },
        },
      },
      {
        pool_id: poolId,
        label: "Birth weight (kg)",
        kind: "number",
        options_json: {
          step: 0.1,
          scoring: { weight: 2 },
        },
      },
    ]);

    if (questionsError) {
      alert("Pool saved, but questions failed: " + questionsError.message);
      return;
    }

    router.push(`/p/${poolId}`);
  }

  return (
    <main style={{ padding: "40px", fontFamily: "sans-serif", maxWidth: "600px" }}>
      <h1>Create a MomentPool</h1>
      <p>Set up a private prediction pool and invite friends and family.</p>

      <form onSubmit={handleSubmit} style={{ marginTop: "24px" }}>
        <label style={{ display: "block", marginBottom: "16px" }}>
          <div style={{ fontWeight: 600, marginBottom: "6px" }}>Pool name</div>
          <input
            type="text"
            value={poolName}
            onChange={(e) => setPoolName(e.target.value)}
            placeholder="e.g. Baby Smith Arrival Pool"
            required
            style={{ width: "100%", padding: "10px", fontSize: "16px" }}
          />
        </label>

        <label style={{ display: "block", marginBottom: "16px" }}>
          <div style={{ fontWeight: 600, marginBottom: "6px" }}>Description</div>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="A short note for invitees..."
            rows={4}
            style={{ width: "100%", padding: "10px", fontSize: "16px" }}
          />
        </label>

        <label style={{ display: "block", marginBottom: "16px" }}>
          <div style={{ fontWeight: 600, marginBottom: "6px" }}>
            Lock guesses on
          </div>
          <input
            type="date"
            value={lockDate}
            onChange={(e) => setLockDate(e.target.value)}
            required
            style={{ width: "100%", padding: "10px", fontSize: "16px" }}
          />
        </label>

        <button
          type="submit"
          style={{ marginTop: "8px", padding: "12px 20px", fontSize: "16px" }}
        >
          Create pool
        </button>
      </form>
    </main>
  );
}
