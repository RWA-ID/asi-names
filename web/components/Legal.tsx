import type { ReactNode } from "react";
import { PageShell } from "./PageShell";

export const LEGAL_UPDATED = "29 November 2026";

export function Legal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <PageShell kicker={`LEGAL · LAST UPDATED ${LEGAL_UPDATED.toUpperCase()}`} title={title}>
      <article className="prose-legal glass max-w-[860px] p-6 md:p-10">{children}</article>
    </PageShell>
  );
}
