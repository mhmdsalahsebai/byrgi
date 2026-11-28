"use client";

import { Check, Copy, Key, Laptop, Trash, X } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import { setDefaultProject } from "@/app/(dash)/actions";
import { authClient } from "@/lib/auth-client";
import { CreateButton, ModalActions, useModal } from "@/components/ui/Modal";
import {
  Avatar, Badge, Button, Checkbox, CodeBlock, EmptyRow, ErrorText, Field, FieldStatus, Input, Notice, Pill, QrCode, Section, Select,
  Table, Td, Th, THead, Tr, ago, cn,
} from "@/components/ui";

type Me = { id: string; name: string; email: string; emailVerified: boolean; role: string; twoFactorEnabled: boolean; createdAt: string };
type Res<T> = { data: T | null; error: { message?: string; status?: number } | null };

function msg(e: { message?: string; status?: number } | null | undefined, fallback = "Something went wrong.") {
  if (!e) return "";
  if (e.status === 429) return "Too many attempts. Wait a minute and try again.";
  return e.message || fallback;
}

function useLoad<T>(fn: () => Promise<Res<T>>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    const r = await fn();
    setData(r.data);
    setError(msg(r.error, ""));
  }, [fn]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload };
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button type="button" variant="secondary" size="sm" onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />} {done ? "Copied" : "Copy"}
    </Button>
  );
}

export function AccountSettings({ me, projects, defaultProject }: { me: Me; projects: { slug: string; name: string }[]; defaultProject: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface px-6 shadow-card">
      <ProfileSection me={me} />
      <DefaultProjectSection projects={projects} defaultProject={defaultProject} />
      <PasswordSection />
      <TwoFactorSection enabled={me.twoFactorEnabled} />
      <ApiKeysSection />
      <SessionsSection />
      <ConnectedAppsSection />
    </div>
  );
}

// ---------- Profile ----------

function ProfileSection({ me }: { me: Me }) {
  const router = useRouter();
  const [name, setName] = useState(me.name);
  const [state, setState] = useState<{ pending?: boolean; error?: string; saved?: boolean }>({});
  return (
    <>
      <Section title="Avatar" description="Generated from your name.">
        <Avatar name={name || me.email} size="lg" />
      </Section>
      <Section title="Personal information" description="Change your identity information."
        aside={<Button form="profile" disabled={state.pending || name.trim() === me.name || !name.trim()}>{state.pending ? "Saving…" : "Save"}</Button>}>
        <form id="profile" className="flex flex-col gap-4" onSubmit={async (e) => {
          e.preventDefault();
          setState({ pending: true });
          const { error } = await authClient.updateUser({ name: name.trim() });
          setState({ error: msg(error), saved: !error });
          if (!error) router.refresh();
        }}>
          <Field label="Name">
            <Input value={name} onChange={(e) => { setName(e.target.value); setState({}); }} maxLength={100} required autoComplete="name" />
          </Field>
          <Field label="Email" status={me.emailVerified ? <FieldStatus tone="success">Email verified</FieldStatus> : <FieldStatus tone="warning">Not verified</FieldStatus>}>
            <Input value={me.email} readOnly disabled />
          </Field>
          <Field label="Role" hint="set by an admin">
            <div><Badge status={me.role} /></div>
          </Field>
          {state.saved && <FieldStatus tone="success">Saved</FieldStatus>}
          <ErrorText>{state.error}</ErrorText>
        </form>
      </Section>
    </>
  );
}

// ---------- Password ----------

const RULES: { label: string; test: (p: string) => boolean }[] = [
  { label: "12 characters", test: (p) => p.length >= 12 },
  { label: "Capital & small", test: (p) => /[a-z]/.test(p) && /[A-Z]/.test(p) },
  { label: "Numbers", test: (p) => /\d/.test(p) },
  { label: "Symbols", test: (p) => /[^A-Za-z0-9]/.test(p) },
];

export function PasswordRules({ password }: { password: string }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {RULES.map((r) => {
        const ok = r.test(password);
        return (
          <li key={r.label} className={cn("flex items-center gap-1", ok ? "text-success" : "text-fg-subtle")}>
            {ok ? <Check className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />} {r.label}
          </li>
        );
      })}
    </ul>
  );
}

function PasswordSection() {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [state, setState] = useState<{ pending?: boolean; error?: string; saved?: boolean }>({});
  const strong = RULES.every((r) => r.test(pw));
  return (
    <Section title="Security" description="Change your password. Use at least 12 characters with a mix of letters, numbers and symbols."
      aside={<Button form="password" variant="secondary" disabled={state.pending || !strong || pw !== confirm}>{state.pending ? "Saving…" : "Save"}</Button>}>
      <form id="password" className="flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setState({ pending: true });
        const { error } = await authClient.changePassword({
          currentPassword: String(f.get("current")), newPassword: pw, revokeOtherSessions: f.get("revoke") === "on",
        });
        setState({ error: msg(error), saved: !error });
        if (!error) { setPw(""); setConfirm(""); e.currentTarget.reset(); }
      }}>
        <Field label="Current password"><Input name="current" type="password" autoComplete="current-password" required /></Field>
        <Field label="New password" status={<PasswordRules password={pw} />}>
          <Input type="password" value={pw} onChange={(e) => { setPw(e.target.value); setState({}); }} autoComplete="new-password" required maxLength={128} />
        </Field>
        <Field label="Confirm password" error={confirm && pw !== confirm ? "Passwords do not match." : undefined}>
          <Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required aria-invalid={!!confirm && pw !== confirm} />
        </Field>
        <Checkbox name="revoke" defaultChecked label="Sign out other devices" />
        {state.saved && <FieldStatus tone="success">Password changed</FieldStatus>}
        <ErrorText>{state.error}</ErrorText>
      </form>
    </Section>
  );
}

// ---------- Two-step authentication ----------

function TwoFactorSection({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "password" | "scan" | "codes" | "disable">("idle");
  const [setup, setSetup] = useState<{ totpURI: string; backupCodes: string[] } | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const secret = setup ? new URL(setup.totpURI).searchParams.get("secret") ?? "" : "";

  async function go<T>(fn: () => Promise<Res<T>>, next: (d: T) => void) {
    setPending(true);
    setError("");
    const r = await fn();
    setPending(false);
    if (r.error) setError(msg(r.error));
    else next(r.data as T);
  }

  let body: ReactNode;
  if (step === "password" || step === "disable") {
    body = (
      <form className="flex flex-col gap-4" onSubmit={(e) => {
        e.preventDefault();
        const password = String(new FormData(e.currentTarget).get("password"));
        if (step === "disable") go(() => authClient.twoFactor.disable({ password }), () => { setStep("idle"); router.refresh(); });
        else go(() => authClient.twoFactor.enable({ password }), (d) => { setSetup(d as { totpURI: string; backupCodes: string[] }); setStep("scan"); });
      }}>
        <Field label="Confirm your password"><Input name="password" type="password" autoComplete="current-password" autoFocus required /></Field>
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-2">
          <Button disabled={pending} variant={step === "disable" ? "danger" : "primary"}>{step === "disable" ? "Turn off" : "Continue"}</Button>
          <Button type="button" variant="ghost" onClick={() => { setStep("idle"); setError(""); }}>Cancel</Button>
        </div>
      </form>
    );
  } else if (step === "scan" && setup) {
    body = (
      <form className="flex flex-col gap-4" onSubmit={(e) => {
        e.preventDefault();
        const code = String(new FormData(e.currentTarget).get("code")).trim();
        go(() => authClient.twoFactor.verifyTotp({ code }), () => setStep("codes"));
      }}>
        <p className="text-sm">Scan this code with an authenticator app (1Password, Google Authenticator, Aegis…), then enter the 6-digit code it shows.</p>
        <div className="flex flex-wrap items-start gap-5">
          <QrCode value={setup.totpURI} label="Authenticator setup QR code" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="text-xs text-fg-muted">Can&apos;t scan? Enter this key:</span>
            <code className="self-start break-all">{secret}</code>
            <CopyButton text={secret} />
          </div>
        </div>
        <Field label="Code from the app"><Input name="code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required autoFocus className="w-40" /></Field>
        <ErrorText>{error}</ErrorText>
        <div><Button disabled={pending}>{pending ? "Verifying…" : "Turn on"}</Button></div>
      </form>
    );
  } else if (step === "codes" && setup) {
    body = (
      <div className="flex flex-col gap-3">
        <Notice tone="success" title="Two-step authentication is on" className="mb-0">
          Save these backup codes somewhere safe. Each one signs you in once if you lose your phone. They are not shown again.
        </Notice>
        <CodeBlock className="grid grid-cols-2 gap-1 break-normal">{setup.backupCodes.map((c) => <span key={c}>{c}</span>)}</CodeBlock>
        <div className="flex gap-2">
          <CopyButton text={setup.backupCodes.join("\n")} />
          <Button type="button" size="sm" onClick={() => { setStep("idle"); setSetup(null); router.refresh(); }}>Done</Button>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        <Checkbox checked={enabled} readOnly label="Two-step authentication"
          hint="When this is on, signing in also asks for a code from your authenticator app or a backup code."
          onClick={(e) => { e.preventDefault(); setStep(enabled ? "disable" : "password"); }} />
        <div>
          {enabled ? <FieldStatus tone="success">On</FieldStatus> : <FieldStatus tone="warning">Off: your account is protected by the password only</FieldStatus>}
        </div>
      </div>
    );
  }

  return <Section title="Two-step authentication" description="Protect your account with a time-based code (TOTP).">{body}</Section>;
}

// ---------- API keys ----------

type ApiKeyRow = { id: string; name: string | null; start: string | null; prefix: string | null; createdAt: string; expiresAt: string | null; lastRequest: string | null; enabled: boolean };

function ApiKeysSection() {
  const load = useCallback(() => authClient.apiKey.list() as Promise<Res<{ apiKeys: ApiKeyRow[] }>>, []);
  const { data, error: loadError, reload } = useLoad(load);
  const keys = data?.apiKeys ?? [];
  return (
    <Section title="API keys" description="Personal keys for the Byrgi dashboard API, for example the playground chat endpoint. A key acts as you, limited to chat, at 60 requests a minute.">
      <div className="flex justify-end">
        <CreateButton label="New key" size="sm" title="Create a personal API key" description="The key is shown once.">
          <CreatePersonalKey onCreated={reload} />
        </CreateButton>
      </div>
      <ErrorText>{loadError}</ErrorText>
      <div className="overflow-hidden rounded-md border border-border">
        <Table>
          <THead><tr><Th>Name</Th><Th>Key</Th><Th>Last used</Th><Th>Expires</Th><Th /></tr></THead>
          <tbody>
            {keys.map((k) => (
              <Tr key={k.id}>
                <Td className="font-medium">{k.name}</Td>
                <Td><code>{k.start ?? k.prefix}…</code></Td>
                <Td muted nowrap>{ago(k.lastRequest)}</Td>
                <Td muted nowrap>{k.expiresAt ? new Date(k.expiresAt).toLocaleDateString() : "never"}</Td>
                <Td>
                  <Button type="button" variant="danger" size="sm" aria-label={`Delete ${k.name}`}
                    onClick={async () => { await authClient.apiKey.delete({ keyId: k.id }); reload(); }}>
                    <Trash className="size-3.5" aria-hidden />
                  </Button>
                </Td>
              </Tr>
            ))}
            {keys.length === 0 && <EmptyRow cols={5}>No API keys.</EmptyRow>}
          </tbody>
        </Table>
      </div>
    </Section>
  );
}

function CreatePersonalKey({ onCreated }: { onCreated: () => void }) {
  const { close } = useModal();
  const [created, setCreated] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  if (created) {
    return (
      <div className="flex flex-col gap-3">
        <Notice tone="success" title="Copy this key now. It is shown only once." className="mb-0" actions={<CopyButton text={created} />} />
        <CodeBlock>{created}</CodeBlock>
        <CodeBlock>{`curl -N ${typeof window === "undefined" ? "" : window.location.origin}/api/chat -H "x-api-key: ${created}" \\
  -H "Content-Type: application/json" -d '{"model":"<project>/<model>","messages":[{"role":"user","content":"Hello"}]}'`}</CodeBlock>
        <div className="flex justify-end"><Button type="button" onClick={close}>Done</Button></div>
      </div>
    );
  }
  return (
    <form className="flex flex-col gap-4" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const days = Number(f.get("days"));
      setPending(true);
      setError("");
      const { data, error } = await authClient.apiKey.create({ name: String(f.get("name")).trim(), expiresIn: days ? days * 86400 : undefined });
      setPending(false);
      if (error) return setError(msg(error));
      setCreated((data as { key: string }).key);
      onCreated();
    }}>
      <Field label="Name"><Input name="name" required maxLength={64} placeholder="ci-smoke-test" autoFocus /></Field>
      <Field label="Expires">
        <Select name="days" defaultValue="90">
          <option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="365">1 year</option><option value="0">Never</option>
        </Select>
      </Field>
      <ErrorText>{error}</ErrorText>
      <ModalActions><Button disabled={pending}><Key className="size-3.5" aria-hidden /> Create key</Button></ModalActions>
    </form>
  );
}

// ---------- Default project ----------

function DefaultProjectSection({ projects, defaultProject }: { projects: { slug: string; name: string }[]; defaultProject: string }) {
  const [value, setValue] = useState(defaultProject);
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  return (
    <Section title="Default project" description="Opened automatically when you sign in or go to the home page. Without one, the dashboard opens the project you used last.">
      <form className="flex flex-col gap-4" action={(f) => startTransition(async () => { await setDefaultProject(f); setSaved(true); })}>
        <Field label="Project" status={saved && !pending ? <FieldStatus tone="success">Saved</FieldStatus> : undefined}>
          <Select name="project" value={value} onChange={(e) => { setValue(e.target.value); setSaved(false); }} disabled={projects.length === 0}>
            <option value="">No default (last used)</option>
            {projects.map((p) => <option key={p.slug} value={p.slug}>{p.name} ({p.slug})</option>)}
          </Select>
        </Field>
        <div className="flex justify-end"><Button disabled={pending || value === defaultProject && !saved}>{pending ? "Saving…" : "Save"}</Button></div>
      </form>
    </Section>
  );
}

// ---------- Sessions ----------

type SessionRow = { id: string; token: string; userAgent?: string | null; ipAddress?: string | null; createdAt: string; updatedAt: string };

function device(ua?: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Firefox\//.test(ua) ? "Firefox" : /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /curl/.test(ua) ? "curl" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

function SessionsSection() {
  const load = useCallback(() => authClient.listSessions() as Promise<Res<SessionRow[]>>, []);
  const { data, reload } = useLoad(load);
  const current = authClient.useSession().data?.session.token;
  return (
    <Section title="Sessions" description="Devices signed in to your account."
      aside={<Button type="button" variant="secondary" onClick={async () => { await authClient.revokeOtherSessions(); reload(); }}>Sign out other devices</Button>}>
      <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
        {(data ?? []).map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-4 py-3">
            <Laptop className="size-5 shrink-0 text-fg-muted" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-medium">{device(s.userAgent)} {s.token === current && <Pill tone="success">this device</Pill>}</div>
              <div className="text-xs text-fg-muted">{s.ipAddress || "unknown IP"} · active {ago(s.updatedAt)}</div>
            </div>
            {s.token !== current && (
              <Button type="button" variant="danger" size="sm" onClick={async () => { await authClient.revokeSession({ token: s.token }); reload(); }}>Sign out</Button>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

// ---------- Connected apps (MCP / OAuth consents) ----------

type Consent = { id: string; clientId: string; scopes: string[] | string; createdAt: string };

function ConnectedAppsSection() {
  const load = useCallback(() => authClient.oauth2.getConsents() as unknown as Promise<Res<Consent[]>>, []);
  const { data, reload } = useLoad(load);
  const consents = data ?? [];
  return (
    <Section title="Connected apps" description={<>MCP clients you allowed to use Byrgi as you. Point a client at <code>/api/mcp</code> on this dashboard to connect one.</>}>
      {consents.length === 0 ? (
        <p className="text-sm text-fg-muted">No apps connected.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {consents.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium"><code>{c.clientId}</code></div>
                <div className="text-xs text-fg-muted">{(Array.isArray(c.scopes) ? c.scopes : String(c.scopes).split(" ")).join(", ")} · since {new Date(c.createdAt).toLocaleDateString()}</div>
              </div>
              <Button type="button" variant="danger" size="sm" onClick={async () => { await authClient.oauth2.deleteConsent({ id: c.id }); reload(); }}>Revoke</Button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
