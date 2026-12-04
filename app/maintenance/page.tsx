import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { getMaintenanceMode } from '@/lib/settings';

export const metadata: Metadata = {
  title: 'الموقع تحت الصيانة',
  robots: { index: false },
};

export default async function MaintenancePage() {
  await connection();
  if (!(await getMaintenanceMode())) redirect('/');

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4">
      <div className="max-w-md text-center space-y-4">
        <div className="mx-auto w-14 h-14 rounded-full bg-[#e63946]/10 border border-[#e63946]/30 flex items-center justify-center">
          <svg className="w-7 h-7 text-[#e63946]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085" />
          </svg>
        </div>
        <h1 className="text-2xl font-bold text-white">الموقع تحت الصيانة</h1>
        <p className="text-gray-400 text-sm leading-relaxed">
          نعمل على تحسين الموقع حالياً، سنعود قريباً. شكراً لصبرك.
        </p>
        <p className="text-gray-600 text-xs" dir="ltr">
          We&apos;re doing some maintenance. Please check back soon.
        </p>
      </div>
    </div>
  );
}
