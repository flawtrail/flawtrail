import { OutboundError, type PluginRepository } from "@flawtrail/db";
import { MAX_PACKAGE_BYTES, PACKAGE_ENDING, PackageError, readPackage } from "@flawtrail/plugin-kit/package";
import type { PluginManifest } from "@flawtrail/plugin-kit";
import { flawtrailVersion } from "./version";
import { GitError, readRepository, readRepositoryFile, repositoryAddress } from "./git";

// Plugins from git repositories an administrator added. Nobody checks these,
// so they are marked untrusted wherever they appear, and each belongs to its
// repository: it can't pass for, or take over from, a plugin with the same id
// from somewhere else (catalog.ts).
//
// Flawtrail reads the built plugin files at the newest commit. It never builds
// or runs anything that is in the repository.

const MOST_FILES = 30;
export const MOST_REPOSITORIES = 50;

export interface RepositoryPlugin {
  path: string;
  /** Git's name for the file's content. */
  id: string;
  sha256: string;
  manifest: Pick<PluginManifest, "id" | "name" | "version" | "description" | "publisher" | "icon" | "category" | "license" | "homepage" | "source">;
  iconSvg?: string;
}
export type Repository = Omit<PluginRepository, "plugins"> & { plugins: RepositoryPlugin[] };

export const repositories = async (): Promise<Repository[]> => (await prisma.pluginRepository.findMany({ orderBy: { createdAt: "asc" } })) as unknown as Repository[];

/** The words for an administrator, or null when it is a fault of ours. */
export const repositoryProblem = (e: unknown): string | null => (e instanceof GitError || e instanceof OutboundError ? e.message : null);

async function look(url: string) {
  const { commit, files } = await readRepository(url, (path) => path.endsWith(PACKAGE_ENDING), MOST_FILES);
  const plugins: RepositoryPlugin[] = [];
  const problems: string[] = [];
  for (const f of files) {
    try {
      if (f.data.length > MAX_PACKAGE_BYTES) throw new PackageError(`A plugin can be at most ${MAX_PACKAGE_BYTES / 1024 / 1024} MB.`);
      const { package: { manifest: m, iconSvg }, hash } = readPackage(f.data.toString("utf8"), flawtrailVersion());
      plugins.push({ path: f.path, id: f.id, sha256: hash, manifest: { id: m.id, name: m.name, version: m.version, description: m.description, publisher: m.publisher, icon: m.icon, category: m.category, license: m.license, homepage: m.homepage, source: m.source }, iconSvg });
    } catch (e) {
      if (!(e instanceof PackageError)) throw e;
      problems.push(`${f.path}: ${e.message}`.slice(0, 500));
    }
  }
  return { commit, plugins: plugins as object[], problems, fetchedAt: new Date(), error: "" };
}

/** Adds a repository after reading it once. Throws GitError or OutboundError when that doesn't work. */
export async function addRepository(typed: string, addedById: string): Promise<PluginRepository> {
  const url = repositoryAddress(typed);
  if (await prisma.pluginRepository.findUnique({ where: { url } })) throw new GitError("That repository is added already.");
  if ((await prisma.pluginRepository.count()) >= MOST_REPOSITORIES) throw new GitError(`Flawtrail keeps at most ${MOST_REPOSITORIES} repositories. Remove one first.`);
  const found = await look(url);
  if (!found.plugins.length) throw new GitError(found.problems[0] ?? `There is no plugin in it. Its author has to put the built file, which ends in ${PACKAGE_ENDING}, in the repository.`);
  return prisma.pluginRepository.create({ data: { url, addedById, ...found } });
}

/** Looks at every repository again. One that can't be read keeps what it had. */
export async function refreshRepositories(): Promise<void> {
  for (const { id, url } of await prisma.pluginRepository.findMany({ select: { id: true, url: true } })) {
    const data = await look(url).catch((e) => {
      if (!repositoryProblem(e)) console.error(`[plugins] could not read ${url}`, e);
      return { error: repositoryProblem(e) ?? "It couldn't be read." };
    });
    // Removed while Flawtrail was reading it.
    await prisma.pluginRepository.updateMany({ where: { id }, data });
  }
}

/** The file of one of its plugins, fetched again. */
export const readRepositoryPlugin = async (url: string, p: Pick<RepositoryPlugin, "id">): Promise<string> => (await readRepositoryFile(url, p.id)).toString("utf8");
