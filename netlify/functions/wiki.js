// API da Wiki: leitura pública; escrita só com login (validado aqui no servidor).
import { getStore } from "@netlify/blobs";
import { createHmac, scryptSync, timingSafeEqual, randomUUID } from "node:crypto";

const S = () => getStore("lutum-wiki");
const J = (d, c = 200) => new Response(JSON.stringify(d), { status: c, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const hash = (p) => scryptSync(String(p), "lutum-wiki", 32).toString("hex");
const eq = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
// Senha: variável ADMIN_PASSWORD (opcional) ou a definida no primeiro acesso ao painel.
const stored = async () => (process.env.ADMIN_PASSWORD ? hash(process.env.ADMIN_PASSWORD) : await S().get("adminhash"));
const mk = (key, exp) => exp + "." + createHmac("sha256", key).update(String(exp)).digest("hex");
const authed = async (req) => {
  const t = (req.headers.get("authorization") || "").slice(7);
  const k = await stored();
  const [e] = t.split(".");
  return !!(k && e && +e > Date.now() && eq(t, mk(k, e)));
};
const get = async (k, d) => (await S().get(k, { type: "json" })) ?? d;
const strip = (h) =>
  String(h || "")
    .replace(/<\s*(script|style|object|embed|form)[\s\S]*?(<\/\s*\1\s*>|$)/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*["']?\s*javascript:/gi, "$1=#");
const magic = (b) => {
  const u = new Uint8Array(b.slice(0, 12));
  if (u[0] === 0x89 && u[1] === 0x50) return "image/png";
  if (u[0] === 0xff && u[1] === 0xd8) return "image/jpeg";
  if (u[0] === 0x47 && u[1] === 0x49) return "image/gif";
  if (u[0] === 0x52 && u[1] === 0x49 && u[8] === 0x57) return "image/webp";
  return null;
};

export default async (req) => {
  const r = new URL(req.url).pathname.replace(/^.*?\/wiki\//, "").replace(/\/$/, "");
  const m = req.method;
  try {
    if (r === "site" && m === "GET") {
      const [settings, categories, pages] = await Promise.all([get("settings", {}), get("categories", []), get("pages", [])]);
      return J({ settings, categories, pages: pages.filter((p) => p.status === "published") });
    }
    if (r.startsWith("img/") && m === "GET") {
      const x = await S().getWithMetadata(r, { type: "arrayBuffer" });
      if (!x) return new Response("Não encontrado", { status: 404 });
      return new Response(x.data, { headers: { "content-type": x.metadata?.type || "image/png", "cache-control": "public, max-age=31536000, immutable" } });
    }
    if (r === "login" && m === "POST") {
      const { password } = await req.json().catch(() => ({}));
      if (!password) return J({ error: "Digite a senha." }, 400);
      let k = await stored();
      if (!k) {
        if (String(password).length < 8) return J({ error: "Primeiro acesso: escolha uma senha com 8+ caracteres." }, 400);
        k = hash(password);
        await S().set("adminhash", k);
      } else if (!eq(hash(password), k)) {
        await new Promise((ok) => setTimeout(ok, 800));
        return J({ error: "Senha incorreta." }, 401);
      }
      return J({ token: mk(k, Date.now() + 12 * 3600 * 1000), firstAccess: false });
    }
    if (!(await authed(req))) return J({ error: "Não autorizado." }, 401);
    if (r === "admin/site" && m === "GET") {
      const [settings, categories, pages] = await Promise.all([get("settings", {}), get("categories", []), get("pages", [])]);
      return J({ settings, categories, pages });
    }
    if (r === "admin/save" && m === "PUT") {
      const b = await req.json();
      if (!b || typeof b.settings !== "object" || !Array.isArray(b.categories) || !Array.isArray(b.pages)) return J({ error: "Dados inválidos." }, 400);
      if (b.categories.length > 500 || b.pages.length > 2000) return J({ error: "Limite excedido." }, 400);
      b.settings.home = strip(b.settings.home);
      b.pages.forEach((p) => (p.content = strip(p.content)));
      await Promise.all([S().setJSON("settings", b.settings), S().setJSON("categories", b.categories), S().setJSON("pages", b.pages)]);
      return J({ ok: true });
    }
    if (r === "admin/upload" && m === "POST") {
      const buf = await req.arrayBuffer();
      if (buf.byteLength > 4 * 1024 * 1024) return J({ error: "Imagem acima de 4 MB." }, 413);
      const type = magic(buf);
      if (!type) return J({ error: "Use PNG, JPG, GIF ou WEBP." }, 400);
      const id = randomUUID();
      await S().set("img/" + id, buf, { metadata: { type } });
      return J({ url: "/api/wiki/img/" + id });
    }
    return J({ error: "Rota inexistente." }, 404);
  } catch (e) {
    return J({ error: "Erro interno." }, 500);
  }
};
