import { asc, eq } from "drizzle-orm";
import { PageForm } from "@/components/ui/page-form";
import { ActionButton } from "@/components/ui/panel-form";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { roles, users } from "@/db/schema";
import { MODULES, roleLabel } from "@/domain/permissions";
import { getContext } from "@/server/context";
import { saveRoles, toggleUser } from "./actions";
import { MyPassword, UserForm } from "./team-ui";

export const metadata = { title: "Équipe et accès" };

export default async function TeamPage() {
  const { db, org, user } = await getContext("team");
  const allRoles = await db.select().from(roles).where(eq(roles.organizationId, org.id)).orderBy(asc(roles.createdAt));
  const people = await db.select().from(users).where(eq(users.organizationId, org.id)).orderBy(asc(users.name));
  const roleOpts = allRoles.map((r) => ({ id: r.id, name: roleLabel(r) }));
  return (
    <div className="animate-rise">
      <PageHeader title="Équipe et accès" description="Qui peut se connecter, et ce que chacun peut ouvrir." actions={<><MyPassword /><UserForm roles={roleOpts} /></>} />

      <Card className="mb-5 overflow-hidden">
        <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[15px] font-medium">Comptes</h2>
        <ul>
          {people.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line/70 px-5 py-3 last:border-0">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-[16px] font-medium">{p.name}{p.id === user.id && <Badge tone="accent">Vous</Badge>}{!p.isActive && <Badge tone="bad">Bloqué</Badge>}{!p.passwordHash && <Badge tone="warn">Sans mot de passe</Badge>}</div>
                <div className="text-[14px] text-muted">{p.email} · {roleLabel(allRoles.find((r) => r.id === p.roleId))}</div>
              </div>
              <div className="flex items-center gap-1">
                <UserForm u={{ id: p.id, name: p.name, email: p.email, roleId: p.roleId }} roles={roleOpts} />
                {p.id !== user.id && <ActionButton action={toggleUser.bind(null, p.id)} label={p.isActive ? "Bloquer" : "Débloquer"} confirm={p.isActive ? "Bloquer ce compte ?" : undefined} variant="ghost" />}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <PageForm action={saveRoles} submit="Enregistrer les accès">
        <Card className="overflow-hidden">
          <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[15px] font-medium">Ce que chaque rôle peut ouvrir</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-[15px]">
              <thead><tr className="border-b border-line text-left text-[13px] text-muted">
                <th className="px-5 py-2 font-medium">Rôle</th>
                {MODULES.map((m) => <th key={m.key} className="px-2 py-2 text-center font-medium">{m.label}</th>)}
              </tr></thead>
              <tbody>
                {allRoles.map((r) => {
                  const all = r.permissions.includes("*");
                  return (
                    <tr key={r.id} className="border-b border-line/70 last:border-0">
                      <td className="px-5 py-2.5 font-medium">{roleLabel(r)}{all && <span className="block text-[12.5px] font-normal text-muted">Tous les accès</span>}</td>
                      {MODULES.map((m) => (
                        <td key={m.key} className="px-2 py-2.5 text-center">
                          <input type="checkbox" name={`m_${r.id}_${m.key}`} defaultChecked={all || r.permissions.includes(m.key)} disabled={all} aria-label={`${roleLabel(r)} : ${m.label}`} className="size-[18px] accent-[#0f7b5f]" />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </PageForm>
    </div>
  );
}
