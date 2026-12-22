"use client";

import { Camera, ImageIcon, Trash2 } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { Card } from "@/components/ui/primitives";
import { setMenuPhoto } from "./actions";

/** Shrink in the browser: a phone photo of 4 MB becomes ~100 KB, enough for the tablet. */
async function shrink(file: File, max = 800): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.8);
}

export function DishPhoto({ recipeId, src, description }: { recipeId: string; src: string | null; description: string | null }) {
  const file = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(src);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) { setMsg({ ok: false, text: "Choisissez une image." }); return; }
    start(async () => {
      setMsg(null);
      try {
        const url = await shrink(f);
        const r = await setMenuPhoto(recipeId, url);
        if (r?.ok) setPreview(url);
        setMsg(r ? { ok: r.ok, text: r.message } : null);
      } catch {
        setMsg({ ok: false, text: "Cette image n'a pas pu être lue. Essayez une photo JPEG ou PNG." });
      }
    });
  };

  return (
    <Card className="mb-5 flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
      <div className="grid aspect-[4/3] w-full shrink-0 place-items-center overflow-hidden rounded-xl bg-subtle sm:w-56">
        {preview ? <img src={preview} alt="Photo du plat" className="size-full object-cover" /> : <ImageIcon className="size-10 text-faint" />}
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <p className="text-[16px] font-semibold">Photo et description sur la tablette</p>
          <p className="text-[15px] text-muted">{description ? `« ${description} »` : "Pas encore de description : ajoutez-la avec « Modifier »."}</p>
        </div>
        <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={pending} onClick={() => file.current?.click()} className="inline-flex h-12 items-center gap-2 rounded-xl bg-accent px-5 text-[16px] font-semibold text-white active:opacity-90 disabled:opacity-50">
            <Camera className="size-5" /> {pending ? "Envoi…" : preview ? "Changer la photo" : "Ajouter une photo"}
          </button>
          {preview && (
            <button type="button" disabled={pending} onClick={() => { if (confirm("Retirer la photo ?")) start(async () => { const r = await setMenuPhoto(recipeId, null); if (r?.ok) setPreview(null); setMsg(r ? { ok: r.ok, text: r.message } : null); }); }}
              className="inline-flex h-12 items-center gap-2 rounded-xl border border-line px-4 text-[16px] text-muted active:bg-subtle disabled:opacity-50">
              <Trash2 className="size-4" /> Retirer
            </button>
          )}
        </div>
        {msg && <p role="status" className={msg.ok ? "text-[15px] text-ok" : "text-[15px] text-bad"}>{msg.text}</p>}
      </div>
    </Card>
  );
}
