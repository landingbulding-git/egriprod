import { useEffect, useState } from 'react';
import type { Project } from '../projects';

type Entry = { id: string; project?: Project };
type Kind = 'video' | 'music' | 'beat' | 'thumb';

const media = (key: string) => `/review/media/${key}`;
const fileName = (key: string) => key.split('/').pop();
const isBeat = (key: string) => key.split('/')[1]?.startsWith('beat') ?? false;
const ACCEPT: Record<Kind, string> = {
  video: '.mp4,.mov,.m4v,.webm', music: '.mp3,.wav,.m4a', beat: '.mp3,.wav,.m4a', thumb: '.jpg,.jpeg,.png,.webp',
};
const field = 'w-full rounded-lg border border-[#3e3b36] bg-[#141414] px-3 py-2 text-sm focus:border-[#EAA824] focus:outline-none';
const button = 'rounded-lg bg-[#EAA824] px-3 py-2 text-sm font-semibold text-black hover:bg-[#ffba2e] disabled:opacity-40';

async function api(body: object) {
  const r = await fetch('/review/admin/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Hiba (${r.status})`);
  return data;
}

// XMLHttpRequest because fetch cannot report upload progress.
const put = (url: string, file: File, type: string, onProgress: (percent: number) => void) =>
  new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('content-type', type);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    x.onload = () => (x.status < 300 ? resolve() : reject(new Error(`A feltöltés sikertelen (${x.status}).`)));
    x.onerror = () => reject(new Error('A feltöltés sikertelen. Ellenőrizze a kapcsolatot és a tárhely CORS beállítását.'));
    x.send(file);
  });

function Card({ entry, locked, setLocked }: { entry: Entry; locked: boolean; setLocked: (v: boolean) => void }) {
  const [project, setProject] = useState(entry.project);
  const [form, setForm] = useState({
    client: entry.project?.client ?? '', title: entry.project?.title ?? '', description: entry.project?.description ?? '',
  });
  const [status, setStatus] = useState<{ text: string; error?: boolean; percent?: number }>({ text: '' });
  const id = entry.id;

  // One change at a time across the whole page.
  async function run(task: () => Promise<void>, done: string) {
    setLocked(true);
    try {
      await task();
      setStatus({ text: done });
    } catch (e) {
      setStatus({ text: (e as Error).message, error: true });
    } finally {
      setLocked(false);
    }
  }

  const save = () => run(async () => setProject((await api({ action: 'save', id, ...form })).project), 'Mentve.');

  const upload = (kind: Kind, files: File[]) =>
    run(async () => {
      for (const [i, file] of files.entries()) {
        const label = `Feltöltés: ${file.name}${files.length > 1 ? ` (${i + 1}/${files.length})` : ''}`;
        setStatus({ text: label, percent: 0 });
        const signed = await api({ action: 'sign', id, kind, filename: file.name });
        await put(signed.url, file, signed.contentType, (percent) => setStatus({ text: label, percent }));
        setProject((await api({ action: 'attach', id, kind, key: signed.key, name: file.name })).project);
      }
    }, 'Feltöltve.');

  const del = (key: string) => {
    if (!confirm(`Biztosan törli ezt a fájlt? ${fileName(key)}\nEz nem vonható vissza.`)) return;
    run(async () => setProject((await api({ action: 'delete', id, key })).project), 'Törölve.');
  };

  const picker = (kind: Kind, current: boolean) => (
    <label className={`${button} inline-block cursor-pointer ${locked || !project ? 'pointer-events-none opacity-40' : ''}`}>
      {kind === 'thumb' ? 'Képek hozzáadása' : current ? 'Csere' : 'Feltöltés'}
      <input
        type="file" className="sr-only" accept={ACCEPT[kind]} multiple={kind === 'thumb'} disabled={locked || !project}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (!files.length) return;
          if (current && kind !== 'thumb' && !confirm('A jelenlegi fájl törlődik és az új kerül a helyére. Folytatja?')) return;
          upload(kind, files);
        }}
      />
    </label>
  );
  const deleteButton = (key: string) => (
    <button type="button" disabled={locked} onClick={() => del(key)} className="text-sm text-[#D63031] hover:underline disabled:opacity-40">Törlés</button>
  );

  const song = project?.music.find((t) => !isBeat(t.file));
  const beat = project?.music.find((t) => isBeat(t.file));
  const heading = 'text-sm font-semibold uppercase tracking-widest text-[#EAA824]';

  return (
    <details className="mb-3 rounded-xl border border-[#3e3b36] bg-[#161616]">
      <summary className="cursor-pointer p-4 font-semibold">
        <span className="text-[#EAA824]">{id}</span> · {project ? `${project.client} — ${project.title}` : <span className="text-[#F4EFE6]/50">nincs feltöltve</span>}
      </summary>
      <div className="space-y-6 border-t border-[#3e3b36] p-4">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <label className="block text-sm">Ügyfél neve
            <input className={field} required value={form.client} onChange={(e) => setForm({ ...form, client: e.target.value })} />
          </label>
          <label className="block text-sm">Cím
            <input className={field} required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="block text-sm">Leírás
            <textarea className={field} rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <button className={button} disabled={locked}>Adatok mentése</button>
        </form>

        <div aria-live="polite">
          {status.text && <p className={`text-sm ${status.error ? 'text-[#D63031]' : ''}`}>{status.text}{status.percent !== undefined && ` – ${status.percent}%`}</p>}
          {status.percent !== undefined && <progress className="mt-1 w-full accent-[#EAA824]" max={100} value={status.percent} />}
        </div>

        {!project && <p className="text-sm text-[#F4EFE6]/60">Fájlok feltöltéséhez először mentse el az adatokat.</p>}

        <section className="space-y-2">
          <h2 className={heading}>Videó</h2>
          {project?.video && (
            <>
              <video src={media(project.video)} controls playsInline preload="none" className="aspect-video w-full rounded-xl bg-black" />
              <p className="flex justify-between gap-3 text-sm text-[#F4EFE6]/70"><span>{fileName(project.video)}</span>{deleteButton(project.video)}</p>
            </>
          )}
          {picker('video', Boolean(project?.video))}
        </section>

        {([['music', 'Dal', song], ['beat', 'Alap (beat)', beat]] as const).map(([kind, label, track]) => (
          <section key={kind} className="space-y-2">
            <h2 className={heading}>{label}</h2>
            {track && (
              <>
                <p className="flex justify-between gap-3 text-sm"><span>{track.title}</span>{deleteButton(track.file)}</p>
                <audio src={media(track.file)} controls preload="none" className="w-full" />
              </>
            )}
            {picker(kind, Boolean(track))}
          </section>
        ))}

        <section className="space-y-2">
          <h2 className={heading}>Borítókép opciók</h2>
          {project && project.thumbs.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {project.thumbs.map((t, i) => (
                <figure key={t}>
                  <img src={media(t)} alt={`${i + 1}. opció`} loading="lazy" className="aspect-video w-full rounded-xl object-cover" />
                  <figcaption className="mt-1 flex justify-between gap-3 text-sm text-[#F4EFE6]/70"><span>{i + 1}. {fileName(t)}</span>{deleteButton(t)}</figcaption>
                </figure>
              ))}
            </div>
          )}
          {picker('thumb', false)}
        </section>
      </div>
    </details>
  );
}

export default function AdminApp({ entries }: { entries: Entry[] }) {
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    if (!locked) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault(); // don't lose a running upload by accident
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [locked]);

  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 pt-6">
      <h1 className="mb-4 text-2xl font-bold">Admin – összes projekt</h1>
      {entries.map((entry) => <Card key={entry.id} entry={entry} locked={locked} setLocked={setLocked} />)}
    </main>
  );
}
