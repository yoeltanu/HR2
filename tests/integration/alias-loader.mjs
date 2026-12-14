// Memetakan alias "@/..." (tsconfig paths) agar modul TS dapat diimpor langsung oleh node test.
import { register } from "node:module";
import { pathToFileURL } from "node:url";
const root = pathToFileURL(new URL("../../", import.meta.url).pathname).href;
register("data:text/javascript," + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    if (spec.startsWith("@/")) {
      const p = ${JSON.stringify(root)} + spec.slice(2);
      for (const ext of ["", ".ts", "/index.ts"]) {
        try { return await next(p + ext, ctx); } catch {}
      }
    }
    return next(spec, ctx);
  }`));
