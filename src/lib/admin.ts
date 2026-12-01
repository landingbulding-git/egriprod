// Server-only: everything that writes to R2. Uses the write token, which only the admin API touches.
import { AwsClient } from 'aws4fetch';
import { env } from './auth';
import type { Project } from '../projects';

export const KINDS = {
  video: ['mp4', 'mov', 'm4v', 'webm'],
  music: ['mp3', 'wav', 'm4a'],
  beat: ['mp3', 'wav', 'm4a'],
  thumb: ['jpg', 'jpeg', 'png', 'webp'],
} as const;
export type Kind = keyof typeof KINDS;

export const TYPES: Record<string, string> = {
  mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4', webm: 'video/webm',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
};

let client: AwsClient;
const r2 = () =>
  (client ??= new AwsClient({
    accessKeyId: env('R2_WRITE_ACCESS_KEY_ID')!,
    secretAccessKey: env('R2_WRITE_SECRET_ACCESS_KEY')!,
    service: 's3',
    region: 'auto',
  }));
const url = (key: string) => `https://${env('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com/${env('R2_BUCKET')}/${key}`;

/** Upload link the admin's browser PUTs the file to directly, valid for one hour. */
export async function uploadUrl(key: string) {
  const signed = await r2().sign(`${url(key)}?X-Amz-Expires=3600`, { method: 'PUT', aws: { signQuery: true } });
  return signed.url;
}

export const exists = async (key: string) => (await r2().fetch(url(key), { method: 'HEAD' })).ok;

export async function readProject(id: string): Promise<Project | undefined> {
  const r = await r2().fetch(url(`${id}/project.json`));
  if (r.status === 404) return;
  // Any other failure must not look like "empty project", or a save would overwrite real data.
  if (!r.ok) throw new Error(`R2 read failed: ${r.status}`);
  return (await r.json()) as Project;
}

export async function writeProject(p: Project) {
  const r = await r2().fetch(url(`${p.id}/project.json`), {
    method: 'PUT', body: JSON.stringify(p, null, 2), headers: { 'content-type': 'application/json' },
  });
  if (!r.ok) throw new Error(`R2 write failed: ${r.status}`);
}

export async function remove(key: string) {
  const r = await r2().fetch(url(key), { method: 'DELETE' });
  if (!r.ok) console.error(`R2 delete failed for ${key}: ${r.status}`); // project.json no longer lists it; only wastes space
}

/** Empties a project folder. project.json goes first, so the client never sees a half-deleted project. */
export async function clearProject(id: string) {
  const del = async (key: string) => {
    const r = await r2().fetch(url(key), { method: 'DELETE' });
    if (!r.ok) throw new Error(`R2 delete failed for ${key}: ${r.status}`);
  };
  await del(`${id}/project.json`);
  // Everything under the folder, including leftovers project.json no longer lists. R2 returns at most 1000 per call.
  for (let page = 0; page < 20; page++) {
    const r = await r2().fetch(`${url('')}?list-type=2&prefix=${id}/`);
    if (!r.ok) throw new Error(`R2 list failed: ${r.status}`);
    const keys = [...(await r.text()).matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
    if (!keys.length) return;
    for (const k of keys) await del(k.split('/').map(encodeURIComponent).join('/'));
  }
  throw new Error(`R2 folder ${id}/ still has files`);
}

export const isBeat = (key: string) => key.split('/')[1]?.startsWith('beat') ?? false;

/** Song first, beat second; "Dal – " / "Alap – " labels only while there is a beat (same rule as the upload script). */
export function labelTracks(tracks: Project['music']): Project['music'] {
  const hasBeat = tracks.some((t) => isBeat(t.file));
  return [...tracks]
    .sort((a, b) => Number(isBeat(a.file)) - Number(isBeat(b.file)))
    .map((t) => {
      const name = t.title.replace(/^(Dal|Alap) – /, '');
      return { file: t.file, title: hasBeat ? `${isBeat(t.file) ? 'Alap' : 'Dal'} – ${name}` : name };
    });
}
