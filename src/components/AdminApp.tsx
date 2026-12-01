import { useEffect, useState } from 'react';
import { Copy, Film, Image, Music, Plus, Trash2, Upload, Drum } from 'lucide-react';
import type { Project } from '../projects';

type Entry = { id: string; password?: string; project?: Project };
type Kind = 'video' | 'music' | 'beat' | 'thumb';

const media = (key: string) => `/review/media/${key}`;
const fileName = (key: string) => key.split('/').pop();
const isBeat = (key: string) => key.split('/')[1]?.startsWith('beat') ?? false;
const ACCEPT: Record<Kind, string> = {
  video: '.mp4,.mov,.m4v,.webm', music: '.mp3,.wav,.m4a', beat: '.mp3,.wav,.m4a', thumb: '.jpg,.jpeg,.png,.webp',
};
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

type Status = { text: string; error?: boolean; percent?: number };
type Run = (task: () => Promise<void>, done: string) => void;

const quiet = 'rounded-md px-2 py-1 text-sm text-[#F4EFE6]/50 hover:bg-white/5 hover:text-[#F4EFE6]';
const bare = 'w-full rounded-md bg-transparent px-2 py-1 placeholder:text-[#F4EFE6]/25 hover:bg-white/5 focus:bg-white/5 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#EAA824]';

function Editor({ id, password, project, setProject, locked, run, setStatus }: {
  id: string; password?: string; project?: Project; setProject: (p?: Project) => void; locked: boolean; run: Run; setStatus: (s: Status) => void;
}) {
  const [form, setForm] = useState({
    client: project?.client ?? '', title: project?.title ?? '', description: project?.description ?? '',
  });
  const dirty = !project || (['client', 'title', 'description'] as const).some((k) => form[k].trim() !== project[k]);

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

  const copy = () =>
    navigator.clipboard.writeText(password ?? '').then(
      () => setStatus({ text: 'Jelszó másolva.' }),
      () => setStatus({ text: 'A másolás nem sikerült. Jelölje ki a jelszót.', error: true }),
    );

  const clear = () => {
    const typed = prompt(`${id}${project ? ` (${project.client})` : ''}: MINDEN adat és fájl véglegesen törlődik.\nA megerősítéshez írja be: ${id}`);
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== id) return setStatus({ text: 'Nem törlődött semmi: a beírt azonosító nem egyezik.', error: true });
    run(async () => {
      await api({ action: 'clear', id, confirm: id });
      setProject(undefined);
      setForm({ client: '', title: '', description: '' });
    }, 'A projekt kiürítve.');
  };

  // A file chooser styled either as a small "replace" link or as a full-width "add" row.
  const picker = (kind: Kind, label: string, replace = false) => (
    <label className={`${replace ? quiet : 'flex items-center gap-2 rounded-lg border border-dashed border-[#3e3b36] px-3 py-3 text-sm text-[#F4EFE6]/50 hover:border-[#EAA824] hover:text-[#F4EFE6]'} cursor-pointer focus-within:ring-1 focus-within:ring-[#EAA824] ${locked || !project ? 'pointer-events-none opacity-40' : ''}`}>
      {replace ? <Upload size={14} className="mr-1 inline" /> : <Plus size={16} />}
      {label}
      <input
        type="file" className="sr-only" accept={ACCEPT[kind]} multiple={kind === 'thumb'} disabled={locked || !project}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (!files.length) return;
          if (replace && !confirm('A jelenlegi fájl törlődik és az új kerül a helyére. Folytatja?')) return;
          upload(kind, files);
        }}
      />
    </label>
  );
  const deleteButton = (key: string) => (
    <button type="button" disabled={locked} onClick={() => del(key)} aria-label={`${fileName(key)} törlése`} title="Törlés" className={`${quiet} hover:!text-[#D63031] disabled:opacity-40`}>
      <Trash2 size={16} />
    </button>
  );

  // One block per media type: heading, then either the file with its actions or an "add" row.
  const block = (Icon: typeof Film, heading: string, kind: Kind, key: string | undefined, name: string | undefined, preview: React.ReactNode) => (
    <section>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Icon size={16} className="text-[#EAA824]" />{heading}</h3>
      {key ? (
        <div className="rounded-lg border border-[#3e3b36] bg-[#161616] p-3">
          <div className="mb-2 flex items-center gap-1">
            <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
            {picker(kind, 'Csere', true)}
            {deleteButton(key)}
          </div>
          {preview}
        </div>
      ) : picker(kind, `${heading} feltöltése`)}
    </section>
  );

  const song = project?.music.find((t) => !isBeat(t.file));
  const beat = project?.music.find((t) => isBeat(t.file));
  const audio = (key?: string) => key && <audio src={media(key)} controls preload="none" className="h-10 w-full" />;

  return (
    <div className="space-y-8">
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <p className="mb-1 px-2 text-xs text-[#F4EFE6]/40">{id}</p>
        <input aria-label="Cím" placeholder="Névtelen projekt" required className={`${bare} text-3xl font-bold`} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <div className="mt-3 border-b border-[#3e3b36] pb-4">
          <div className="mb-1 grid grid-cols-[6rem_1fr] items-center gap-2 text-sm">
            <span className="px-2 py-1 text-[#F4EFE6]/50">Jelszó</span>
            <div className="flex items-center gap-1 px-2">
              {password ? (
                <>
                  <code className="min-w-0 select-all break-all">{password}</code>
                  <button type="button" onClick={copy} aria-label="Jelszó másolása" title="Másolás" className={quiet}><Copy size={14} /></button>
                </>
              ) : <span className="py-1 text-[#F4EFE6]/25">Nincs beállítva</span>}
            </div>
          </div>
          <label className="grid grid-cols-[6rem_1fr] items-start gap-2 text-sm">
            <span className="px-2 py-1 text-[#F4EFE6]/50">Ügyfél</span>
            <input required placeholder="Üres" className={bare} value={form.client} onChange={(e) => setForm({ ...form, client: e.target.value })} />
          </label>
          <label className="mt-1 grid grid-cols-[6rem_1fr] items-start gap-2 text-sm">
            <span className="px-2 py-1 text-[#F4EFE6]/50">Leírás</span>
            <textarea rows={3} placeholder="Üres" className={`${bare} resize-y [field-sizing:content]`} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <div className="mt-3 flex h-9 items-center gap-3 px-2">
            {dirty ? (
              <>
                <button disabled={locked} className="rounded-md bg-[#EAA824] px-3 py-1.5 text-sm font-semibold text-black hover:bg-[#ffba2e] disabled:opacity-40">Mentés</button>
                <span className="text-xs text-[#F4EFE6]/50">{project ? 'Nem mentett módosítások' : 'A fájlfeltöltéshez először mentsen'}</span>
              </>
            ) : <span className="text-xs text-[#F4EFE6]/40">Minden mentve</span>}
          </div>
        </div>
      </form>

      {block(Film, 'Videó', 'video', project?.video ?? undefined, project?.video ? fileName(project.video) : undefined,
        project?.video && <video src={media(project.video)} controls playsInline preload="none" className="aspect-video w-full rounded-md bg-black" />)}
      {block(Music, 'Dal', 'music', song?.file, song?.title, audio(song?.file))}
      {block(Drum, 'Alap (beat)', 'beat', beat?.file, beat?.title, audio(beat?.file))}

      <section>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Image size={16} className="text-[#EAA824]" />Borítókép opciók</h3>
        {project && project.thumbs.length > 0 && (
          <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-3">
            {project.thumbs.map((t, i) => (
              <figure key={t} className="overflow-hidden rounded-lg border border-[#3e3b36] bg-[#161616]">
                <img src={media(t)} alt={`${i + 1}. opció`} loading="lazy" className="aspect-video w-full object-cover" />
                <figcaption className="flex items-center justify-between py-1 pl-3 pr-1 text-sm">{i + 1}. opció{deleteButton(t)}</figcaption>
              </figure>
            ))}
          </div>
        )}
        {picker('thumb', 'Képek hozzáadása')}
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 border-t border-[#3e3b36] pt-4">
        <p className="text-xs text-[#F4EFE6]/40">Törli a projekt összes adatát és fájlját. Nem vonható vissza.</p>
        <button type="button" disabled={locked} onClick={clear} className="flex items-center gap-2 rounded-md border border-[#D63031]/60 px-3 py-1.5 text-sm text-[#D63031] hover:bg-[#D63031]/10 disabled:opacity-40">
          <Trash2 size={14} />Projekt kiürítése
        </button>
      </section>
    </div>
  );
}

export default function AdminApp({ entries }: { entries: Entry[] }) {
  const [projects, setProjects] = useState(() => Object.fromEntries(entries.map((e) => [e.id, e.project])));
  const [selected, setSelected] = useState(entries.find((e) => e.project)?.id ?? entries[0].id);
  const [locked, setLocked] = useState(false);
  const [status, setStatus] = useState<Status>({ text: '' });

  useEffect(() => {
    if (!locked) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault(); // don't lose a running upload by accident
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [locked]);

  // Success messages fade away; errors stay until dismissed.
  useEffect(() => {
    if (locked || status.error || !status.text) return;
    const t = setTimeout(() => setStatus({ text: '' }), 3000);
    return () => clearTimeout(t);
  }, [status, locked]);

  // One change at a time across the whole page.
  const run: Run = async (task, done) => {
    setLocked(true);
    try {
      await task();
      setStatus({ text: done });
    } catch (e) {
      setStatus({ text: (e as Error).message, error: true });
    } finally {
      setLocked(false);
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 pb-24 pt-6 md:grid md:grid-cols-[15rem_1fr] md:gap-8">
      <nav aria-label="Projektek" className="mb-6 md:sticky md:top-4 md:mb-0 md:self-start">
        <h1 className="mb-2 px-2 text-xs font-semibold uppercase tracking-widest text-[#F4EFE6]/40">Projektek</h1>
        <ul className="flex gap-1 overflow-x-auto md:block md:space-y-0.5">
          {entries.map(({ id }) => {
            const p = projects[id];
            return (
              <li key={id} className="shrink-0">
                <button type="button" onClick={() => setSelected(id)} aria-current={id === selected}
                  className={`flex w-44 items-center gap-2 rounded-md px-2 py-1.5 text-left md:w-full ${id === selected ? 'bg-white/10' : 'hover:bg-white/5'}`}>
                  <span className={`h-2 w-2 shrink-0 rounded-full ${p ? 'bg-[#EAA824]' : 'border border-[#F4EFE6]/30'}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm ${p ? '' : 'text-[#F4EFE6]/40'}`}>{p?.client ?? 'Üres hely'}</span>
                    <span className="block truncate text-xs text-[#F4EFE6]/40">{id}{p && ` · ${p.title}`}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* All editors stay mounted so unsaved text survives switching projects. */}
      <div className="min-w-0">
        {entries.map(({ id, password }) => (
          <div key={id} hidden={id !== selected}>
            <Editor id={id} password={password} project={projects[id]} setProject={(p) => setProjects((all) => ({ ...all, [id]: p }))} locked={locked} run={run} setStatus={setStatus} />
          </div>
        ))}
      </div>

      <div aria-live="polite" className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-sm empty:hidden">
        {status.text && (
          <div className={`rounded-lg border bg-[#222] p-3 text-sm shadow-xl ${status.error ? 'border-[#D63031]' : 'border-[#3e3b36]'}`}>
            <div className="flex items-start gap-2">
              <p className="min-w-0 flex-1 break-words">{status.text}{status.percent !== undefined && ` – ${status.percent}%`}</p>
              {status.error && <button type="button" aria-label="Bezárás" onClick={() => setStatus({ text: '' })}>✕</button>}
            </div>
            {status.percent !== undefined && <progress className="mt-2 block w-full accent-[#EAA824]" max={100} value={status.percent} />}
          </div>
        )}
      </div>
    </main>
  );
}
