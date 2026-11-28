import { ArrowDown, CircleNotch, HardDrives, Plus, Sparkle, TrendUp } from "@phosphor-icons/react/dist/ssr";
import { Landscape } from "./Landscape";
import { Logo } from "./Logos";

const glass = "border border-white/50 bg-white/30 backdrop-blur-md text-white shadow-[0_1px_0_rgb(255_255_255/0.4)_inset]";

export function HeroScene() {
  return (
    <div className="relative mx-auto aspect-[4/5] w-full max-w-6xl overflow-hidden rounded-hero shadow-float sm:aspect-[16/10] lg:aspect-[16/8.5]">
      <Landscape id="hero" />

      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-4">
        {/* toolbar */}
        <div className="flex items-center gap-2 text-[12px]">
          <span className={`grid size-8 place-items-center rounded-full ${glass}`}>
            <ArrowDown className="size-3.5" />
          </span>
          <span className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 ${glass}`}>
            <Plus className="size-3.5" /> Deploy model
          </span>
          <span className={`hidden items-center gap-1.5 rounded-full px-3 py-1.5 sm:flex ${glass}`}>
            <HardDrives className="size-3.5" /> Add server
          </span>
        </div>

        {/* panel */}
        <div className="w-full max-w-[340px] rounded-2xl border border-white/60 bg-white/45 p-2.5 shadow-float backdrop-blur-xl">
          <div className="flex items-center gap-1.5 px-1.5 pb-2 pt-0.5 text-[11.5px] font-medium text-[#2a2440]">
            Deployments <span className="grid size-3.5 place-items-center rounded-full bg-[#2a2440] text-[8px] text-white">i</span>
          </div>
          <div className="rounded-xl bg-white p-3.5 text-[#14111f] shadow-soft">
            <div className="flex items-center gap-3">
              <span className="grid size-9 place-items-center rounded-full border border-black/10">
                <Logo name="qwen" className="size-4.5" />
              </span>
              <div className="flex items-baseline gap-1.5">
                <span className="font-display text-[28px] leading-none">4</span>
                <span className="text-[11.5px] text-[#5f5c6b]">models serving</span>
              </div>
              <span className="ml-auto flex items-center gap-1 rounded-full border border-black/10 px-2 py-1 text-[10.5px]">
                <TrendUp className="size-3 text-[#16a34a]" /> 182 tok/s
              </span>
            </div>
            <div className="mt-3.5 flex h-2.5 overflow-hidden rounded-full bg-[repeating-linear-gradient(135deg,#ece9f5_0_4px,#f8f7fc_4px_8px)]">
              <div className="h-full w-full origin-left animate-fill rounded-full bg-gradient-to-r from-[#3b2a8f] via-[#6d55e8] to-[#a99bf5]" />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[#5f5c6b]">
              <span className="flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-[#3b2a8f]" />Ready</span>
              <span className="flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-[#a99bf5]" />Downloading</span>
              <span className="ml-auto">gpu-1 · 2× L40S</span>
            </div>
          </div>
        </div>

        {/* status pill */}
        <div className="flex items-center gap-2 text-[12px]">
          <span className={`grid size-8 place-items-center rounded-full ${glass}`}>
            <Sparkle weight="fill" className="size-3.5" />
          </span>
          <span className={`flex items-center gap-2 rounded-full py-1.5 pl-3 pr-4 ${glass}`}>
            <CircleNotch className="size-3.5 animate-spin-slow" /> Deploying llama-3.1-8b…
          </span>
        </div>
      </div>
    </div>
  );
}
