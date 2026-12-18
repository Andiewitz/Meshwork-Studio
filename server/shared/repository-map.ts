import { z } from "zod";

export function repositorySlug(value: string) {
  const slug = value
    .trim()
    .replace(/^https:\/\/github\.com\//i, "")
    .replace(/\/$/, "")
    .replace(/\.git$/i, "");
  return /^[a-z0-9][a-z0-9-]{0,38}\/(?!\.{1,2}$)[a-z0-9_.-]{1,100}$/i.test(slug)
    ? slug
    : null;
}

export const repositoryMapSchema = z.object({
  repo: z.string().refine((value) => value === repositorySlug(value)),
  tree: z.string().regex(/^[a-f0-9]{40}$/),
  files: z.number().int().nonnegative(),
  partial: z.boolean(),
  modules: z
    .array(z.object({ path: z.string(), dependencies: z.array(z.string()) }))
    .min(1)
    .max(10),
});
export type RepositoryMap = z.infer<typeof repositoryMapSchema>;

export const refinement = z.object({
  summary: z.string().trim().min(1).max(500),
  components: z
    .array(
      z.object({
        index: z.number().int().nonnegative(),
        name: z.string().trim().min(1).max(30),
        type: z.enum(["app", "microservice", "worker", "gateway", "server"]),
        responsibility: z.string().trim().min(1).max(240),
      }),
    )
    .min(1)
    .max(10),
});

export type Refinement = z.infer<typeof refinement>;

/** Older projects may have free-form descriptions, so validate before linking. */
export function repositorySource(description?: string | null) {
  const [prefix, name, tree, ...rest] = description?.split(" · ") ?? [];
  if (
    prefix !== "GitHub" ||
    !name ||
    !tree ||
    rest.length ||
    !/^[a-f0-9]{40}$/.test(tree)
  )
    return null;
  const repo = repositorySlug(name);
  return repo === name ? { repo, tree } : null;
}
