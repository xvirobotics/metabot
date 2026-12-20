import * as fs from 'node:fs';
import { execFile } from 'node:child_process';

const FFMPEG = process.env.METABOT_FFMPEG_BIN || 'ffmpeg';
const faststartInflight = new Map<string, Promise<string | null>>();
/** Cache of filePaths already verified to have moov-before-mdat (avoids repeated header reads). */
const verifiedFaststart = new Set<string>();
const MAX_VERIFIED_SET = 20_000;

/**
 * Inspect top-level ISO BMFF / MP4 box headers in <1ms to check if `moov`
 * appears before `mdat`. If so, the file is ALREADY web-optimized (faststart)
 * and needs neither ffmpeg re-muxing nor a duplicate `.faststart.mp4` on disk.
 */
export async function isMp4AlreadyFaststart(filePath: string): Promise<boolean> {
  if (verifiedFaststart.has(filePath)) return true;
  let fh: fs.promises.FileHandle | null = null;
  try {
    fh = await fs.promises.open(filePath, 'r');
    const stat = await fh.stat();
    const fileSize = stat.size;
    if (fileSize < 16) return false;
    const header = Buffer.allocUnsafe(16);
    let offset = 0;
    let boxes = 0;
    while (offset + 8 <= fileSize && boxes < 64) {
      const { bytesRead } = await fh.read(header, 0, Math.min(16, fileSize - offset), offset);
      if (bytesRead < 8) break;
      let size = header.readUInt32BE(0);
      const type = header.toString('ascii', 4, 8);
      if (type === 'moov') {
        if (verifiedFaststart.size >= MAX_VERIFIED_SET) verifiedFaststart.clear();
        verifiedFaststart.add(filePath);
        return true;
      }
      if (type === 'mdat') return false;
      if (size === 1) {
        if (bytesRead < 16) break;
        const bigSize = header.readBigUInt64BE(8);
        if (bigSize < 16n || bigSize > BigInt(fileSize - offset)) break;
        size = Number(bigSize);
      } else if (size === 0) {
        break;
      } else if (size < 8) {
        break;
      }
      offset += size;
      boxes += 1;
    }
    return false;
  } catch {
    return false;
  } finally {
    await fh?.close().catch(() => {});
  }
}

/**
 * Produce a faststart (moov-at-front) copy of an MP4 file as `<filePath>.faststart.mp4`.
 * - Checks in <1ms if the file is ALREADY faststart (returns original path, 0 disk cost).
 * - Deduplicates concurrent requests via `faststartInflight`.
 * - Uses `-c copy -movflags +faststart` (lossless re-mux, no re-encode).
 */
export function ensureMp4Faststart(filePath: string): Promise<string | null> {
  const cached = `${filePath}.faststart.mp4`;
  const existing = faststartInflight.get(filePath);
  if (existing) return existing;
  const p = (async () => {
    try {
      try {
        const st = await fs.promises.stat(cached);
        if (st.isFile() && st.size > 0) return cached;
      } catch {
        /* not yet cached */
      }
      if (await isMp4AlreadyFaststart(filePath)) {
        return filePath;
      }
      const tmp = `${cached}.tmp.${process.pid}.mp4`;
      await new Promise<void>((resolve, reject) => {
        execFile(
          FFMPEG,
          ['-y', '-hide_banner', '-loglevel', 'error', '-i', filePath, '-c', 'copy', '-movflags', '+faststart', tmp],
          (err) => (err ? reject(err) : resolve()),
        );
      });
      await fs.promises.rename(tmp, cached);
      return cached;
    } catch {
      return null;
    }
  })();
  faststartInflight.set(filePath, p);
  p.finally(() => faststartInflight.delete(filePath));
  return p;
}

/**
 * Resolve the best path to serve for an MP4 right now without stalling large
 * first-time video requests:
 * - If `.faststart.mp4` already exists on disk → return it immediately.
 * - If the file already has `moov` before `mdat` → return original immediately.
 * - If small (<= 16 MB) → wait up to 1.2s for faststart so seeking is 1 RTT.
 * - If large (> 16 MB) → kick off background faststart and stream original NOW
 *   so the browser never waits 5–10s for byte 0!
 */
export async function resolveMp4ForServing(
  filePath: string,
  byteSize: number,
): Promise<{ path: string; size: number }> {
  const cached = `${filePath}.faststart.mp4`;
  try {
    const st = await fs.promises.stat(cached);
    if (st.isFile() && st.size > 0) return { path: cached, size: st.size };
  } catch {
    /* not yet cached */
  }
  if (await isMp4AlreadyFaststart(filePath)) {
    return { path: filePath, size: byteSize };
  }

  const job = ensureMp4Faststart(filePath);
  const LARGE_MP4_THRESHOLD = 16 * 1024 * 1024;
  if (byteSize > LARGE_MP4_THRESHOLD) {
    // Background warm-up; stream original immediately without stalling byte 0.
    void job;
    return { path: filePath, size: byteSize };
  }

  const raced = await Promise.race<string | null>([
    job,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 1_200)),
  ]);
  if (raced && raced !== filePath) {
    try {
      const st = await fs.promises.stat(raced);
      if (st.isFile() && st.size > 0) return { path: raced, size: st.size };
    } catch {
      /* fall back */
    }
  }
  return { path: filePath, size: byteSize };
}
