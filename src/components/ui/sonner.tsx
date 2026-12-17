'use client';

import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from 'lucide-react';

// theme="light" fijo para que sonner no lea el tema del sistema por su cuenta: los
// colores salen de las variables de abajo, que ya cambian con el tema del panel.
const Toaster = (props: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      richColors
      position="top-right"
      duration={3000}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info:    <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error:   <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={{
        '--normal-bg':      'var(--popover)',
        '--normal-text':    'var(--popover-foreground)',
        '--normal-border':  'var(--border)',
        '--border-radius':  'var(--radius)',
      } as React.CSSProperties}
      {...props}
    />
  );
};

export { Toaster };
