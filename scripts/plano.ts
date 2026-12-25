/** Muda o plano de uma conta: node --env-file-if-exists=.env scripts/plano.ts email@exemplo.com despachante */
import { agora, correr, um } from "../src/db.ts";
import { ePlano, planos } from "../src/planos.ts";

const [email = "", plano = ""] = process.argv.slice(2);
if (!email || !ePlano(plano)) { console.error(`Uso: scripts/plano.ts <email> <${Object.keys(planos).join("|")}>`); process.exit(1); }
const u = await um<{ org_id: string }>("SELECT org_id FROM utilizadores WHERE email = ?", email.toLowerCase());
if (!u) { console.error("Não há conta com este email."); process.exit(1); }
await correr("INSERT INTO planos_org (org_id, plano, desde) VALUES (?,?,?) ON CONFLICT (org_id) DO UPDATE SET plano = excluded.plano, desde = excluded.desde, ate = NULL", u.org_id, plano, agora());
console.log(`Conta no plano ${planos[plano].nome}.`);
process.exit(0);
