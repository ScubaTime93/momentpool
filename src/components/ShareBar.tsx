"use client";

import { useEffect, useMemo, useState } from "react";

export default function ShareBar({ poolId }: { poolId: string }) {
  const [origin, setOrigin] = useState<string>(""); // empty on server
  const [copied, setCopied] = useState(false);

  // Only set origin after the component mounts in the browser
  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const shareUrl = useMemo(() => {
    if (!origin) return "";
    return `${origin}/p/${poolId}`;
  }, [origin, poolId]);

  const whatsappUrl = useMemo(() => {
    if (!shareUrl) return "";
    const text = `Join my MomentPool and make your guesses:\n${shareUrl}`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }, [shareUrl]);

  async function copyLink() {
    if (!shareUrl) return;

    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copy this link:", shareUrl);
    }
  }

  // Prevent hydration mismatch: render nothing until we have origin
  if (!origin) return null;

  return (
    <div
      style={{
        display: "flex",
        gap: "10px",
        alignItems: "center",
        marginTop: "16px",
        flexWrap: "wrap",
      }}
    >
      <button
        type="button"
        onClick={copyLink}
        style={{
          padding: "10px 14px",
          fontSize: "14px",
          cursor: "pointer",
        }}
      >
        {copied ? "Copied!" : "Copy link"}
      </button>

      <a
        href={whatsappUrl}
        target="_blank"
        rel="noreferrer"
        style={{
          padding: "10px 14px",
          fontSize: "14px",
          border: "1px solid #ccc",
          textDecoration: "none",
          display: "inline-block",
        }}
      >
        Share on WhatsApp
      </a>
    </div>
  );
}
