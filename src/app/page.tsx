import Link from "next/link";

export default function Home() {
  return (
    <main style={{ padding: "40px", fontFamily: "sans-serif" }}>
      <h1>MomentPool</h1>
      <p>
        Private prediction pools for life’s meaningful moments.
      </p>

      <p>
        Create a pool, invite friends and family, lock guesses, and
        reveal the outcome together.
      </p>

    <Link
      href="/create"
      style={{
        display: "inline-block",
        marginTop: "20px",
        padding: "12px 20px",
        fontSize: "16px",
        border: "1px solid #ccc",
        textDecoration: "none",
      }}
    >
      Create a pool
    </Link>

    </main>
  );
}
