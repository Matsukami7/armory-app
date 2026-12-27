import { tmpdir } from 'os';
import { dirname, join, relative, resolve, sep } from 'path';
import { createReadStream, readFileSync, writeFileSync, existsSync } from 'fs';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'fs/promises';
import { S3Client, PutObjectCommand, paginateListObjectsV2 } from '@aws-sdk/client-s3';
import { backupDatabase } from '../db';
import { getUploadsDir } from './uploads';

export type BackupDestination =
  | { type: 'local'; path: string }
  | { type: 's3'; endpoint?: string; region: string; bucket: string; prefix: string; accessKeyId: string; secretAccessKey: string };

export interface BackupConfig {
  destinations: BackupDestination[];
}

function configPath(): string {
  const dbPath = process.env.DB_PATH ?? resolve(process.cwd(), 'data/armory.db');
  return resolve(dbPath, '..', 'backup-config.json');
}

export function loadConfig(): BackupConfig {
  const p = configPath();
  if (!existsSync(p)) return { destinations: [] };
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return { destinations: [] }; }
}

export function saveConfig(cfg: BackupConfig): void {
  writeFileSync(configPath(), JSON.stringify(cfg, null, 2));
}

type BackupResult = { dest: string; ok: boolean; error?: string };

export async function snapshotDatabase(): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'armory-backup-'));
  try {
    const file = join(dir, 'armory.db');
    await backupDatabase(file);
    return await readFile(file);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

type UploadFile = { path: string; key: string; size: number };

async function listUploads(): Promise<UploadFile[]> {
  const root = getUploadsDir();
  if (!existsSync(root)) return [];
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return Promise.all(entries.filter(e => e.isFile()).map(async e => {
    const path = join(e.parentPath, e.name);
    return { path, key: relative(root, path).split(sep).join('/'), size: (await stat(path)).size };
  }));
}

// Uploads never change once written, so each backup only sends files the destination is
// missing (or holds at a different size, e.g. after an interrupted copy). Nothing is ever
// deleted from a destination.
async function copyUploadsLocal(destRoot: string): Promise<void> {
  if (resolve(destRoot).startsWith(getUploadsDir() + sep)) throw new Error('Backup path is inside the uploads directory');
  for (const file of await listUploads()) {
    const target = join(destRoot, file.key);
    const existing = await stat(target).catch(() => null);
    if (existing?.size === file.size) continue;
    await mkdir(dirname(target), { recursive: true });
    await copyFile(file.path, target);
  }
}

async function copyUploadsS3(client: S3Client, bucket: string, prefix: string): Promise<void> {
  const existing = new Map<string, number>();
  for await (const page of paginateListObjectsV2({ client }, { Bucket: bucket, Prefix: prefix })) {
    for (const obj of page.Contents ?? []) existing.set(obj.Key!, obj.Size ?? -1);
  }
  for (const file of await listUploads()) {
    const key = prefix + file.key;
    if (existing.get(key) === file.size) continue;
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: createReadStream(file.path), ContentLength: file.size }));
  }
}

async function attempt(dest: string, run: () => Promise<unknown>): Promise<BackupResult> {
  try {
    await run();
    return { dest, ok: true };
  } catch (e: any) {
    return { dest, ok: false, error: e.message };
  }
}

export async function runBackup(): Promise<{ ok: boolean; results: BackupResult[] }> {
  const cfg = loadConfig();
  if (cfg.destinations.length === 0) return { ok: false, results: [{ dest: 'none', ok: false, error: 'No destinations configured' }] };

  let snapshot: Buffer;
  try {
    snapshot = await snapshotDatabase();
  } catch (e: any) {
    return { ok: false, results: [{ dest: 'database snapshot', ok: false, error: e.message }] };
  }

  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `armory-backup-${ts}.db`;
  const results: BackupResult[] = [];

  // Database and uploads are reported separately so a failure in one doesn't hide the other.
  for (const dest of cfg.destinations) {
    if (dest.type === 'local') {
      results.push(await attempt(`local:${dest.path}`, async () => {
        await mkdir(dest.path, { recursive: true });
        await writeFile(resolve(dest.path, filename), snapshot);
      }));
      results.push(await attempt(`local:${dest.path}/uploads`, () => copyUploadsLocal(join(dest.path, 'uploads'))));
    } else if (dest.type === 's3') {
      const client = new S3Client({
        region: dest.region,
        ...(dest.endpoint ? { endpoint: dest.endpoint, forcePathStyle: true } : {}),
        credentials: { accessKeyId: dest.accessKeyId, secretAccessKey: dest.secretAccessKey },
        // Optional checksums on streamed bodies are not supported by every S3-compatible provider.
        requestChecksumCalculation: 'WHEN_REQUIRED',
      });
      const prefix = dest.prefix ? `${dest.prefix.replace(/\/$/, '')}/` : '';
      results.push(await attempt(`s3:${dest.bucket}/${prefix}${filename}`, () =>
        client.send(new PutObjectCommand({ Bucket: dest.bucket, Key: prefix + filename, Body: snapshot, ContentType: 'application/octet-stream' }))));
      results.push(await attempt(`s3:${dest.bucket}/${prefix}uploads`, () => copyUploadsS3(client, dest.bucket, `${prefix}uploads/`)));
    }
  }

  return { ok: results.every(r => r.ok), results };
}
