import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Spice Route Kitchen — QR Ordering',
  description: 'Scan your table QR code to order fresh dishes from Spice Route Kitchen.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-stone-50 text-stone-900 antialiased">
        {children}
      </body>
    </html>
  );
}
