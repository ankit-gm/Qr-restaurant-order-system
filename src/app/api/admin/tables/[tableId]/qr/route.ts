import QRCode from 'qrcode';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaffApi } from '@/lib/auth';
import { getAppUrl } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const uuidSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ tableId: string }> }
) {
  const auth = await requireStaffApi(['admin']);
  if (!auth.ok) return auth.response;

  const { tableId } = await context.params;
  if (!uuidSchema.safeParse(tableId).success) {
    return NextResponse.json({ error: 'Invalid table ID.' }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const format = searchParams.get('format') === 'svg' ? 'svg' : 'png';
  const download = searchParams.get('download') === '1';

  const supabase = await createSupabaseServerClient();
  const { data: table, error } = await supabase
    .from('tables')
    .select('id, label, qr_token')
    .eq('id', tableId)
    .eq('restaurant_id', auth.staff.restaurantId)
    .maybeSingle();

  if (error || !table) {
    return NextResponse.json({ error: 'Table not found.' }, { status: 404 });
  }

  const url = `${getAppUrl()}/t/${table.qr_token}`;
  const safeLabel = table.label.replace(/[^A-Za-z0-9_-]/g, '_');

  if (format === 'svg') {
    const svg = await QRCode.toString(url, {
      type: 'svg',
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
    });
    return new NextResponse(svg, {
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'no-store',
        ...(download
          ? {
              'Content-Disposition': `attachment; filename="table-${safeLabel}-qr.svg"`,
            }
          : {}),
      },
    });
  }

  const pngBuffer = await QRCode.toBuffer(url, {
    type: 'png',
    width: 512,
    margin: 2,
    errorCorrectionLevel: 'M',
  });

  return new NextResponse(new Uint8Array(pngBuffer), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'no-store',
      ...(download
        ? {
            'Content-Disposition': `attachment; filename="table-${safeLabel}-qr.png"`,
          }
        : {}),
    },
  });
}
