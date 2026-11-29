// Homebrew da ficha: agora salvo de forma permanente no Netlify Blobs.
import { getStore } from "@netlify/blobs";
const j = (d, c = 200) => new Response(JSON.stringify(d), { status: c, headers: { "content-type": "application/json" } });
export default async (req) => {
  const s = getStore("lutum-homebrew");
  const list = (await s.get("list", { type: "json" })) || [];
  if (req.method === "GET") return j(list);
  let b;
  try { b = await req.json(); } catch { return j({ error: "Dados inválidos." }, 400); }
  if (req.method === "POST") {
    if (!b || !b.nome || JSON.stringify(b).length > 100000) return j({ error: "Dados inválidos." }, 400);
    if (list.some((h) => h.nome === b.nome)) return j({ error: "Já existe um homebrew com este nome." }, 400);
    list.push(b);
    await s.setJSON("list", list);
    return j(b, 201);
  }
  if (req.method === "DELETE") {
    const i = list.findIndex((h) => h.nome === b.nome);
    if (i < 0) return j({ error: "Homebrew não encontrado." }, 404);
    list.splice(i, 1);
    await s.setJSON("list", list);
    return j({ success: true });
  }
  return j({ error: "Método não permitido." }, 405);
};
