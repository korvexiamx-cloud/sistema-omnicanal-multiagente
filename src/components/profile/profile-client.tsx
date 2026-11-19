"use client";

import { cachedGet } from "@/lib/client-cache";
import { useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { ProAgendaPanel } from "@/components/settings/pro-agenda-panel";
import { ProfileEditor } from "@/components/settings/profile-editor";
import type { MemberProfileDto, ProProfileConfig } from "@/lib/pro-profile";
import { cn } from "@/lib/utils";

/**
 * Tarjeta que llega contraída: el encabezado abre y cierra. El contenido sigue montado (solo se
 * oculta) para no perder lo que se esté editando al cerrarla.
 */
function Collapsible({ title, children }: { title: string; description: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-border-strong bg-card shadow-sm">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 p-6 text-left"
      >
        <span>
          <span className="block font-semibold uppercase leading-snug tracking-tight">{title}</span>
        </span>
        <ChevronDown className={cn("mt-1 h-5 w-5 shrink-0 text-text-3 transition-transform", open && "rotate-180")} />
      </button>
      <div className={cn("px-6 pb-6", !open && "hidden")}>{children}</div>
    </div>
  );
}

/**
 * «Mi perfil»: lo que cada persona ve y edita de SÍ misma, sin importar su rol
 * (foto, datos profesionales, agenda). El servidor decide qué puede guardar.
 */
export function ProfileClient({ section }: { section: "perfil" | "agenda" }) {
  const [profile, setProfile] = useState<MemberProfileDto | null>(null);
  const [config, setConfig] = useState<ProProfileConfig>({});
  const [catalog, setCatalog] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  // El propietario solo puede cambiar su foto, no quitarla.
  const [isOwner, setIsOwner] = useState(false);

  const load = useCallback(async () => {
    const [mine, team] = await Promise.all([
      fetch("/api/team/profiles").then((r) => (r.ok ? r.json() : null)),
      cachedGet("/api/settings/team").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null]);
    if (!mine || !team) return setError("No se pudo cargar tu perfil");
    const me = (mine.profiles as MemberProfileDto[]).find((p) => p.userId === team.me);
    if (!me) return setError("Aún no tienes un perfil");
    setProfile(me);
    setIsOwner((team.members as { userId: string; role: string }[] | undefined)?.find((m) => m.userId === team.me)?.role === "owner");
    setConfig(mine.config ?? {});
    setCatalog(mine.catalog ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!profile) return <p className="text-sm text-muted-foreground">Cargando…</p>;
  return (
    <div className="space-y-6">
      {section === "perfil" ? (
        <>
          <Collapsible title="Mi perfil" description="Foto, datos profesionales y presentación: lo que ven tus clientes si lo activas.">
            <ProfileEditor
              key={`${profile.id}-${profile.photoUrl ? 1 : 0}`}
              profile={profile}
              config={config}
              catalog={catalog}
              canEdit
              canRemovePhoto={!isOwner}
              onSaved={() => void load()}
            />
          </Collapsible>
        </>
      ) : (
        <Collapsible title="Agenda y horario" description="Tu horario propio, ubicación, días bloqueados y próximos huecos.">
          <ProAgendaPanel userId={profile.userId} />
        </Collapsible>
      )}
    </div>
  );
}
