/** Dá ou retira a uma conta o direito de confirmar pagamentos: node --env-file-if-exists=.env scripts/equipa.ts email@exemplo.com [retirar] */
import { agora, correr, um } from "../src/db.ts";

const [email = "", accao = "dar"] = process.argv.slice(2);
const u = await um<{ id: string }>("SELECT id FROM utilizadores WHERE email = ?", email.toLowerCase());
if (!u) { console.error("Não há conta com este email. Crie-a primeiro no site."); process.exit(1); }
if (accao === "retirar") await correr("DELETE FROM equipa WHERE utilizador_id = ?", u.id);
else await correr("INSERT INTO equipa (utilizador_id, desde) VALUES (?,?) ON CONFLICT (utilizador_id) DO NOTHING", u.id, agora());
console.log(accao === "retirar" ? "Acesso retirado." : "Esta conta já pode confirmar pagamentos.");
process.exit(0);
