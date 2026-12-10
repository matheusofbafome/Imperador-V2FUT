import { useQuery } from "@tanstack/react-query";
import type { StudyPage } from "@imperador/contracts";
import { request, RequestError } from "./v1-api";

/** Load the complete, revision-consistent collection or expose an error, never a partial success. */
export async function readStudyCollection<T extends { id: string }>(
  path: string,
  signal?: AbortSignal,
  read: <R>(url: string, init?: RequestInit) => Promise<R> = request,
): Promise<T[]> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const items: T[] = [];
    const ids = new Set<string>();
    const cursors = new Set<string>();
    let cursor: string | null = null;
    let revision: number | undefined;
    let total: number | undefined;
    try {
      do {
        const url = new URL(path, "http://local.invalid");
        url.searchParams.set("pageSize", "100");
        if (cursor) url.searchParams.set("cursor", cursor);
        const page = await read<
          StudyPage<T> | { items: T[]; revision: number } | T[]
        >(url.pathname + url.search, { signal });
        // Legacy collections may return a plain array.
        if (Array.isArray(page)) return page;
        // Subjects are returned in full by the workspace resource route, without cursor metadata.
        if (
          url.pathname === "/api/v1/study-subjects" &&
          Array.isArray(page.items) &&
          !("total" in page) &&
          !("nextCursor" in page)
        )
          return page.items;
        if (
          !("total" in page) ||
          !("nextCursor" in page) ||
          !Array.isArray(page.items) ||
          typeof page.total !== "number" ||
          !Number.isSafeInteger(page.total) ||
          page.total < 0 ||
          !Number.isSafeInteger(page.revision) ||
          (page.nextCursor !== null &&
            (typeof page.nextCursor !== "string" ||
              page.nextCursor.length === 0))
        )
          throw new RequestError(
            502,
            "INVALID_COLLECTION",
            "A lista de Estudos veio incompleta. Tente atualizar.",
          );
        if (
          revision !== undefined &&
          (page.revision !== revision || page.total !== total)
        )
          throw new RequestError(
            409,
            "VERSION_CONFLICT",
            "Os registros mudaram durante a leitura. Atualize a lista.",
          );
        revision = page.revision;
        total = page.total;
        for (const item of page.items) {
          if (ids.has(item.id))
            throw new RequestError(
              502,
              "INVALID_COLLECTION",
              "A lista de Estudos repetiu registros. Tente atualizar.",
            );
          ids.add(item.id);
          items.push(item);
        }
        cursor = page.nextCursor;
        if (
          cursor &&
          (cursors.has(cursor) ||
            page.items.length === 0 ||
            items.length >= total)
        )
          throw new RequestError(
            502,
            "INVALID_COLLECTION",
            "Não foi possível continuar a lista de Estudos. Tente atualizar.",
          );
        if (cursor) cursors.add(cursor);
      } while (cursor);
      if (items.length !== total)
        throw new RequestError(
          502,
          "INVALID_COLLECTION",
          "A lista de Estudos está incompleta. Tente atualizar.",
        );
      return items;
    } catch (error) {
      if (
        attempt === 0 &&
        error instanceof RequestError &&
        error.code === "VERSION_CONFLICT"
      )
        continue;
      throw error;
    }
  }
  throw new RequestError(
    409,
    "VERSION_CONFLICT",
    "Os registros mudaram durante a leitura. Atualize a lista.",
  );
}

export function useStudyCollection<T extends { id: string }>(
  path: string | null,
) {
  return useQuery<T[]>({
    queryKey: ["v1", "study-collection", path],
    queryFn: ({ signal }) => readStudyCollection<T>(path!, signal),
    enabled: !!path,
  });
}
