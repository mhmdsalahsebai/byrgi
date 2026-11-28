"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { deploy, type FormState } from "@/app/(dash)/actions";
import {
  Button, ButtonLink, Checkbox, CodeBlock, Field, Hidden, Inline, Input, Notice, Pill, Select,
} from "@/components/ui";
import { Logo } from "@/components/ui/Logo";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { GROUP_LABEL, TIER_LABEL, type Template, type TemplateGroup } from "@/lib/templates";

type Opt = { value: string; label: string };
/** A server option with the reason it cannot run this template, if any. */
export type FitOpt = Opt & { misfit: string | null };

const empty: FormState = {};

type CardsProps = {
  templates: Template[]; projects: Opt[]; selected?: string;
  /** Per template id: the servers, best fit first. */
  servers: Record<string, FitOpt[]>;
  /** Per template id: link to the full deploy form, prefilled. */
  customize: Record<string, string>;
};

/** Grid of template cards; Deploy opens a short form that deploys in one step. */
export function TemplateCards({ templates, projects, selected, servers, customize }: CardsProps) {
  const [open, setOpen] = useState<Template | null>(null);
  const card = (t: Template) => {
    const fits = servers[t.id]?.some((s) => !s.misfit);
    return (
      <article key={t.id} className="flex flex-col gap-3 rounded-card border border-border bg-surface p-5">
        <div className="flex items-start gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-subtle text-fg">
            <Logo name={t.publisher} className="size-5" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate">{t.name}</h3>
            <Inline className="mt-1 gap-1.5">
              <Pill tone={t.tier === "cpu" ? "success" : t.tier === "cpu-big" ? "warning" : "info"}>{TIER_LABEL[t.tier]}</Pill>
              {t.gated && <Pill tone="warning">needs HF_TOKEN</Pill>}
              {t.kind === "app" && <Pill>app</Pill>}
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
      </article>
    );
  };
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{templates.map(card)}</div>
      <Modal open={open !== null} onClose={() => setOpen(null)} title={open ? `Deploy ${open.name}` : ""} description={open?.hardware}>
        {open && <QuickDeployForm t={open} projects={projects} selected={selected} servers={servers[open.id] ?? []} customize={customize[open.id]} />}
      </Modal>
    </>
  );
}

/** All starter templates by group; each card deploys in one step. */
export function QuickStart({ custom, ...props }: CardsProps & {
  /** Links to the regular deploy tabs, for anything not in the templates. */
  custom: { model: string; app: string; external: string };
}) {
  return (
    <>
      <Notice tone="info" title="These are one-click shortcuts, not the full list"
        actions={<ButtonLink size="sm" variant="secondary" href={custom.model}>Deploy any model</ButtonLink>}>
        Each template fills in the regular deploy form for you. Any other model from Hugging Face, ModelScope, S3 or a local folder, any container image, or a hosted API deploys from the other tabs.
      </Notice>
      <div className="flex flex-col gap-10">
        {(Object.keys(GROUP_LABEL) as TemplateGroup[]).map((g) => {
          const list = props.templates.filter((t) => t.group === g);
          if (list.length === 0) return null;
          return (
            <section key={g} aria-labelledby={`qs-${g}`} className="flex flex-col gap-4">
              <div>
                <h2 id={`qs-${g}`} className="text-base font-medium">{GROUP_LABEL[g].title}</h2>
                <p className="mt-1 text-sm text-fg-muted">{GROUP_LABEL[g].blurb}</p>
              </div>
              <TemplateCards {...props} templates={list} />
            </section>
          );
        })}
        <section aria-labelledby="qs-custom" className="flex flex-col gap-4 rounded-card border border-dashed border-border-strong p-5">
          <div>
            <h2 id="qs-custom" className="text-base font-medium">Not on the list?</h2>
            <p className="mt-1 text-sm text-fg-muted">Templates only cover popular setups. Deploy anything else with full control over the settings.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { href: custom.model, title: "Any open model", body: "vLLM model from Hugging Face, ModelScope, S3 / MinIO or a server folder." },
              { href: custom.app, title: "Any container", body: "Your own image, such as an embedding server or an API, optionally on a domain." },
              { href: custom.external, title: "Hosted API", body: "OpenAI, Anthropic, Gemini, Groq and more, behind the same gateway." },
            ].map((c) => (
              <Link key={c.title} href={c.href} className="group flex flex-col gap-1 rounded-lg border border-border bg-surface p-4 no-underline transition hover:border-border-strong">
                <span className="text-sm font-medium text-fg">{c.title} <span aria-hidden className="text-fg-subtle transition group-hover:text-fg">→</span></span>
                <span className="text-xs text-fg-muted">{c.body}</span>
              </Link>
            ))}
          </div>
        </section>
      </div>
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
