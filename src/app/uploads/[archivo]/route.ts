import { NextResponse } from 'next/server';
import { leerImagenSubida } from '@/lib/uploads';

// Sirve las imágenes subidas desde UPLOAD_DIR (fuera de la carpeta de la app,
// ver lib/uploads.ts). Como respaldo busca también en public/uploads, donde
// quedaron las imágenes de desarrollo y las subidas antes de este cambio.
export async function GET(_request: Request, { params }: { params: Promise<{ archivo: string }> }) {
  const { archivo } = await params;
  const imagen = await leerImagenSubida(archivo);
  if (!imagen) return new NextResponse('No encontrado', { status: 404 });
  return new NextResponse(new Uint8Array(imagen.buffer), {
    headers: {
      'Content-Type':  imagen.tipo,
      // El nombre es aleatorio y nunca se reutiliza: se puede cachear indefinidamente.
      'Cache-Control': 'private, max-age=31536000, immutable',
    },
  });
}
