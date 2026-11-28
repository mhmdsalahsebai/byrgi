"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { ROLES, type Role } from "@/lib/permissions";
import { Avatar, Badge, Button, Card, EmptyRow, ErrorText, Field, Input, Notice, Pill, Select, Sub, Table, Td, Th, THead, Tr, ago } from "@/components/ui";
import { CreateButton, ModalActions, useModal } from "@/components/ui/Modal";
import { PasswordRules } from "./AccountSettings";

export type UserRow = {
  id: string; name: string; email: string; role: string; banned: boolean; banReason: string | null;
  twoFactorEnabled: boolean; createdAt: string;
};

export function UsersAdmin({ users, meId }: { users: UserRow[]; meId: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  async function act(id: string, fn: () => Promise<{ error: { message?: string } | null }>, after?: () => void) {
    setBusy(id);
    setError("");
    const { error } = await fn();
    setBusy("");
    if (error) return setError(error.message || "Failed.");
    after?.();
    router.refresh();
  }

  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      <Card title={`Users (${users.length})`} flush>
        <Table>
          <THead><tr><Th>User</Th><Th>Role</Th><Th>Security</Th><Th>Created</Th><Th /></tr></THead>
          <tbody>
            {users.map((u) => {
              const me = u.id === meId;
              return (
                <Tr key={u.id}>
                  <Td>
                    <div className="flex items-center gap-3">
                      <Avatar name={u.name || u.email} size="sm" />
                      <div className="min-w-0">
                        <div className="font-medium">{u.name} {me && <Pill tone="primary">you</Pill>}</div>
                        <div className="text-xs text-fg-muted">{u.email}</div>
                      </div>
                    </div>
                  </Td>
                  <Td>
                    {me ? <Badge status={u.role} /> : (
                      <Select aria-label={`Role of ${u.email}`} value={u.role} disabled={busy === u.id} className="h-8 w-32"
                        onChange={(e) => act(u.id, () => authClient.admin.setRole({ userId: u.id, role: e.target.value as Role }))}>
                        {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                      </Select>
                    )}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {u.banned ? <Badge status="banned" /> : null}
                      {u.twoFactorEnabled ? <Pill tone="success">2FA on</Pill> : <Pill tone="warning">2FA off</Pill>}
                    </div>
                    {u.banReason && <Sub>{u.banReason}</Sub>}
                  </Td>
                  <Td muted nowrap>{ago(u.createdAt)}</Td>
                  <Td>
                    {!me && (
                      <div className="flex justify-end gap-1.5">
                        <Button type="button" variant="secondary" size="sm" disabled={busy === u.id}
                          onClick={() => act(u.id, () => authClient.admin.revokeUserSessions({ userId: u.id }))}>Sign out</Button>
                        <Button type="button" variant="secondary" size="sm" disabled={busy === u.id || u.banned}
                          onClick={() => act(u.id, () => authClient.admin.impersonateUser({ userId: u.id }), () => { window.location.href = "/"; })}>Impersonate</Button>
                        {u.banned ? (
                          <Button type="button" variant="secondary" size="sm" disabled={busy === u.id}
                            onClick={() => act(u.id, () => authClient.admin.unbanUser({ userId: u.id }))}>Unban</Button>
                        ) : (
                          <Button type="button" variant="danger" size="sm" disabled={busy === u.id}
                            onClick={() => {
                              const reason = prompt(`Ban ${u.email}? They are signed out and cannot sign in. Reason (optional):`);
                              if (reason !== null) act(u.id, () => authClient.admin.banUser({ userId: u.id, banReason: reason || undefined }));
                            }}>Ban</Button>
                        )}
                        <Button type="button" variant="danger" size="sm" disabled={busy === u.id}
                          onClick={() => { if (confirm(`Delete ${u.email}? This cannot be undone.`)) act(u.id, () => authClient.admin.removeUser({ userId: u.id })); }}>Delete</Button>
                      </div>
                    )}
                  </Td>
                </Tr>
              );
            })}
            {users.length === 0 && <EmptyRow cols={5}>No users.</EmptyRow>}
          </tbody>
        </Table>
      </Card>
    </>
  );
}

/** "Add user" button for the page header; the form opens in a modal. */
export function AddUserButton() {
  return (
    <CreateButton label="Add user" title="Add a user" description="Share the password with them over a safe channel; they can change it on their Account page.">
      <CreateUser />
    </CreateButton>
  );
}

function CreateUser() {
  const router = useRouter();
  const { close } = useModal();
  const [pw, setPw] = useState("");
  const [state, setState] = useState<{ pending?: boolean; error?: string }>({});
  return (
      <form className="flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        setState({ pending: true });
        const email = String(f.get("email")).trim().toLowerCase();
        const { error } = await authClient.admin.createUser({
          name: String(f.get("name")).trim(), email, password: pw, role: String(f.get("role")) as Role,
        });
        if (error) return setState({ error: error.message || "Could not create the user." });
        form.reset();
        close();
        router.refresh();
      }}>
          <Field label="Name"><Input name="name" required maxLength={100} autoFocus /></Field>
          <Field label="Email"><Input name="email" type="email" required autoComplete="off" /></Field>
          <Field label="Password" status={<PasswordRules password={pw} />}>
            <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={12} maxLength={128} autoComplete="new-password" />
          </Field>
          <Field label="Role">
            <Select name="role" defaultValue="viewer">{ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}: {r.about}</option>)}</Select>
          </Field>
        <ErrorText>{state.error}</ErrorText>
        <ModalActions><Button disabled={state.pending}>{state.pending ? "Creating…" : "Add user"}</Button></ModalActions>
      </form>
  );
}
