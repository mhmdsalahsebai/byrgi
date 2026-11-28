import {
  ArrowRight,
  ArrowsClockwise,
  ChartBar,
  CloudArrowUp,
  Key,
  Plugs,
  Robot,
  ShieldCheck,
  Star,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { CommandBar } from "@/components/CommandBar";
import { Footer } from "@/components/Footer";
import { HeroScene } from "@/components/HeroScene";
import { Landscape } from "@/components/Landscape";
import { Logo, LogoMarquee } from "@/components/Logos";
import { Nav } from "@/components/Nav";

export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Models />
        <Features />
        <Gateway />
        <How />
        <Cta />
      </main>
      <Footer />
    </>
  );
}

function Hero() {
  return (
    <section className="px-4 pt-14 sm:px-6 sm:pt-20">
      <div className="mx-auto max-w-3xl text-center">
        <p className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-fg">
          <Star weight="fill" className="size-3.5" /> Open source · runs on hardware you own
        </p>
        <h1 className="mt-5 font-display text-[44px] font-normal leading-[1.02] tracking-[-0.035em] text-fg sm:text-[72px] lg:text-[84px]">
          Your AI stack,
          <br />
          <span className="text-faint">on</span> your servers
        </h1>
        <p className="mx-auto mt-6 max-w-md text-[15.5px] leading-relaxed text-muted">
          Deploy open models, an OpenAI-compatible gateway, agents and MCP tools on machines you control. No data
          leaves your network.
        </p>
        <div className="mt-9">
          <CommandBar command="byrgi deploy model --repo Qwen/Qwen3-8B" />
        </div>
        <p className="mt-5 text-[13.5px] text-muted">
          Want the full picture first?{" "}
          <Link href="/docs" className="font-medium text-fg underline decoration-border-strong underline-offset-4 hover:decoration-fg">
            Read the docs
          </Link>
        </p>
      </div>
      <div className="mt-14 sm:mt-16">
        <HeroScene />
      </div>
    </section>
  );
}

function Models() {
  return (
    <section id="models" className="scroll-mt-20 px-4 py-16 sm:px-6 sm:py-20">
      <p className="text-center text-[13px] text-muted">Serve the open-weight models you already trust</p>
      <div className="mx-auto mt-8 max-w-6xl">
        <LogoMarquee />
      </div>
      <div className="mx-auto mt-10 flex max-w-3xl flex-wrap items-center justify-center gap-x-6 gap-y-3 text-[13px] text-muted">
        <span className="flex items-center gap-2"><Logo name="vllm" className="size-4" /> Served by vLLM</span>
        <span className="hidden h-3 w-px bg-border-strong sm:block" />
        <span className="flex items-center gap-2"><Logo name="huggingface" className="size-4" /> Hugging Face</span>
        <span className="flex items-center gap-2"><Logo name="modelscope" className="size-4" /> ModelScope</span>
        <span className="flex items-center gap-2"><CloudArrowUp className="size-4" /> S3 / MinIO</span>
        <span className="flex items-center gap-2"><HardDisk /> Local disk</span>
      </div>
    </section>
  );
}

function HardDisk() {
  return (
    <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <rect x="2" y="3" width="12" height="10" rx="2" />
      <path d="M2 9.5h12" />
      <circle cx="11.5" cy="11.2" r=".6" fill="currentColor" />
    </svg>
  );
}

const features = [
  {
    icon: ArrowsClockwise,
    title: "Zero-downtime model releases",
    body: "Every deploy is blue/green. The old release keeps serving until the new one answers a real completion request.",
  },
  {
    icon: Key,
    title: "Per-project API keys",
    body: "Keys only reach their project's models, with requests/min, tokens/min, budgets and expiry enforced at the gateway.",
  },
  {
    icon: Robot,
    title: "Agents with allowlisted tools",
    body: "Run Docker Agent services wired to your models and an MCP gateway that only exposes the tools you approve.",
  },
  {
    icon: ShieldCheck,
    title: "Nodes dial out, never in",
    body: "Servers join over mutual-TLS gRPC. No inbound SSH, secrets encrypted with AES-256-GCM and resolved at send time.",
  },
  {
    icon: ChartBar,
    title: "Usage you can answer for",
    body: "Requests, tokens and failures per day, model and key. Every MCP tool call lands in the audit log.",
  },
  {
    icon: Plugs,
    title: "Hosted models in the same place",
    body: "Put OpenAI, Anthropic, Gemini, Mistral or any OpenAI-compatible API behind the same keys and limits.",
  },
];

function Features() {
  return (
    <section id="product" className="scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24">
      <div className="mx-auto max-w-6xl">
        <SectionHead
          kicker="Product"
          title={<>Coolify meets an AI gateway, <span className="text-faint">for your own GPUs</span></>}
          body="One control plane for the servers, models, keys and agents your team relies on."
        />
        <div className="mt-14 grid gap-px overflow-hidden rounded-card border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <div key={f.title} className="bg-bg p-7 sm:p-8">
              <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent">
                <f.icon className="size-5" />
              </span>
              <h3 className="mt-6 text-[15.5px] font-medium text-fg">{f.title}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">{f.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Gateway() {
  return (
    <section className="px-4 py-16 sm:px-6 sm:py-24">
      <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1fr_1.15fr]">
        <div>
          <SectionHead
            align="left"
            kicker="Gateway"
            title={<>OpenAI-compatible <span className="text-faint">from the first deploy</span></>}
            body="Every running model is registered in the gateway as project/model. Point any OpenAI SDK at it and swap models without touching your code."
          />
          <ul className="mt-8 space-y-3 text-[14px] text-muted">
            {[
              "Keys are shown once and stored as SHA-256 hashes",
              "429s when a key passes its rate limit or budget",
              "Works with LangChain, LlamaIndex, Open WebUI and anything that speaks /v1",
            ].map((t) => (
              <li key={t} className="flex gap-3">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                {t}
              </li>
            ))}
          </ul>
          <Link href="/docs/gateway" className="mt-8 inline-flex items-center gap-1.5 text-[14px] font-medium text-fg hover:gap-2.5 transition-all">
            Gateway docs <ArrowRight className="size-4" />
          </Link>
        </div>
        <div className="overflow-hidden rounded-card border border-border bg-[#0f0d18] shadow-float">
          <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-3">
            <i className="size-2.5 rounded-full bg-white/15" />
            <i className="size-2.5 rounded-full bg-white/15" />
            <i className="size-2.5 rounded-full bg-white/15" />
            <span className="ml-3 font-mono text-[11.5px] text-white/40">client.py</span>
          </div>
          <pre className="overflow-x-auto p-5 font-mono text-[12.5px] leading-[1.8] text-[#e9e6f5]">
            <code>
              <span className="text-[#c4b5fd]">from</span> openai <span className="text-[#c4b5fd]">import</span> OpenAI{"\n\n"}
              client = OpenAI({"\n"}
              {"    "}base_url=<span className="text-[#86efac]">&quot;https://ai.acme.internal/v1&quot;</span>,{"\n"}
              {"    "}api_key=<span className="text-[#86efac]">&quot;sk-byrgi-…&quot;</span>,{"\n"}
              ){"\n\n"}
              reply = client.chat.completions.create({"\n"}
              {"    "}model=<span className="text-[#86efac]">&quot;support/qwen-7b&quot;</span>,{"\n"}
              {"    "}messages=[{"{"}<span className="text-[#86efac]">&quot;role&quot;</span>: <span className="text-[#86efac]">&quot;user&quot;</span>, <span className="text-[#86efac]">&quot;content&quot;</span>: <span className="text-[#86efac]">&quot;Hello&quot;</span>{"}"}],{"\n"}
              ){"\n"}
              <span className="text-white/35"># runs on your GPU, metered per key</span>
            </code>
          </pre>
        </div>
      </div>
    </section>
  );
}

const steps = [
  { n: "01", title: "Start the control plane", body: "One script brings up the API, dashboard, Postgres and gateway with generated credentials.", code: "scripts/start.sh" },
  { n: "02", title: "Add a server", body: "Run the printed install command on any Linux box. It joins over mTLS and reports its GPUs.", code: "byrgi servers add gpu-1" },
  { n: "03", title: "Deploy and call", body: "Pick a model, mint a key, call it like OpenAI. Logs, usage and limits are already on.", code: "byrgi keys demo create backend" },
];

function How() {
  return (
    <section id="how" className="scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24">
      <div className="mx-auto max-w-6xl">
        <SectionHead kicker="How it works" title={<>From bare metal to <span className="text-faint">a working endpoint</span></>} />
        <ol className="mt-14 grid gap-5 md:grid-cols-3">
          {steps.map((s) => (
            <li key={s.n} className="flex flex-col rounded-card border border-border bg-surface p-7">
              <span className="font-mono text-[12px] text-faint">{s.n}</span>
              <h3 className="mt-5 font-display text-[22px] tracking-tight text-fg">{s.title}</h3>
              <p className="mt-2 flex-1 text-[14px] leading-relaxed text-muted">{s.body}</p>
              <code className="mt-6 block truncate rounded-[10px] bg-subtle px-3 py-2.5 font-mono text-[12.5px] text-fg">
                $ {s.code}
              </code>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Cta() {
  return (
    <section className="px-4 pb-20 pt-8 sm:px-6">
      <div className="relative mx-auto max-w-6xl overflow-hidden rounded-hero px-6 py-20 text-center sm:py-24">
        <Landscape id="cta" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/10 to-black/35" />
        <div className="relative">
          <h2 className="font-display text-[36px] font-normal leading-[1.05] tracking-[-0.03em] text-white sm:text-[56px]">
            Own the whole stack
          </h2>
          <p className="mx-auto mt-4 max-w-md text-[15px] text-white/80">
            Free to self-host. Bring a GPU, or start on CPU with a tiny model to try it out.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/docs/quickstart" className="rounded-pill bg-white px-5 py-3 text-[14px] font-medium text-[#0b0a10] transition hover:bg-white/90">
              Get started
            </Link>
            <Link href="/docs" className="rounded-pill border border-white/50 bg-white/15 px-5 py-3 text-[14px] font-medium text-white backdrop-blur-md transition hover:bg-white/25">
              Browse the docs
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function SectionHead({
  kicker,
  title,
  body,
  align = "center",
}: {
  kicker: string;
  title: React.ReactNode;
  body?: string;
  align?: "center" | "left";
}) {
  const c = align === "center" ? "mx-auto text-center" : "";
  return (
    <div className={`max-w-2xl ${c}`}>
      <p className="text-[12.5px] font-medium uppercase tracking-[0.14em] text-accent">{kicker}</p>
      <h2 className="mt-4 font-display text-[34px] font-normal leading-[1.08] tracking-[-0.03em] text-fg sm:text-[48px]">{title}</h2>
      {body && <p className={`mt-4 max-w-lg text-[15px] leading-relaxed text-muted ${align === "center" ? "mx-auto" : ""}`}>{body}</p>}
    </div>
  );
}
