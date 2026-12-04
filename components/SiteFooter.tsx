'use client';

import { usePathname } from 'next/navigation';

export default function SiteFooter() {
  const pathname = usePathname();
  // لا يظهر الفوتر داخل لوحة التحكم
  if (pathname.startsWith('/admin')) return null;

  return (
    <footer className="border-t border-white/5 mt-16 py-8 px-4 text-center text-gray-600 text-sm">
      <p>© {new Date().getFullYear()} CineMay. All rights reserved.</p>
      <p className="mt-1 text-xs text-gray-700">Powered by Stinson boy.</p>
    </footer>
  );
}
