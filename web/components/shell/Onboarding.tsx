"use client";

import { useState, useTransition } from "react";
import { finishOnboarding, setDefaultProject } from "@/app/(dash)/actions";
import { CreateProjectForm } from "@/components/Forms";
import { Button, ChoiceCards, Hidden } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";

/**
 * Welcome dialog, shown once per user until they finish or skip it. Without
 * projects it creates the first one; with projects it asks which one opens by
 * default (or creates a new one). Both choices can be changed later on the
 * Projects and Account pages.
 */
export function Onboarding({ name, projects, canCreate, canDeploy }: {
  name: string; projects: { slug: string; name: string }[]; canCreate: boolean; canDeploy: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [mode, setMode] = useState<"pick" | "create">(projects.length ? "pick" : "create");
  const [choice, setChoice] = useState(projects[0]?.slug ?? "");
  const [pending, startTransition] = useTransition();
  const first = name.split(" ")[0];

  function skip() {
    setOpen(false);
    startTransition(() => finishOnboarding());
  }

  const title = mode === "create"
    ? projects.length ? "Create a project" : `Welcome to Byrgi${first ? `, ${first}` : ""}`
    : `Welcome${first ? `, ${first}` : ""}. Pick your default project`;
  const description = mode === "create"
    ? "Projects group services, models, API keys and secrets, each in isolated environments. Start with one; you can add more any time."
    : "It opens automatically when you sign in. You can change it later on the Projects or Account page.";

  return (
    <Modal open={open} onClose={skip} title={title} description={description} size="lg">
      {mode === "create" ? (
        <div className="flex flex-col gap-4">
          <CreateProjectForm onboarding defaultChecked submitLabel="Create and open" deployNext={canDeploy} />
          <div className="-mx-6 -mb-5 flex items-center justify-between gap-2 border-t border-border bg-subtle/50 px-6 py-3">
            {projects.length ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => setMode("pick")}>Back to my projects</Button>
            ) : <span />}
            <Button type="button" variant="ghost" size="sm" onClick={skip} disabled={pending}>Skip for now</Button>
          </div>
        </div>
      ) : (
        <form action={setDefaultProject} className="flex flex-col gap-5">
          <Hidden name="project" value={choice} />
          <ChoiceCards name="project_choice" value={choice} onChange={setChoice} className="max-h-80 overflow-y-auto lg:grid-cols-2"
            options={projects.map((p) => ({ value: p.slug, label: p.name, hint: p.slug }))} />
          <div className="-mx-6 -mb-5 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-subtle/50 px-6 py-4">
            {canCreate ? <Button type="button" variant="secondary" onClick={() => setMode("create")}>New project</Button> : <span />}
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" onClick={skip} disabled={pending}>Skip</Button>
              {canDeploy && (
                <Button variant="secondary" name="next" value={`/services/new?${new URLSearchParams({ kind: "quick", project: choice })}`} disabled={!choice}>
                  Set and deploy a model
                </Button>
              )}
              <Button name="next" value={`/projects/${encodeURIComponent(choice)}`} disabled={!choice}>Set as default</Button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
