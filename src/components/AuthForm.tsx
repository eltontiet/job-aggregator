"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "register" ? { name, email, password } : { email, password }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  const isRegister = mode === "register";

  return (
    <form onSubmit={submit} className="w-full max-w-sm rounded-lg bg-white p-6 shadow-sm ring-1 ring-stone-200">
      <h1 className="text-xl font-bold tracking-tight">{isRegister ? "Create your account" : "Log in"}</h1>
      <p className="mt-1 text-sm text-stone-600">
        {isRegister
          ? "Your resumes, applications and cover letters stay private to your account."
          : "Your resumes, applications and cover letters are private to your account."}
      </p>

      {isRegister && (
        <label className="mt-4 block text-sm font-medium text-stone-700">
          Name (optional)
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            className="mt-1 w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
          />
        </label>
      )}
      <label className="mt-4 block text-sm font-medium text-stone-700">
        Email
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          className="mt-1 w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
        />
      </label>
      <label className="mt-4 block text-sm font-medium text-stone-700">
        Password{isRegister ? " (8+ characters)" : ""}
        <input
          type="password"
          required
          minLength={isRegister ? 8 : undefined}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={isRegister ? "new-password" : "current-password"}
          className="mt-1 w-full rounded border border-stone-300 px-3 py-2 text-sm focus:border-stone-900 focus:outline-none"
        />
      </label>

      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

      <button
        type="submit"
        disabled={busy}
        className="mt-5 w-full rounded bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-700 disabled:opacity-60"
      >
        {busy ? "Please wait…" : isRegister ? "Create account" : "Log in"}
      </button>
    </form>
  );
}
