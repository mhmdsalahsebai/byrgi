"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Button, ErrorText } from "@/components/ui";

export function ConsentButtons() {
  const [pending, setPending] = useState<"" | "allow" | "deny">("");
  const [error, setError] = useState("");
  async function answer(accept: boolean) {
    setPending(accept ? "allow" : "deny");
    setError("");
    const { data, error } = await authClient.oauth2.consent({ accept });
    if (error) {
      setPending("");
      setError(error.message || "Could not save your answer.");
      return;
    }
    const url = (data as { url?: string } | null)?.url;
    if (url) window.location.href = url;
  }
  return (
    <div className="flex flex-col gap-3">
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <Button type="button" variant="secondary" className="flex-1" disabled={!!pending} onClick={() => answer(false)}>
          {pending === "deny" ? "Denying…" : "Deny"}
        </Button>
        <Button type="button" className="flex-1" disabled={!!pending} onClick={() => answer(true)}>
          {pending === "allow" ? "Allowing…" : "Allow"}
        </Button>
      </div>
    </div>
  );
}
