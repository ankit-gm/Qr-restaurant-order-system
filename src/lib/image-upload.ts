export const MAX_MENU_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_MENU_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedMenuImageType = (typeof ALLOWED_MENU_IMAGE_TYPES)[number];

const EXT_BY_MIME: Record<AllowedMenuImageType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/**
 * Inspects file magic bytes so renamed non-image files (e.g. HTML/SVG/EXE)
 * cannot bypass the MIME type check.
 */
export function detectImageMimeFromBytes(
  bytes: Uint8Array
): AllowedMenuImageType | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

export function validateMenuImageFile(
  declaredMime: string,
  sizeBytes: number,
  bytes: Uint8Array
):
  | { ok: true; mimeType: AllowedMenuImageType; extension: string }
  | { ok: false; error: string } {
  if (sizeBytes <= 0) {
    return { ok: false, error: 'Image file is empty.' };
  }
  if (sizeBytes > MAX_MENU_IMAGE_BYTES) {
    return { ok: false, error: 'Image must be 5 MB or smaller.' };
  }
  if (
    !ALLOWED_MENU_IMAGE_TYPES.includes(declaredMime as AllowedMenuImageType)
  ) {
    return {
      ok: false,
      error: 'Only JPEG, PNG, and WebP images are allowed.',
    };
  }

  const detected = detectImageMimeFromBytes(bytes);
  if (!detected || detected !== declaredMime) {
    return {
      ok: false,
      error: 'File content does not match a valid JPEG, PNG, or WebP image.',
    };
  }

  return {
    ok: true,
    mimeType: detected,
    extension: EXT_BY_MIME[detected],
  };
}
