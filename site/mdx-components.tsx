import type { MDXComponents } from "mdx/types";
import Link from "next/link";
import { isValidElement, type ComponentProps, type ReactNode } from "react";
import { CodeBlock } from "@/components/docs/CodeBlock";
import { PageActions } from "@/components/docs/PageActions";
import { slugify } from "@/lib/slug";

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

// h2/h3 get ids (the same ones the search index links to) and a hover anchor.
function heading(Tag: "h2" | "h3") {
  return function Heading({ children, ...props }: ComponentProps<"h2">) {
    const id = slugify(textOf(children));
    return (
      <Tag id={id} {...props}>
        <a href={`#${id}`} className="heading-anchor">
          {children}
        </a>
      </Tag>
    );
  };
}

export function useMDXComponents(components: MDXComponents): MDXComponents {
  return {
    a: ({ href = "", ...props }) =>
      href.startsWith("/") || href.startsWith("#") ? (
        <Link href={href} {...props} />
      ) : (
        <a href={href} target="_blank" rel="noreferrer" {...props} />
      ),
    h1: (props) => (
      <>
        <h1 {...props} />
        <PageActions />
      </>
    ),
    h2: heading("h2"),
    h3: heading("h3"),
    pre: ({ children, ...props }) => {
      const cls = isValidElement<{ className?: string }>(children) ? children.props.className : undefined;
      const lang = cls?.match(/language-([\w-]+)/)?.[1];
      return (
        <CodeBlock lang={lang} {...props}>
          {children}
        </CodeBlock>
      );
    },
    ...components,
  };
}
