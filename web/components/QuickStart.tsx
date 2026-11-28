"use client";

import { useActionState, useState } from "react";
import { deploy, type FormState } from "@/app/(dash)/actions";
import {
  Button, ButtonLink, Checkbox, CodeBlock, Field, Hidden, Inline, Input, Notice, Pill, Select,
} from "@/components/ui";
import { Logo } from "@/components/ui/Logo";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { TIER_LABEL, type Template } from "@/lib/templates";

type Opt = { value: string; label: string };
/** A server option with the reason it cannot run this template, if any. */
export type FitOpt = Opt & { misfit: string | null };

const empty: FormState = {};

/** Grid of starter templates; each card deploys in one step. */
export function QuickStart({ templates, projects, selected, servers, customize }: {
  templates: Template[]; projects: Opt[]; selected?: string;
  /** Per template id: the servers, best fit first. */
  servers: Record<string, FitOpt[]>;
  /** Per template id: link to the full deploy form, prefilled. */
  customize: Record<string, string>;
}) {
  const [open, setOpen] = useState<Template | null>(null);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {templates.map((t) => {
          const fits = servers[t.id]?.some((s) => !s.misfit);
          return (
            <section key={t.id} className="flex flex-col gap-3 rounded-card border border-border bg-surface p-5">
              <div className="flex items-start gap-3">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-subtle text-fg">
                  <Logo name={t.publisher} className="size-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="truncate">{t.name}</h3>
                  <Inline className="mt-1 gap-1.5">
                    <Pill tone={t.tier === "cpu" ? "success" : t.tier === "cpu-big" ? "warning" : "info"}>{TIER_LABEL[t.tier]}</Pill>
                    {t.gated && <Pill tone="warning">needs HF_TOKEN</Pill>}
                  </Inline>
                </div>
              </div>
              <p className="text-sm text-fg-muted">{t.summary}</p>
              <dl className="mt-auto grid grid-cols-3 gap-x-3 gap-y-1 text-xs">
                <dt className="text-fg-subtle">Hardware</dt><dd className="col-span-2">{t.hardware}</dd>
                <dt className="text-fg-subtle">License</dt><dd className="col-span-2">{t.license}</dd>
              </dl>
              <Inline className="pt-1">
                <Button type="button" size="sm" onClick={() => setOpen(t)}>Deploy</Button>
                <ButtonLink size="sm" variant="ghost" href={customize[t.id]}>Customize</ButtonLink>
                {!fits && <span className="text-xs text-fg-subtle">no server fits yet</span>}
              </Inline>
            </section>
          );
        })}
      </div>
      <Modal open={open !== null} onClose={() => setOpen(null)} title={open ? `Deploy ${open.name}` : ""} description={open?.hardware}>
        {open && <QuickDeployForm t={open} projects={projects} selected={selected} servers={servers[open.id] ?? []} customize={customize[open.id]} />}
      </Modal>
    </>
  );
}

function QuickDeployForm({ t, projects, selected, servers, customize }: {
  t: Template; projects: Opt[]; selected?: string; servers: FitOpt[]; customize: string;
}) {
  const [state, action, pending] = useActionState(deploy, empty);
  const v = state.values ?? {};
  const best = servers.find((s) => !s.misfit) ?? servers[0];
  const [serverId, setServerId] = useState(v.server_id ?? best?.value ?? "");
  const chosen = servers.find((s) => s.value === serverId);

  if (state.result?.api_key) {
    return (
      <div className="flex flex-col gap-4">
        <p>
          The deployment started. This is the model&apos;s API key, shown only once. It is also stored encrypted as the project
          secret <code>{state.result.api_key_secret}</code> and injected into apps and agents that use this model.
        </p>
        <CodeBlock>{state.result.api_key}</CodeBlock>
        <p className="text-sm text-fg-muted">Weights download on the first deploy; follow the progress on the service page.</p>
        <div className="flex justify-end"><ButtonLink href={`/services/${state.result.service_id}`}>Follow the deployment</ButtonLink></div>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      <Hidden name="kind" value={t.kind} />
      {Object.entries(t.values).map(([k, val]) => <Hidden key={k} name={k} value={val} />)}
      <Field label="Project / environment">
        <Select name="project" defaultValue={v.project ?? selected} required>
          {projects.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      </Field>
      <Field label="Server" error={chosen?.misfit ? `This server may be too small: ${chosen.misfit}.` : undefined}>
        <Select name="server_id" value={serverId} onChange={(e) => setServerId(e.target.value)} required>
          {servers.map((s) => <option key={s.value} value={s.value}>{s.label}{s.misfit ? ` · ${s.misfit}` : ""}</option>)}
        </Select>
      </Field>
      <Field label="Service name" hint={t.kind === "model" ? "the model name clients send to the gateway" : "other apps reach it at this hostname"}>
        <Input name="name" defaultValue={v.name ?? t.service} pattern="[a-z0-9][a-z0-9\-]{0,38}" required />
      </Field>
      {t.gated && (
        <Notice tone="info" className="mb-0">
          This model is gated. Accept its license on Hugging Face, then add your token as the <code>HF_TOKEN</code> secret
          of this environment (Projects → Environments &amp; secrets).
        </Notice>
      )}
      {t.note && <p className="text-sm text-fg-muted">{t.note}</p>}
      {t.kind === "model" && <Checkbox name="license_ack" label={`I have reviewed and accept the ${t.license} license`} required />}
      {state.error && (
        <Notice tone={state.code === "license_ack_required" ? "warning" : "danger"} className="mb-0">
          {state.error}
          {(state.code === "vram_insufficient" || state.code === "disk_insufficient") && (
            <Checkbox name="force" label="Deploy anyway" className="mt-2" />
          )}
        </Notice>
      )}
      <ModalActions>
        <ButtonLink variant="secondary" href={customize}>Customize</ButtonLink>
        <Button disabled={pending || servers.length === 0}>{pending ? "Checking…" : "Deploy"}</Button>
      </ModalActions>
    </form>
  );
}
