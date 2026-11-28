import { DocsMobileNav, DocsPager, DocsSidebar } from "@/components/DocsNav";
import { Footer } from "@/components/Footer";
import { Nav } from "@/components/Nav";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Nav wide />
      <div className="mx-auto flex max-w-[1400px] gap-10 border-t border-border px-4 sm:px-6">
        <DocsSidebar />
        <main className="min-w-0 flex-1 pb-20">
          <DocsMobileNav />
          <article className="prose mx-auto max-w-3xl pt-10 lg:pt-14">{children}</article>
          <div className="mx-auto max-w-3xl">
            <DocsPager />
          </div>
        </main>
      </div>
      <Footer />
    </>
  );
}
