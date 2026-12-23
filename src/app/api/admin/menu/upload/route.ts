import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireStaffApi } from '@/lib/auth';
import {
  MAX_MENU_IMAGE_BYTES,
  validateMenuImageFile,
} from '@/lib/image-upload';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function POST(request: Request) {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Invalid upload form.' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Choose an image file to upload.' }, { status: 400 });
  }

  // Reject oversized uploads before buffering the full payload where possible.
  if (file.size > MAX_MENU_IMAGE_BYTES) {
    return NextResponse.json(
      { error: 'Image must be 5 MB or smaller.' },
      { status: 413 }
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  const check = validateMenuImageFile(file.type, bytes.byteLength, bytes);
  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: 400 });
  }

  const objectPath = `${auth.staff.restaurantId}/${crypto.randomUUID()}.${check.extension}`;
  const supabase = await createSupabaseServerClient();

  const { error: uploadError } = await supabase.storage
    .from('menu-images')
    .upload(objectPath, bytes, {
      contentType: check.mimeType,
      upsert: false,
      cacheControl: '31536000',
    });

  if (uploadError) {
    return NextResponse.json(
      { error: 'Could not upload image to storage.' },
      { status: 500 }
    );
  }

  const { data: urlData } = supabase.storage
    .from('menu-images')
    .getPublicUrl(objectPath);

  return NextResponse.json({ ok: true, imageUrl: urlData.publicUrl }, { status: 201 });
}
