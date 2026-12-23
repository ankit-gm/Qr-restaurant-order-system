import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MAX_MENU_IMAGE_BYTES,
  validateMenuImageFile,
} from '@/lib/image-upload';

function makeBytes(prefix: number[], length = 32): Uint8Array {
  const arr = new Uint8Array(length);
  prefix.forEach((b, i) => {
    arr[i] = b;
  });
  return arr;
}

function collectFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

describe('Phase 4 menu image upload validation', () => {
  it('accepts valid JPEG, PNG, and WebP magic bytes within 5 MB', () => {
    const jpeg = makeBytes([0xff, 0xd8, 0xff, 0xe0]);
    const png = makeBytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const webp = makeBytes([
      0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);

    expect(validateMenuImageFile('image/jpeg', jpeg.length, jpeg)).toEqual({
      ok: true,
      mimeType: 'image/jpeg',
      extension: 'jpg',
    });
    expect(validateMenuImageFile('image/png', png.length, png)).toEqual({
      ok: true,
      mimeType: 'image/png',
      extension: 'png',
    });
    expect(validateMenuImageFile('image/webp', webp.length, webp)).toEqual({
      ok: true,
      mimeType: 'image/webp',
      extension: 'webp',
    });
  });

  it('rejects spoofed MIME types, SVG/HTML files, empty files, and >5 MB uploads', () => {
    const fakeJpeg = new TextEncoder().encode('<svg onload=alert(1)></svg>');
    expect(validateMenuImageFile('image/jpeg', fakeJpeg.length, fakeJpeg).ok).toBe(false);

    const png = makeBytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(validateMenuImageFile('image/svg+xml', png.length, png).ok).toBe(false);
    expect(validateMenuImageFile('image/jpeg', png.length, png).ok).toBe(false);
    expect(validateMenuImageFile('image/png', 0, new Uint8Array()).ok).toBe(false);
    expect(
      validateMenuImageFile('image/png', MAX_MENU_IMAGE_BYTES + 1, png).ok
    ).toBe(false);
  });
});

describe('Phase 4 admin security invariants', () => {
  it('every /api/admin route enforces requireStaffApi([admin])', () => {
    const adminApiDir = path.resolve(__dirname, '../src/app/api/admin');
    const routeFiles = collectFiles(adminApiDir).filter((f) => f.endsWith('route.ts'));
    expect(routeFiles.length).toBeGreaterThanOrEqual(9);

    for (const file of routeFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `${file} must check admin role`).toContain(
        "requireStaffApi(['admin'])"
      );
      expect(content, `${file} must scope queries to staff.restaurantId`).toContain(
        'auth.staff.restaurantId'
      );
    }
  });

  it('never references service role key inside client components', () => {
    const componentsDir = path.resolve(__dirname, '../src/components');
    const files = collectFiles(componentsDir);
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
      expect(content).not.toContain('createSupabaseAdminClient');
    }
  });

  it('protects last active admin in DB trigger and confirms QR rotation in UI', () => {
    const triggerSql = fs.readFileSync(
      path.resolve(
        __dirname,
        '../supabase/migrations/202612230004_protect_last_admin.sql'
      ),
      'utf8'
    );
    expect(triggerSql).toMatch(/set search_path = public, pg_temp/i);
    expect(triggerSql).toContain('from public, anon, authenticated;');
    expect(triggerSql).toContain('pg_advisory_xact_lock');
    expect(triggerSql).toContain('LAST_ADMIN_PROTECTED');

    const adminUi = fs.readFileSync(
      path.resolve(__dirname, '../src/components/admin/AdminDashboard.tsx'),
      'utf8'
    );
    expect(adminUi).toContain('Regenerate QR code for Table');
    expect(adminUi).toContain('Deactivate ${deactivateTarget?.name');
    expect(adminUi).toContain('Last active admin');
  });

  it('immediately checks is_active on every auth lookup and SQL helper', () => {
    const authTs = fs.readFileSync(
      path.resolve(__dirname, '../src/lib/auth.ts'),
      'utf8'
    );
    const securitySql = fs.readFileSync(
      path.resolve(
        __dirname,
        '../supabase/migrations/202612230002_security_and_rpcs.sql'
      ),
      'utf8'
    );
    expect(authTs).toContain(".eq('is_active', true)");
    expect(securitySql).toContain('and s.is_active = true');
    expect(securitySql).toContain('and is_active = true');
  });
});
