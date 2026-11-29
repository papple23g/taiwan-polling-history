import { randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';

export async function writeDataFile(path, data, encoding = 'utf8') {
  if (typeof data === 'string' && ['utf8', 'utf-8'].includes(encoding?.toLowerCase())) {
    try {
      const original = await readFile(path);
      const text = original.toString('utf8');
      // Preserve existing text bytes when only CRLF/LF differs; never normalize binary or invalid UTF-8.
      if (Buffer.from(text, 'utf8').equals(original)) {
        if (text.replace(/\r\n/g, '\n') === data.replace(/\r\n/g, '\n')) return;
        // Keep a uniform existing CRLF convention through successive content updates.
        if (text.includes('\r\n') && !/[\r\n]/.test(text.replace(/\r\n/g, ''))) data = data.replace(/\r?\n/g, '\r\n');
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  // Replacing a complete sibling file avoids truncation failures in Windows cloud folders.
  const temporaryPath = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, data, { encoding, flag: 'wx' });
    for (let attempt = 0; ; attempt += 1) {
      try {
        await rename(temporaryPath, path);
        break;
      } catch (error) {
        if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 5) throw error;
        await setTimeout(100 * 2 ** attempt);
      }
    }
  } catch (error) {
    await unlink(temporaryPath).catch(() => {});
    throw error;
  }
}
