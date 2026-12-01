import type { APIRoute } from 'astro';
import { ADMIN_COOKIE, isAdminCookie } from '../../../lib/auth';
import { KINDS, TYPES, clearProject, exists, isBeat, labelTracks, readProject, remove, uploadUrl, writeProject, type Kind } from '../../../lib/admin';
import { ADMIN_ID, projectIds, type Project } from '../../../projects';

export const prerender = false;

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const fail = (error: string, status = 400) => reply({ error }, status);

// shortcut: read-modify-write on project.json without locking; fine for one admin whose page sends changes one at a time.
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdminCookie(cookies.get(ADMIN_COOKIE)?.value)) return fail('A munkamenet lejárt. Jelentkezzen be újra.', 401);
  // JSON only: another site cannot send it with our cookie (the cookie is also SameSite=Strict).
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fail('Hibás kérés.');
  const body = await request.json().catch(() => null);
  const { action, id } = body ?? {};
  if (typeof id !== 'string' || id === ADMIN_ID || !projectIds.includes(id)) return fail('Ismeretlen projekt.');
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

  try {
    // Before reading project.json, so a damaged project can still be cleared.
    if (action === 'clear') {
      if (body.confirm !== id) return fail('A törlés nincs megerősítve.');
      await clearProject(id);
      return reply({ project: null });
    }

    const project = await readProject(id);

    if (action === 'save') {
      const client = text(body.client), title = text(body.title);
      if (!client || !title) return fail('Az ügyfél neve és a cím kötelező.');
      const next: Project = { video: null, music: [], thumbs: [], ...project, id, client, title, description: text(body.description) };
      await writeProject(next);
      return reply({ project: next });
    }

    if (!project) return fail('Először mentse el az ügyfél nevét és a címet.');
    const kind = body.kind as Kind;
    const keyPattern = Object.hasOwn(KINDS, kind) ? new RegExp(`^${id}/${kind}-[a-z0-9]+\\.(${KINDS[kind].join('|')})$`) : null;

    if (action === 'sign') {
      const ext = text(body.filename).split('.').pop()!.toLowerCase();
      if (!keyPattern || !(KINDS[kind] as readonly string[]).includes(ext)) return fail('Nem támogatott fájltípus.');
      // A new name every time: the old file stays online until the new one is fully uploaded.
      const key = `${id}/${kind}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${ext}`;
      return reply({ key, url: await uploadUrl(key), contentType: TYPES[ext] });
    }

    if (action === 'attach') {
      const key = text(body.key);
      if (!keyPattern?.test(key) || !(await exists(key))) return fail('A feltöltés nem sikerült.');
      const next = { ...project };
      let old: string[] = [];
      if (kind === 'video') {
        if (project.video) old = [project.video];
        next.video = key;
      } else if (kind === 'thumb') {
        next.thumbs = [...project.thumbs, key];
      } else {
        const same = (f: string) => isBeat(f) === (kind === 'beat');
        old = project.music.filter((t) => same(t.file)).map((t) => t.file);
        const title = text(body.name).replace(/\.[^.]+$/, '') || kind;
        next.music = labelTracks([...project.music.filter((t) => !same(t.file)), { title, file: key }]);
      }
      await writeProject(next);
      for (const k of old) if (k !== key) await remove(k);
      return reply({ project: next });
    }

    if (action === 'delete') {
      const key = text(body.key);
      const listed = [project.video, ...project.music.map((t) => t.file), ...project.thumbs];
      if (!listed.includes(key) || !key.startsWith(`${id}/`)) return fail('A fájl nem található.');
      const next: Project = {
        ...project,
        video: project.video === key ? null : project.video,
        music: labelTracks(project.music.filter((t) => t.file !== key)),
        thumbs: project.thumbs.filter((t) => t !== key),
      };
      await writeProject(next);
      await remove(key);
      return reply({ project: next });
    }

    return fail('Ismeretlen művelet.');
  } catch (e) {
    console.error(e);
    return fail('Hiba történt a tárhely elérésekor. Próbálja újra.', 502);
  }
};
