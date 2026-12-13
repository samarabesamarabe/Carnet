import { handle } from "@/lib/api";

// Toutes les adresses /api/... arrivent ici (voir next.config.mjs) ; le chemin est lu dans l’adresse d’origine.
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const go = (method) => async (req) => {
  // req.url garde l’adresse d’origine (/api/...), avant la réécriture.
  const p = new URL(req.url).pathname.replace(/^\/api\/?/, "");
  return handle(req, method, p.split("/").filter(Boolean).map(decodeURIComponent));
};
export const GET = go("GET");
export const POST = go("POST");
export const PUT = go("PUT");
export const PATCH = go("PATCH");
export const DELETE = go("DELETE");
