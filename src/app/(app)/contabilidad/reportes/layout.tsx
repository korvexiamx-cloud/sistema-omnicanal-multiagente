import { ReportsTabs } from "@/components/reports/reports-tabs";

export default function ReportsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <ReportsTabs />
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
