import { CustomerDemoApp } from '@/components/demo/CustomerDemoApp';

export const metadata = {
  title: 'Customer Demo Preview — Spice Route Kitchen',
  description: 'Local browser-only preview of the customer QR ordering UI.',
};

export default function DemoPage() {
  return <CustomerDemoApp />;
}
